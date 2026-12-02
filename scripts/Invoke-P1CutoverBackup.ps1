#requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$RailwayCli,
    [Parameter(Mandatory)][uri[]]$ApiOrigins,
    [Parameter(Mandatory)][uri]$WebOrigin,
    [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9._-]{8,80}$')][string]$WindowId,
    [Parameter(Mandatory)][string]$EncryptedBackupDirectory,
    [string]$SshIdentityFile = (Join-Path $HOME '.ssh/id_ed25519'),
    [switch]$BackupAfterFreeze,
    [switch]$ApiOnlyWeb
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$railwayExe = (Get-Command $RailwayCli -CommandType Application | Select-Object -First 1).Source
if ([IO.Path]::GetExtension($railwayExe) -ine '.exe') { throw 'USE_STANDALONE_RAILWAY_EXE' }
$key = (Resolve-Path -LiteralPath $SshIdentityFile).ProviderPath
$folder = (Resolve-Path -LiteralPath $EncryptedBackupDirectory).ProviderPath
if (!(Test-Path -LiteralPath $folder -PathType Container) -or $folder -notmatch '^[A-Za-z]:\\') {
    throw 'BACKUP_DIRECTORY_MUST_BE_ON_LOCAL_WINDOWS_VOLUME'
}
$volume = Get-BitLockerVolume -MountPoint $folder.Substring(0, 2)
if ($volume.ProtectionStatus -ne 'On' -or $volume.EncryptionPercentage -ne 100) {
    throw 'BACKUP_VOLUME_ENCRYPTION_UNVERIFIED'
}
$repo = Split-Path -Parent $PSScriptRoot
$roots = @($repo)
foreach ($name in @('OneDrive', 'OneDriveCommercial', 'OneDriveConsumer')) {
    $location = [Environment]::GetEnvironmentVariable($name)
    if ($location) { $roots += $location }
}
foreach ($rootPath in $roots) {
    $rootPath = $rootPath.TrimEnd('\')
    if ($folder -ieq $rootPath -or $folder.StartsWith($rootPath + '\', [StringComparison]::OrdinalIgnoreCase)) {
        throw 'BACKUP_DIRECTORY_CANNOT_BE_IN_REPOSITORY_OR_SYNC'
    }
}
for ($directory = Get-Item -LiteralPath $folder; $directory; $directory = $directory.Parent) {
    if ($directory.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'BACKUP_DIRECTORY_REPARSE_POINT' }
}
& $railwayExe whoami *> $null
if ($LASTEXITCODE -ne 0) { throw 'RAILWAY_AUTH_REQUIRED' }
foreach ($name in @('psql', 'pg_restore')) {
    $tool = (Get-Command $name -CommandType Application | Select-Object -First 1).Source
    if ((& $tool --version) -notmatch '^pg_(restore) \(PostgreSQL\) 18\.|^psql \(PostgreSQL\) 18\.') {
        throw 'POSTGRESQL_18_CLIENT_REQUIRED'
    }
}
if (!$BackupAfterFreeze) {
    Write-Output 'LOCAL_PREREQUISITES_PASS; no production changes'
    return
}
foreach ($required in @('api.przemai.pl', 'przemai-production.up.railway.app')) {
    if ($required -notin $ApiOrigins.Host) { throw 'PRODUCTION_API_ORIGIN_OMITTED' }
}
$fence = @{ ApiOrigins = $ApiOrigins; WebOrigin = $WebOrigin; WindowId = $WindowId; ApiOnlyWeb = $ApiOnlyWeb }
$null = & (Join-Path $PSScriptRoot 'Test-P1MaintenanceFence.ps1') @fence
$stem = Join-Path $folder ("przemai-p1-$WindowId-" + [guid]::NewGuid().ToString('N'))
$backup = @{
    Candidate = '09acc2d1674b1fb38b44c5a3d20d2ee0bd3fd1c7'
    PostgresMajor = 18
    PostgresImage = 'postgres:18-bookworm@sha256:e742a2668255221388004f3a42b6150a2103f5054ab3a4a93ae9e4f01e551c35'
    ProductionDatabaseProjectId = '223a6d3c-c283-4d34-a17b-cbb3306ac4c2'
    ProductionDatabaseService = 'Postgres'
    ProductionWorkerService = 'PrzemAI-worker-production'
    ProductionSshSource = $true
    ProductionSshIdentityFile = $key
    StagingDatabaseService = 'Postgres-Vycl'
    StagingApiService = 'PrzemAI-isolated-api-test'
    StagingSshIdentityFile = $key
    ExpectedWhatsAppPhoneNumberId = '1472169709309192'
    RailwayCli = $railwayExe
    BackupOnly = $true
    RequireQuiescent = $true
    BackupArchivePath = "$stem.dump"
    ReceiptPath = "$stem.json"
}
$receipt = & (Join-Path $PSScriptRoot 'Invoke-RailwayP1.ps1') @backup | ConvertFrom-Json
$null = & (Join-Path $PSScriptRoot 'Test-P1MaintenanceFence.ps1') @fence
if ($receipt.result -cne 'PASS' -or !$receipt.quiescenceSamplesVerified -or
    $receipt.productionCluster -cne '7673220878021664822' -or
    $receipt.backupArchiveSha256 -cne (Get-FileHash "$stem.dump" -Algorithm SHA256).Hash.ToLowerInvariant()) {
    throw 'FRESH_BACKUP_RECEIPT_UNVERIFIED'
}
Write-Output "BACKUP_AND_FENCE_PASS $stem.json"
