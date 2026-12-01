#requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$ManifestPath,
    [Parameter(Mandatory)][string]$VercelEntryPoint,
    [string]$RailwayCli = 'railway',
    [string]$SshIdentityFile = (Join-Path $HOME '.ssh/id_ed25519'),
    [switch]$Apply,
    [switch]$ProbeMigrator,
    [switch]$CheckRemaining,
    [switch]$PrepareStagingWorker,
    [string]$PrepareStagingWebCheckout,
    [string]$LocalMigratorCheckout
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (@($Apply.IsPresent, $ProbeMigrator.IsPresent, $CheckRemaining.IsPresent, $PrepareStagingWorker.IsPresent, [bool]$PrepareStagingWebCheckout).Where({ $_ }).Count -gt 1) { throw 'CHOOSE_ONE_PRODUCTION_MODE' }
$candidate = '09acc2d1674b1fb38b44c5a3d20d2ee0bd3fd1c7'
$manifest = (Resolve-Path -LiteralPath $ManifestPath).ProviderPath
$settings = Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json -AsHashtable
if ($settings['evidence']['candidate'] -cne $candidate) { throw 'RELEASE_SHA_MISMATCH' }
foreach ($key in @('smokeApi', 'smokeWeb')) {
    $value = $settings[$key]
    if (!$CheckRemaining -and !$ProbeMigrator -and !$PrepareStagingWorker -and !$PrepareStagingWebCheckout -and $value -cnotmatch '^https://[a-zA-Z0-9.-]+/?$') { throw 'INVALID_SMOKE_ORIGIN' }
}
$railway = (Get-Command $RailwayCli -CommandType Application | Select-Object -First 1).Source
if ([IO.Path]::GetExtension($railway) -in @('.cmd', '.bat')) { throw 'USE_STANDALONE_RAILWAY_EXE' }
$node = (Get-Command node -CommandType Application | Select-Object -First 1).Source
$vercel = (Resolve-Path -LiteralPath $VercelEntryPoint).ProviderPath
$identity = (Resolve-Path -LiteralPath $SshIdentityFile).ProviderPath

$variables = @{
    P1_OPERATOR_MANIFEST = $manifest
    P1_RAILWAY_EXE = $railway
    P1_NODE_EXE = $node
    P1_VERCEL_JS = $vercel
    P1_SSH_IDENTITY = $identity
    PRZEMAI_SMOKE_API = $settings['smokeApi']
    PRZEMAI_SMOKE_WEB = $settings['smokeWeb']
}
$tunnel = $null
if ($LocalMigratorCheckout) {
    $tunnel = & (Join-Path $PSScriptRoot 'Start-P1PrivateTunnel.ps1') -RailwayExe $railway -Identity $identity -Checkout $LocalMigratorCheckout
    $variables['P1_LOCAL_MIGRATOR_CHECKOUT'] = $tunnel.Checkout
    $variables['P1_VERIFIED_SSH_TUNNEL_PORT'] = [string]$tunnel.Port
    $variables['DATABASE_URL'] = $tunnel.DatabaseUrl
}
$previous = @{}
foreach ($name in $variables.Keys) {
    $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}
try {
    foreach ($name in $variables.Keys) {
        [Environment]::SetEnvironmentVariable($name, $variables[$name], 'Process')
    }
    $arguments = @((Join-Path $PSScriptRoot 'rolloutP1.js'), 'check', (Split-Path -Parent $PSScriptRoot),
        (Join-Path $PSScriptRoot 'railwayVercelP1.cjs'))
    if ($ProbeMigrator) {
        $arguments = @('-e', 'try { console.log(JSON.stringify(require(process.argv[1]).snapshot("before"))) } catch (error) { console.error(/^[A-Z][A-Z0-9_]{2,80}$/.test(error.message) ? error.message : "PRIVATE_MIGRATOR_PROBE_FAILED"); process.exitCode = 1 }', $arguments[3])
    }
    if ($CheckRemaining) { $arguments = @($arguments[3]) }
    if ($PrepareStagingWorker) { $arguments = @($arguments[3], 'stage-worker') }
    if ($PrepareStagingWebCheckout) {
        $arguments = @($arguments[3], 'stage-web', (Resolve-Path -LiteralPath $PrepareStagingWebCheckout).ProviderPath)
    }
    if ($Apply) {
        $arguments[1] = 'apply'
        $arguments += $candidate
    }
    & $node @arguments
    if ($LASTEXITCODE -ne 0) { throw 'P1_ROLLOUT_STOPPED' }
} finally {
    if ($tunnel) {
        try {
            if (!$tunnel.Process.HasExited) { $tunnel.Process.Kill($true) }
            $tunnel.Process.Dispose()
        } finally {
            Remove-Item -LiteralPath $tunnel.ConfigPath -Force -ErrorAction SilentlyContinue
        }
    }
    foreach ($name in $previous.Keys) {
        [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process')
    }
}
