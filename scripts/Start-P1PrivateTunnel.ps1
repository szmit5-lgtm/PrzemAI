#requires -Version 7.4
param(
    [Parameter(Mandatory)][string]$RailwayExe,
    [Parameter(Mandatory)][string]$Identity,
    [Parameter(Mandatory)][string]$Checkout
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $Checkout).ProviderPath
$key = (Resolve-Path -LiteralPath $Identity).ProviderPath
$ssh = (Get-Command ssh -CommandType Application | Select-Object -First 1).Source
$aliasName = 'przemai-p1-db'
$scope = @('--project', '223a6d3c-c283-4d34-a17b-cbb3306ac4c2', '--environment', 'production', '--service', 'Postgres')
$generated = & $RailwayExe ssh config --dry-run --alias $aliasName --identity-file $key @scope 2>$null
if ($LASTEXITCODE -ne 0) { throw 'RAILWAY_SSH_CONFIG_FAILED' }
$hostBlock = @($generated | Where-Object { $_ -match '^\s*(Host|HostName|User|Port|IdentityFile|IdentitiesOnly|HostKeyAlias)\s+' })
if (@($hostBlock | Where-Object { $_ -match "^Host\s+$aliasName\s*$" }).Count -ne 1 -or
    @($hostBlock | Where-Object { $_ -match '^\s*HostName\s+ssh\.railway\.com\s*$' }).Count -ne 1) {
    throw 'RAILWAY_SSH_TARGET_UNVERIFIED'
}
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$listener.Start()
$port = ([Net.IPEndPoint]$listener.LocalEndpoint).Port
$listener.Stop()
$cfg = Join-Path ([IO.Path]::GetTempPath()) ("przemai-p1-" + [guid]::NewGuid().ToString('N') + '.ssh')
$process = $null
try {
    [IO.File]::WriteAllLines($cfg, [string[]]$hostBlock)
    $info = [Diagnostics.ProcessStartInfo]::new($ssh)
    $info.UseShellExecute = $false
    $info.RedirectStandardError = $true
    foreach ($arg in @('-F', $cfg, '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
        '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=20', '-N', '-T',
        '-L', "127.0.0.1:${port}:127.0.0.1:5432", $aliasName)) {
        $info.ArgumentList.Add($arg)
    }
    $process = [Diagnostics.Process]::Start($info)
    $null = $process.StandardError.ReadToEndAsync()
    if ($process.WaitForExit(1500)) { throw 'RAILWAY_PRIVATE_FORWARD_UNAVAILABLE' }
    $credential = Get-Credential -Message 'Istniejące poświadczenia PostgreSQL z zatwierdzonego magazynu'
    if (!$credential) { throw 'DATABASE_CREDENTIAL_REQUIRED' }
    $user = [Uri]::EscapeDataString($credential.UserName)
    $password = [Uri]::EscapeDataString($credential.GetNetworkCredential().Password)
    [pscustomobject]@{
        Process = $process
        ConfigPath = $cfg
        Checkout = $root
        Port = $port
        DatabaseUrl = "postgresql://${user}:${password}@127.0.0.1:${port}/railway"
    }
} catch {
    if ($process -and !$process.HasExited) { $process.Kill($true) }
    if ($process) { $process.Dispose() }
    if (Test-Path -LiteralPath $cfg) { Remove-Item -LiteralPath $cfg -Force }
    throw
}
