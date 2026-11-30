#requires -Version 7.4
[CmdletBinding()]
param(
    [string]$RailwayCli = 'railway',
    [string]$SshIdentityFile = (Join-Path $HOME '.ssh/id_ed25519'),
    [ValidatePattern('^/[a-zA-Z0-9_./-]+$')][string]$MigratorCheckoutPath
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$candidate = '09acc2d1674b1fb38b44c5a3d20d2ee0bd3fd1c7'
$appProject = '8b898b94-7bca-4a34-af28-8f114d776825'
$dbProject = '223a6d3c-c283-4d34-a17b-cbb3306ac4c2'
$rollbackSha = 'f04909be965db59b4f163cee8812816ab4fb5014'
$expectedImage = 'sha256:8006cf968ed1d9971e89819cc36a5b5f216814add0cfd1f84045c9b6fd2177ea'

function Read-Command([string]$Command, [string[]]$Arguments) {
    $info = [Diagnostics.ProcessStartInfo]::new()
    $info.FileName = $Command
    $info.UseShellExecute = $false
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.RedirectStandardInput = $true
    foreach ($arg in $Arguments) { $info.ArgumentList.Add($arg) }
    $process = [Diagnostics.Process]::Start($info)
    try {
        $process.StandardInput.Close()
        $output = $process.StandardOutput.ReadToEndAsync()
        $null = $process.StandardError.ReadToEndAsync()
        if (!$process.WaitForExit(45000)) { return $null }
        if ($process.ExitCode -eq 0) { return $output.GetAwaiter().GetResult().Trim() }
        return $null
    } finally {
        if (!$process.HasExited) { $process.Kill($true) }
        $process.Dispose()
    }
}

function Read-Deployments([string]$EnvironmentName, [string]$ServiceName) {
    $raw = Read-Command $RailwayCli @('deployment', 'list', '--json', '--limit', '30',
        '--project', $appProject, '--environment', $EnvironmentName, '--service', $ServiceName)
    if (!$raw) { return @() }
    foreach ($row in @(ConvertFrom-Json -AsHashtable -InputObject $raw)) {
        if ($row['id'] -notmatch '^[a-f0-9-]{36}$') { continue }
        $metadata = $row['meta']
        $commit = if ($metadata -and $metadata['commitHash'] -cmatch '^[a-f0-9]{40}$') { $metadata['commitHash'] } else { $null }
        $status = if ($row['status'] -cmatch '^[A-Za-z_]{1,30}$') { $row['status'].ToUpperInvariant() } else { 'UNKNOWN' }
        [ordered]@{ id = $row['id']; sha = $commit; status = $status }
    }
}

$api = @(Read-Deployments production PrzemAI)
$worker = @(Read-Deployments production PrzemAI-worker-production)
$staging = @(Read-Deployments staging PrzemAI-isolated-api-test)
$stagingReady = $staging.Count -gt 0 -and $staging[0].sha -ceq $candidate -and $staging[0].status -eq 'SUCCESS'
$localId = Read-Command 'docker' @('image', 'inspect', '--format', '{{.Id}}', 'przemai-rollback:f04909be')
$localRevision = Read-Command 'docker' @('image', 'inspect', '--format', '{{index .Config.Labels "org.opencontainers.image.revision"}}', 'przemai-rollback:f04909be')

$sshProof = 'IDENTITY_FILE_UNAVAILABLE'
if (Test-Path -LiteralPath $SshIdentityFile -PathType Leaf) {
    $probe = @'
set -eu
export PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=5000'
export PGPASSWORD="${POSTGRES_PASSWORD:-}"
socket_dir=
for dir in /var/run/postgresql /tmp; do
    if [ -S "$dir/.s.PGSQL.5432" ]; then socket_dir="$dir"; break; fi
done
[ -n "$socket_dir" ] || exit 72
identity=$(psql -X -w -qAt -v ON_ERROR_STOP=1 -h "$socket_dir" -p 5432 -U "${POSTGRES_USER:-postgres}" -d railway -c "SELECT system_identifier::text FROM pg_control_system() WHERE inet_server_addr() IS NULL AND current_setting('transaction_read_only') = 'on'")
[ "$identity" = 7673220878021664822 ] || exit 76
if [ -z "$1" ]; then echo P1_DB_SOCKET_ONLY; exit 0; fi
cd "$1" 2>/dev/null || { echo P1_MIGRATOR_CHECKOUT_MISSING; exit 0; }
[ "$(git rev-parse HEAD 2>/dev/null)" = "$2" ] || { echo P1_MIGRATOR_SHA_MISMATCH; exit 0; }
[ -z "$(git status --porcelain)" ] || { echo P1_MIGRATOR_CHECKOUT_DIRTY; exit 0; }
[ -x ./node_modules/.bin/prisma ] && command -v node >/dev/null || { echo P1_MIGRATOR_RUNTIME_MISSING; exit 0; }
echo P1_MIGRATOR_CHECKOUT_AND_SOCKET
'@
    $result = Read-Command $RailwayCli @('ssh', '--project', $dbProject, '--environment', 'production', '--service', 'Postgres',
        '--identity-file', (Resolve-Path -LiteralPath $SshIdentityFile).ProviderPath,
        '--', 'sh', '-c', ($probe.Replace("`r`n", "`n")), 'p1-rollout-evidence', [string]$MigratorCheckoutPath, $candidate)
    $known = @('P1_DB_SOCKET_ONLY', 'P1_MIGRATOR_CHECKOUT_MISSING', 'P1_MIGRATOR_SHA_MISMATCH',
        'P1_MIGRATOR_CHECKOUT_DIRTY', 'P1_MIGRATOR_RUNTIME_MISSING', 'P1_MIGRATOR_CHECKOUT_AND_SOCKET')
    $sshProof = if ($known -ccontains $result) { $result } else { 'PRIVATE_DATABASE_PROBE_UNVERIFIED' }
}

[ordered]@{
    candidate = $candidate
    productionApi = $api | Select-Object -First 1
    productionWorker = $worker | Select-Object -First 1
    stagingApi = $staging | Select-Object -First 1
    stagingApiCandidateReady = $stagingReady
    localRollbackMatches = $localId -ceq $expectedImage -and $localRevision -ceq $rollbackSha
    railwayRollbackCandidates = @($api + $worker | Where-Object { $_.sha -ceq $rollbackSha -and $_.status -eq 'SUCCESS' })
    privateMigratorEvidence = $sshProof
    railwayBackup = 'REQUIRES_BACKUP_ID_RETENTION_AND_RESTORE_EVIDENCE'
    railwayRollbackPullability = 'REQUIRES_VERIFIED_RAILWAY_IMAGE_SOURCE'
    stagingWwwAndWorker = 'REQUIRES_VERIFIED_STAGING_TARGETS'
    rolloutAuthorizedByThisScript = $false
} | ConvertTo-Json -Depth 6
