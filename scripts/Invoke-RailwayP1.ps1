#requires -Version 7.4
[CmdletBinding(DefaultParameterSetName = "Rehearsal")]
param(
    [ValidatePattern('^[0-9a-f]{40}$')]
    [string]$Candidate = '2eabd1abf537fb27fdbf9fbf83f0bbe4d4f23eaf',
    [Parameter(Mandatory)][string]$ProductionDatabaseService,
    [Parameter(Mandatory, ParameterSetName = "Rehearsal")][string]$StagingDatabaseService,
    [Parameter(Mandatory, ParameterSetName = "Rehearsal")][ValidatePattern('^[0-9]{1,32}$')][string]$ExpectedWhatsAppPhoneNumberId,
    [string]$ExpectedDatabaseName = 'railway',
    [string]$ProductionApiService = 'PrzemAI',
    [Parameter(Mandatory, ParameterSetName = "Rehearsal")][string]$ProductionWorkerService,
    [Parameter(Mandatory, ParameterSetName = "Rehearsal")][string]$StagingApiService,
    [string]$StagingWorkerService,
    [string]$StagingSshIdentityFile,
    [ValidatePattern('^[0-9a-fA-F-]{36}$')][string]$ProductionDatabaseProjectId = '8b898b94-7bca-4a34-af28-8f114d776825',
    [string]$ProductionDatabaseEnvironment = 'production',
    [ValidatePattern('^[0-9a-fA-F-]{36}$')][string]$StagingDatabaseProjectId = '8b898b94-7bca-4a34-af28-8f114d776825',
    [string]$StagingDatabaseEnvironment,
    [string]$StagingEnvironment = 'staging',
    [ValidateSet(16,18)][int]$PostgresMajor = 16,
    [ValidatePattern('^postgres:(16|18)-bookworm@sha256:[0-9a-f]{64}$')]
    [string]$PostgresImage = 'postgres:16-bookworm@sha256:cd0e9518bda5f2ea667ff84d22795d089720c883f288e215d97ce57437e8ef37',
    [string]$PostgresRootCertificate = 'system',
    [ValidateRange(60, 14400)][int]$TimeoutSeconds = 1800,
    [string]$RailwayCli = 'railway',
    [Parameter(Mandatory, ParameterSetName = "Diagnostic")][switch]$DiagnoseProductionConnection,
    [string]$ProductionSshIdentityFile,
    [Parameter(ParameterSetName = "Rehearsal")][switch]$ProductionSshSource,
    [Parameter(ParameterSetName = "Diagnostic")][ValidatePattern('^[0-9a-fA-F]{64}$')][string]$ApprovedCaSha256,
    [Parameter(ParameterSetName = "Diagnostic")][switch]$ProductionSshSocketDiagnostic,
    [Parameter(ParameterSetName = "Diagnostic")][switch]$DiagnoseMigrationLedger,
    [ValidatePattern('^[0-9a-f]{40}$')][string]$RecordedProductionCommit = '198d58c5b96c3cde83424280443ed62d9be7cb0f',
    [switch]$Cloud,
    [Parameter(ParameterSetName = "Rehearsal")][string]$BackupArchivePath,
    [Parameter(ParameterSetName = "Rehearsal")][switch]$BackupOnly,
    [Parameter(ParameterSetName = "Rehearsal")][switch]$RequireQuiescent,
    [string]$ReceiptPath
)

class P1PreflightException : System.Exception {
    P1PreflightException([string]$reason) : base($reason) {}
}

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$project = '8b898b94-7bca-4a34-af28-8f114d776825'
$production = '7673220878021664822'
$staging = '7708100274115854395'
if (!$StagingDatabaseEnvironment) { $StagingDatabaseEnvironment = $StagingEnvironment }
$repo = Split-Path -Parent $PSScriptRoot
$runId = [guid]::NewGuid().ToString('N')
$container = "przemai-p1-pg-$runId"
$image = "przemai-p1-check:$runId"
$database = "p1_$runId"
$temp = Join-Path ([IO.Path]::GetTempPath()) "przemai-p1-$runId"
$localUrl = "postgresql://postgres@127.0.0.1:5432/${database}?schema=public"
$started = $false
$built = $false
$backupCreated = $false
$backupVerified = $false
$phase = 'prerequisites'

function Start-Tool($Command, [string[]]$Arguments, [hashtable]$Environment = @{}, [switch]$InputStream) {
    $info = [Diagnostics.ProcessStartInfo]::new()
    $info.FileName = $Command
    $info.WorkingDirectory = $repo
    $info.UseShellExecute = $false
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.RedirectStandardInput = $InputStream
    if ($InputStream) { $info.StandardInputEncoding = [Text.UTF8Encoding]::new($false) }
    foreach ($part in $Arguments) { $info.ArgumentList.Add($part) }
    foreach ($key in @($info.Environment.Keys)) {
        if ($key -match '^PG[A-Z_]+$|^RAILWAY_(API_)?TOKEN$|^P1_(RAILWAY_.*_TOKEN|.*_READONLY_URL|STAGING_SSH_PRIVATE_KEY)$') {
            [void]$info.Environment.Remove($key)
        }
    }
    foreach ($key in $Environment.Keys) { $info.Environment[$key] = $Environment[$key] }
    return [Diagnostics.Process]::Start($info)
}

function Get-PgFailureCode([string]$Stderr) {
    switch -Regex ($Stderr) {
        'does not match (?:host|the host)|hostname mismatch|certificate.*not valid for' { return 'PG_TLS_HOSTNAME_MISMATCH' }
        'root certificate file|root certificate.*(?:load|read)|could not load.*certificate|system root certificates.*unavailable' { return 'PG_TLS_CA_UNAVAILABLE' }
        'certificate verify failed|self[- ]signed certificate|unable to get.*issuer|certificate has expired|certificate.*not yet valid' { return 'PG_TLS_CERTIFICATE_UNTRUSTED' }
        'server does not support SSL|SSL is not enabled|SSL error|TLS alert|SSL SYSCALL|SSL handshake' { return 'PG_TLS_NEGOTIATION_FAILED' }
        'could not translate host name|Name or service not known|Temporary failure in name resolution|getaddrinfo failed|No such host' { return 'PG_DNS_FAILED' }
        'password authentication failed|no password supplied|pg_hba.conf|SASL authentication|role .* does not exist|authentication failed' { return 'PG_AUTHENTICATION_FAILED' }
        'database .* does not exist' { return 'PG_DATABASE_NOT_FOUND' }
        'permission denied|insufficient privilege' { return 'PG_QUERY_PERMISSION_DENIED' }
        'connection refused|timed? ?out|timeout expired|no route to host|network is unreachable|server closed the connection|connection reset|could not connect to server' { return 'PG_CONNECTION_FAILED' }
        default { return 'PG_UNCLASSIFIED_FAILURE' }
    }
}

function Invoke-Tool($Command, [string[]]$Arguments, [hashtable]$Environment = @{}, [int]$CommandTimeoutSeconds = $TimeoutSeconds, [switch]$ClassifyPgFailure, [switch]$IsolatedCheck, [string]$InputText) {
    $hasInput = $PSBoundParameters.ContainsKey('InputText')
    $proc = Start-Tool $Command $Arguments $Environment -InputStream:$hasInput
    try {
        $out = $proc.StandardOutput.ReadToEndAsync()
        $err = $proc.StandardError.ReadToEndAsync()
        if ($hasInput) {
            $inputTask = $proc.StandardInput.WriteAsync($InputText)
            [void]$inputTask.WaitAsync([TimeSpan]::FromSeconds($CommandTimeoutSeconds)).GetAwaiter().GetResult()
            $proc.StandardInput.Close()
        }
        if (!$proc.WaitForExit($CommandTimeoutSeconds * 1000)) { throw [P1PreflightException]::new('PROCESS_TIMEOUT') }
        if ($proc.ExitCode -ne 0) {
            if ($IsolatedCheck) {
                $known = @(
                    'INVALID_ISOLATION_PHASE', 'INVALID_CLUSTER_ATTESTATION', 'RESTORE_EXTERNAL_INTEGRATIONS_NOT_ISOLATED',
                    'WORKER_CUTOVER_NOT_APPROVED', 'CONNECTED_DATABASE_DOES_NOT_MATCH_ATTESTATION', 'PRODUCTION_QUEUE_HAS_IN_FLIGHT_WORK',
                    'MIGRATION_LEDGER_MISMATCH', 'MIGRATION_LEDGER_UNFINISHED', 'MIGRATION_LEDGER_DUPLICATE',
                    'MIGRATION_LEDGER_UNKNOWN_MIGRATION', 'MIGRATION_LEDGER_CHECKSUM_MISMATCH', 'PRODUCTION_BASELINE_MISSING',
                    'MIGRATION_LEDGER_GAP', 'MIGRATIONS_PENDING', 'ISOLATION_RUNNER_MODULE_MISSING', 'ISOLATION_MANIFEST_FILE_MISSING',
                    'ISOLATION_DATABASE_AUTHENTICATION', 'ISOLATION_DATABASE_UNREACHABLE', 'ISOLATION_QUERY_TIMEOUT',
                    'ISOLATION_DATABASE_MISSING', 'ISOLATION_DATABASE_PERMISSION', 'ISOLATION_DATABASE_TLS',
                    'ISOLATION_SCHEMA_INCOMPATIBLE', 'ISOLATION_PRISMA_CONFIGURATION', 'ISOLATION_PRISMA_INITIALIZATION', 'ISOLATION_CHECK_FAILED'
                )
                foreach ($line in ($err.GetAwaiter().GetResult() -split '\r?\n')) {
                    if ($line -cmatch '^P1_ISOLATION_ERROR MIGRATION_LEDGER_CHECKSUM_MISMATCH (\d{14}_[a-zA-Z0-9_]{1,100}(?:,\d{14}_[a-zA-Z0-9_]{1,100}){0,19})$') {
                        throw [P1PreflightException]::new("MIGRATION_LEDGER_CHECKSUM_MISMATCH migrations=$($Matches[1])")
                    }
                    if ($line -cmatch '^P1_ISOLATION_ERROR ([A-Z_]+)$' -and $known -ccontains $Matches[1]) {
                        throw [P1PreflightException]::new($Matches[1])
                    }
                }
                $code = switch ($proc.ExitCode) {
                    125 { 'ISOLATION_DOCKER_START_FAILED' }
                    126 { 'ISOLATION_RUNNER_NOT_EXECUTABLE' }
                    127 { 'ISOLATION_RUNNER_NOT_FOUND' }
                    137 { 'ISOLATION_RUNNER_KILLED' }
                    default { 'ISOLATION_RUNNER_FAILED' }
                }
                throw [P1PreflightException]::new($code)
            }
            if ($ClassifyPgFailure) { throw [P1PreflightException]::new((Get-PgFailureCode $err.GetAwaiter().GetResult())) }
            throw [P1PreflightException]::new("COMMAND_FAILED_$($proc.ExitCode)")
        }
        return $out.GetAwaiter().GetResult().Trim()
    } finally {
        if (!$proc.HasExited) { $proc.Kill($true) }
        $proc.Dispose()
    }
}

function Get-RailwayVariables($ProjectId, $EnvironmentName, $Service, $Token) {
    $auth = @{}
    if ($Cloud) {
        if (!$Token) { throw [P1PreflightException]::new('CLOUD_SCOPED_ACCESS_REQUIRED') }
        $auth.RAILWAY_TOKEN = $Token
    }
    $json = Invoke-Tool $railway @('variables', '--json', '--environment', $EnvironmentName, '--service', $Service, '--project', $ProjectId) $auth
    return $json | ConvertFrom-Json -AsHashtable
}

function Get-PrivateSshProbe {
    return @'
set -eu
export PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=5000'
export PGPASSWORD="${POSTGRES_PASSWORD:-}"
command -v psql >/dev/null 2>&1 || exit 71
socket_dir=
for dir in /var/run/postgresql /tmp; do
    if [ -S "$dir/.s.PGSQL.$1" ]; then socket_dir="$dir"; break; fi
done
[ -n "$socket_dir" ] || exit 72
status=0
psql -X -w -qAt -v ON_ERROR_STOP=1 -h "$socket_dir" -p "$1" -U "${POSTGRES_USER:-postgres}" -d "$2" -c "$3" || status=$?
case "$status" in
    0) exit 0 ;;
    2) exit 73 ;;
    3) exit 74 ;;
    *) exit 75 ;;
esac
'@
}

function Get-PrivateSshFailure([System.Exception]$Failure, [string]$Scope) {
    $suffix = if ($Failure -is [P1PreflightException]) {
        switch ($Failure.Message) {
            'COMMAND_FAILED_71' { 'SSH_PSQL_MISSING' }
            'COMMAND_FAILED_72' { 'SSH_SOCKET_NOT_FOUND' }
            'COMMAND_FAILED_73' { 'SSH_POSTGRES_CONNECTION_FAILED' }
            'COMMAND_FAILED_74' { 'SSH_POSTGRES_QUERY_FAILED' }
            'COMMAND_FAILED_75' { 'SSH_PSQL_EXECUTION_FAILED' }
            'COMMAND_FAILED_255' { 'SSH_TRANSPORT_FAILED' }
            'PROCESS_TIMEOUT' { 'SSH_TIMEOUT' }
            default { 'PRIVATE_SSH_PROBE_FAILED' }
        }
    } else { 'PRIVATE_SSH_PROBE_FAILED' }
    return "${Scope}_$suffix"
}

function Read-PrivateStagingIdentity([uri]$PrivateUrl, [string]$DatabaseName) {
    if (!$StagingSshIdentityFile -or !(Test-Path -LiteralPath $StagingSshIdentityFile -PathType Leaf)) {
        throw [P1PreflightException]::new('STAGING_EXISTING_SSH_IDENTITY_REQUIRED')
    }
    if ($PrivateUrl.Scheme -notin @('postgres', 'postgresql') -or
        !$PrivateUrl.Host.EndsWith('.railway.internal') -or $PrivateUrl.Port -lt 1 -or
        $DatabaseName -cnotmatch '^[a-zA-Z0-9_.-]{1,63}$') {
        throw [P1PreflightException]::new('INVALID_STAGING_PRIVATE_ENDPOINT')
    }
    if ($StagingDatabaseProjectId -ieq $ProductionDatabaseProjectId -and
        $StagingDatabaseEnvironment -ieq $ProductionDatabaseEnvironment -and
        $StagingDatabaseService -ieq $ProductionDatabaseService) { throw [P1PreflightException]::new('STAGING_TARGET_EQUALS_PRODUCTION') }

    $auth = @{}
    if ($Cloud) {
        if (!$env:P1_RAILWAY_STAGING_SSH_API_TOKEN) { throw [P1PreflightException]::new('STAGING_EXISTING_SSH_API_ACCESS_REQUIRED') }
        $auth.RAILWAY_API_TOKEN = $env:P1_RAILWAY_STAGING_SSH_API_TOKEN
    }

    # OpenSSH protects transport to the staging service. The database connection
    # stays on the service's local Unix socket and must report no TCP server address.
    $probe = Get-PrivateSshProbe
    $sql = "SELECT system_identifier::text FROM pg_control_system() WHERE inet_server_addr() IS NULL AND current_setting('transaction_read_only') = 'on'"
    try {
        return Invoke-Tool $railway @('ssh', '--project', $StagingDatabaseProjectId,
            '--environment', $StagingDatabaseEnvironment, '--service', $StagingDatabaseService,
            '--identity-file', (Resolve-Path -LiteralPath $StagingSshIdentityFile).ProviderPath,
            '--', 'sh', '-c', ($probe.Replace("`r`n", "`n")), 'p1-staging-probe', [string]$PrivateUrl.Port, $DatabaseName, $sql) $auth -CommandTimeoutSeconds 45
    } catch {
        throw [P1PreflightException]::new((Get-PrivateSshFailure $_.Exception 'STAGING'))
    }
}

function Confirm-DatabaseBinding($Variables, $Database, [string]$ExpectedName, [bool]$SameScope) {
    $appUrl = [uri]$Variables['DATABASE_URL']
    if (!$appUrl -or !$appUrl.Host) { throw [P1PreflightException]::new('APPLICATION_DATABASE_BINDING_MISMATCH') }
    $target = if ($appUrl.Host.EndsWith('.railway.internal')) {
        if (!$SameScope) { throw [P1PreflightException]::new('CROSS_SCOPE_PRIVATE_DATABASE_BINDING_UNVERIFIABLE') }
        [uri]$Database['DATABASE_URL']
    } else { [uri]$Database['DATABASE_PUBLIC_URL'] }
    if ($appUrl.Scheme -notin @('postgres', 'postgresql') -or !$target -or !$target.Host -or
        $appUrl.Host -cne $target.Host -or $appUrl.Port -ne $target.Port -or
        $appUrl.AbsolutePath -cne $target.AbsolutePath -or
        [uri]::UnescapeDataString($target.AbsolutePath.TrimStart('/')) -cne $ExpectedName) {
        throw [P1PreflightException]::new('APPLICATION_DATABASE_BINDING_MISMATCH')
    }
    if ($Variables['REDIS_URL'] -or $Variables['QUEUE_URL'] -or $Variables['REDIS_PRIVATE_URL']) {
        throw [P1PreflightException]::new('EXTERNAL_QUEUE_REQUIRES_ISOLATION_ATTESTATION')
    }
}

function Get-PgConnection([string]$Url, [string]$ExpectedName) {
    $uri = [uri]$Url
    if ($uri.Scheme -notin @('postgres', 'postgresql') -or !$uri.UserInfo.Contains(':') -or
        !$uri.Host -or $uri.Port -lt 1 -or [uri]::UnescapeDataString($uri.AbsolutePath.TrimStart('/')) -cne $ExpectedName) {
        throw [P1PreflightException]::new('INVALID_DATABASE_URL')
    }
    $credentials = $uri.UserInfo.Split(':', 2)
    return @{
        PGHOST = $uri.IdnHost; PGPORT = [string]$uri.Port; PGDATABASE = $ExpectedName
        PGUSER = [uri]::UnescapeDataString($credentials[0])
        PGPASSWORD = [uri]::UnescapeDataString($credentials[1])
        PGSSLMODE = 'verify-full'; PGSSLROOTCERT = $PostgresRootCertificate
        PGGSSENCMODE = 'disable'; PGSSLSNI = '1'; LC_ALL = 'C'
        PGCONNECT_TIMEOUT = '10'; PGOPTIONS = '-c default_transaction_read_only=on'
    }
}

function Get-ProductionSshArguments([string]$RemoteScript, [string]$Mode, [uri]$PrivateUrl, [string[]]$Extra) {
    return @('ssh', '--project', $ProductionDatabaseProjectId,
        '--environment', $ProductionDatabaseEnvironment, '--service', $ProductionDatabaseService,
        '--identity-file', (Resolve-Path -LiteralPath $ProductionSshIdentityFile).ProviderPath,
        '--', 'sh', '-c', ($RemoteScript.Replace("`r`n", "`n")), $Mode,
        [string]$PrivateUrl.Port, $ExpectedDatabaseName) + $Extra
}

function Read-ProductionSsh([uri]$PrivateUrl, [string]$Sql) {
    if ($Cloud -or !$ProductionSshIdentityFile -or !(Test-Path -LiteralPath $ProductionSshIdentityFile -PathType Leaf)) {
        throw [P1PreflightException]::new('PRODUCTION_EXISTING_SSH_IDENTITY_REQUIRED')
    }
    if (!$PrivateUrl -or $PrivateUrl.Scheme -notin @('postgres', 'postgresql') -or
        !$PrivateUrl.Host.EndsWith('.railway.internal') -or $PrivateUrl.Port -lt 1 -or
        $ExpectedDatabaseName -cnotmatch '^[a-zA-Z0-9_.-]{1,63}$' -or
        [uri]::UnescapeDataString($PrivateUrl.AbsolutePath.TrimStart('/')) -cne $ExpectedDatabaseName) {
        throw [P1PreflightException]::new('INVALID_PRODUCTION_PRIVATE_ENDPOINT')
    }
    $probe = Get-PrivateSshProbe
    try {
        $argsList = Get-ProductionSshArguments $probe 'p1-production-probe' $PrivateUrl @(($Sql.Replace("`r`n", "`n")))
        return Invoke-Tool $railway $argsList -CommandTimeoutSeconds 45
    } catch {
        throw [P1PreflightException]::new((Get-PrivateSshFailure $_.Exception 'PRODUCTION'))
    }
}

function Confirm-ApprovedCa([string]$Pem) {
    if ($Pem -cnotmatch '\A\s*-----BEGIN CERTIFICATE-----\s+[A-Za-z0-9+/=\s]+-----END CERTIFICATE-----\s*\z') {
        throw [P1PreflightException]::new('PG_CA_SINGLE_PEM_REQUIRED')
    }
    $cert = [Security.Cryptography.X509Certificates.X509Certificate2]::CreateFromPem($Pem)
    try {
        if ($cert.GetCertHashString([Security.Cryptography.HashAlgorithmName]::SHA256) -ine $ApprovedCaSha256) {
            throw [P1PreflightException]::new('PG_CA_APPROVED_FINGERPRINT_MISMATCH')
        }
        $constraints = $cert.Extensions['2.5.29.19']
        if ($constraints -isnot [Security.Cryptography.X509Certificates.X509BasicConstraintsExtension] -or
            !$constraints.CertificateAuthority -or $cert.NotBefore -gt (Get-Date) -or $cert.NotAfter -lt (Get-Date)) {
            throw [P1PreflightException]::new('PG_CA_NOT_VALID')
        }
    } finally { $cert.Dispose() }
}

function Read-Pg([hashtable]$Connection, [string]$Sql) {
    return Invoke-Tool $psql @('-X', '-w', '-At', '-v', 'ON_ERROR_STOP=1', '-c', $Sql) $Connection -ClassifyPgFailure
}

function Read-RehearsalSource([string]$Sql) {
    if ($ProductionSshSource) { return Read-ProductionSsh $sourcePrivate $Sql }
    return Read-Pg $sourceConnection $Sql
}

function Start-ProductionSshDump([uri]$PrivateUrl) {
    $dump = @'
set -eu
export PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=900000'
export PGPASSWORD="${POSTGRES_PASSWORD:-}"
export PGUSER="${POSTGRES_USER:-postgres}"
export PGPORT="$1" PGDATABASE="$2"
unset PGHOST
for dir in /var/run/postgresql /tmp; do
    if [ -S "$dir/.s.PGSQL.$PGPORT" ]; then export PGHOST="$dir"; break; fi
done
case "${PGHOST:-}" in /var/run/postgresql|/tmp) ;; *) exit 72 ;; esac
identity=$(psql -X -w -qAt -v ON_ERROR_STOP=1 -c "SELECT system_identifier::text || '|' || (current_setting('server_version_num')::int / 10000)::text FROM pg_control_system() WHERE inet_server_addr() IS NULL AND current_setting('transaction_read_only') = 'on'")
[ "$identity" = "$3|$4" ] || exit 76
case "$(pg_dump --version)" in "pg_dump (PostgreSQL) $4."*) ;; *) exit 77 ;; esac
exec pg_dump -w --format=custom --no-owner --no-privileges --lock-wait-timeout=5000
'@
    $argsList = Get-ProductionSshArguments $dump 'p1-production-dump' $PrivateUrl @($production, [string]$PostgresMajor)
    # Redirected stdout makes Railway use non-TTY SSH. Never decode the archive as text.
    return Start-Tool $railway $argsList
}

function Copy-Database([hashtable]$Connection) {
    $target = Start-Tool $docker @('exec', '-i', $container, 'pg_restore', '--exit-on-error',
        '--no-owner', '--no-privileges', '--single-transaction', '-U', 'postgres', '-d', $database) -InputStream
    $source = $null
    try {
        $targetOutput = $target.StandardOutput.ReadToEndAsync()
        $targetError = $target.StandardError.ReadToEndAsync()
        $source = if ($ProductionSshSource) {
            Start-ProductionSshDump $sourcePrivate
        } else {
            Start-Tool $pgDump @('-w', '--format=custom', '--no-owner', '--no-privileges', '--lock-wait-timeout=5000') $Connection
        }
        $sourceError = $source.StandardError.ReadToEndAsync()
        $timeout = [TimeSpan]::FromSeconds($TimeoutSeconds)
        if ($BackupArchivePath) {
            $archive = [IO.File]::Open($BackupArchivePath, [IO.FileMode]::CreateNew,
                [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
            $script:backupCreated = $true
            try {
                [void]$source.StandardOutput.BaseStream.CopyToAsync($archive).WaitAsync($timeout).GetAwaiter().GetResult()
                if (!$source.WaitForExit(10000) -or $source.ExitCode -ne 0 -or $archive.Length -eq 0) {
                    throw [P1PreflightException]::new('BACKUP_EXPORT_FAILED')
                }
                $archive.Flush($true)
                $archive.Position = 0
                $script:backupHash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($archive)).ToLowerInvariant()
                $archive.Position = 0
                [void]$archive.CopyToAsync($target.StandardInput.BaseStream).WaitAsync($timeout).GetAwaiter().GetResult()
            } finally {
                $archive.Dispose()
            }
        } else {
            [void]$source.StandardOutput.BaseStream.CopyToAsync($target.StandardInput.BaseStream).WaitAsync($timeout).GetAwaiter().GetResult()
        }
        $target.StandardInput.Close()
        if (!$source.WaitForExit(10000) -or !$target.WaitForExit($TimeoutSeconds * 1000) -or
            $source.ExitCode -ne 0 -or $target.ExitCode -ne 0) { throw [P1PreflightException]::new('COPY_FAILED') }
    } finally {
        foreach ($proc in @($source, $target)) {
            if ($null -eq $proc) { continue }
            if (!$proc.HasExited) { $proc.Kill($true) }
            $proc.Dispose()
        }
    }
}

function Invoke-Isolated([string[]]$Arguments, [switch]$Check) {
    return Invoke-Tool $docker (@('run', '--rm', '--network', "container:$container",
        '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--read-only', '--tmpfs', '/tmp',
        '-e', "DATABASE_URL=$localUrl", '-e', 'PRZEMAI_RESTORE_MODE=true',
        '-e', 'OPENAI_DAILY_REQUEST_LIMIT=0', '-e', 'OPENAI_MONTHLY_BUDGET_PLN=0',
        '-e', "PRZEMAI_PRODUCTION_CLUSTER_ID=$production", '-e', "PRZEMAI_EXPECTED_CLUSTER_ID=$restore",
        '-e', "PRZEMAI_EXPECTED_DATABASE_NAME=$database", $image) + $Arguments) -IsolatedCheck:$Check
}

try {
    $phase = 'backup-destination'
    if ($BackupOnly -and !$BackupArchivePath) {
        throw [P1PreflightException]::new('BACKUP_ONLY_ARCHIVE_PATH_REQUIRED')
    }

    if ($BackupArchivePath -and (!$ProductionSshSource -or $Cloud -or !$ReceiptPath -or
        ![IO.Path]::IsPathFullyQualified($BackupArchivePath))) {
        throw [P1PreflightException]::new('BACKUP_REQUIRES_OPERATOR_SSH_ABSOLUTE_PATH_AND_RECEIPT')
    }
    $psql = (Get-Command psql -CommandType Application | Select-Object -First 1).Source
    $railway = (Get-Command $RailwayCli -CommandType Application | Select-Object -First 1).Source
    if ((Invoke-Tool $psql @('--version')) -notmatch ('^psql \(PostgreSQL\) ' + $PostgresMajor + '\.')) {
        throw [P1PreflightException]::new('PSQL_MAJOR_MISMATCH')
    }
    if ([IO.Path]::GetExtension($railway) -in @('.cmd', '.bat')) { throw [P1PreflightException]::new('USE_STANDALONE_RAILWAY_EXE') }
    if ($PostgresRootCertificate -cne 'system' -and !(Test-Path -LiteralPath $PostgresRootCertificate -PathType Leaf)) {
        throw [P1PreflightException]::new('PG_TLS_CA_UNAVAILABLE')
    }
    if ($PostgresRootCertificate -cne 'system') {
        $PostgresRootCertificate = (Resolve-Path -LiteralPath $PostgresRootCertificate).ProviderPath
    }
    if (!$DiagnoseProductionConnection) {
        $git = (Get-Command git -CommandType Application | Select-Object -First 1).Source
        $docker = (Get-Command docker -CommandType Application | Select-Object -First 1).Source
        $pgDump = (Get-Command pg_dump -CommandType Application | Select-Object -First 1).Source
        if ($PostgresImage -notmatch ('^postgres:' + $PostgresMajor + '-bookworm@sha256:[0-9a-f]{64}$')) { throw [P1PreflightException]::new('POSTGRES_IMAGE_MAJOR_MISMATCH') }
        if ((Invoke-Tool $pgDump @('--version')) -notmatch ('^pg_dump \(PostgreSQL\) ' + $PostgresMajor + '\.')) {
            throw [P1PreflightException]::new('PG_DUMP_MAJOR_MISMATCH')
        }
        if ($ReceiptPath -and (Test-Path -LiteralPath $ReceiptPath)) { throw [P1PreflightException]::new('RECEIPT_ALREADY_EXISTS') }
        if ((Invoke-Tool $git @('rev-parse', '--verify', "$Candidate^{commit}")) -cne $Candidate) { throw [P1PreflightException]::new('CANDIDATE_NOT_FOUND') }
        if ((Invoke-Tool $docker @('context', 'show')) -notin @('default', 'desktop-linux') -or $env:DOCKER_HOST -or $env:DOCKER_CONTEXT) {
            throw [P1PreflightException]::new('LOCAL_DOCKER_REQUIRED')
        }
        $endpoint = Invoke-Tool $docker @('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}')
        if ($endpoint -notmatch '^(npipe:/{4}\./pipe/docker(?:_engine|DesktopLinuxEngine)|unix:///(var/run/docker\.sock|run/[^/]+/docker\.sock))$') {
            throw [P1PreflightException]::new('LOCAL_DOCKER_ENDPOINT_REQUIRED')
        }
        if ((Invoke-Tool $docker @('info', '--format', '{{.OSType}}')) -ne 'linux') { throw [P1PreflightException]::new('LINUX_CONTAINERS_REQUIRED') }
        if ($StagingEnvironment -ieq 'production') { throw [P1PreflightException]::new('STAGING_ENVIRONMENT_EQUALS_PRODUCTION') }

    }

    $phase = 'railway-configuration'
    if ($Cloud) {
        if (!$env:P1_RAILWAY_PRODUCTION_TOKEN -or
            (!$DiagnoseProductionConnection -and (!$env:P1_RAILWAY_STAGING_TOKEN -or
                $env:P1_RAILWAY_PRODUCTION_TOKEN -ceq $env:P1_RAILWAY_STAGING_TOKEN)) -or
            !$env:P1_PRODUCTION_READONLY_URL) { throw [P1PreflightException]::new('CLOUD_SCOPED_ACCESS_REQUIRED') }
    } else {
        $null = Invoke-Tool $railway @('whoami')
        $status = Invoke-Tool $railway @('status', '--json', '--project', $project, '--environment', 'production') | ConvertFrom-Json -AsHashtable
        if ($status['id'] -cne $project) { throw [P1PreflightException]::new('WRONG_RAILWAY_PROJECT') }
    }
    $sameProduction = $ProductionDatabaseProjectId -ieq $project -and $ProductionDatabaseEnvironment -ieq 'production'
    $sameStaging = $StagingDatabaseProjectId -ieq $project -and $StagingDatabaseEnvironment -ieq $StagingEnvironment
    $api = Get-RailwayVariables $project production $ProductionApiService $env:P1_RAILWAY_PRODUCTION_TOKEN
    $pgToken = if ($sameProduction) { $env:P1_RAILWAY_PRODUCTION_TOKEN } else { $env:P1_RAILWAY_PRODUCTION_DB_TOKEN }
    $pg = Get-RailwayVariables $ProductionDatabaseProjectId $ProductionDatabaseEnvironment $ProductionDatabaseService $pgToken
    if ($DiagnoseProductionConnection) {
        Confirm-DatabaseBinding $api $pg $ExpectedDatabaseName $sameProduction
        $privateUrl = [uri]$pg['DATABASE_URL']
        if ($DiagnoseMigrationLedger) {
            $phase = 'source-ssh-migration-ledger'
            $ledger = Read-ProductionSsh $privateUrl @'
SELECT json_build_object('cluster', system_identifier::text, 'rows', COALESCE((
  SELECT json_agg(row) FROM (
    SELECT migration_name AS name, checksum, finished_at IS NOT NULL AS finished
    FROM "_prisma_migrations" WHERE rolled_back_at IS NULL
    ORDER BY migration_name LIMIT 1001
  ) AS row
), '[]'::json))::text
FROM pg_control_system()
WHERE inet_server_addr() IS NULL AND current_setting('transaction_read_only') = 'on'
'@
            $evidence = $ledger | ConvertFrom-Json
            if ($evidence.cluster -cne $production -or $production -ceq $staging) {
                throw [P1PreflightException]::new('PRODUCTION_SSH_CLUSTER_MISMATCH')
            }
            $node = (Get-Command node -CommandType Application | Select-Object -First 1).Source
            $rowsJson = ConvertTo-Json -InputObject @($evidence.rows) -Compress -Depth 3
            return Invoke-Tool $node @('scripts/compareP1MigrationLedger.js', $Candidate, $RecordedProductionCommit) -InputText $rowsJson
        }
        if ($ProductionSshSocketDiagnostic) {
            $phase = 'source-ssh-identity-diagnostic'
            $identity = Read-ProductionSsh $privateUrl @'
SELECT system_identifier::text || '|' || (current_setting('server_version_num')::int / 10000)::text
FROM pg_control_system()
WHERE inet_server_addr() IS NULL AND current_setting('transaction_read_only') = 'on'
'@
            if ($identity -cne "$production|$PostgresMajor" -or $production -ceq $staging) {
                throw [P1PreflightException]::new('PRODUCTION_SSH_CLUSTER_MISMATCH')
            }
            Write-Output '{"diagnostic":"PASS","transport":"railway-ssh-unix-socket","cluster":"verified","transaction":"read-only"}'
            return
        }
        if ($ProductionSshIdentityFile -and !$ApprovedCaSha256) {
            throw [P1PreflightException]::new('PG_CA_INDEPENDENT_FINGERPRINT_REQUIRED')
        }
        if ($ApprovedCaSha256) {
            $phase = 'source-approved-ca'
            if ($ProductionSshIdentityFile -and $PostgresRootCertificate -ceq 'system') {
                $response = Read-ProductionSsh $privateUrl @'
WITH ca AS MATERIALIZED (
    SELECT pg_read_binary_file(current_setting('ssl_ca_file'), 0, 65537) AS bytes
    WHERE inet_server_addr() IS NULL AND current_setting('transaction_read_only') = 'on'
      AND current_setting('ssl_ca_file') <> ''
)
SELECT system_identifier::text || '|' || (current_setting('server_version_num')::int / 10000)::text || '|'
       || translate(encode(ca.bytes, 'base64'), E'\n\r', '')
FROM pg_control_system() CROSS JOIN ca
WHERE length(ca.bytes) <= 65536
  AND convert_from(ca.bytes, 'UTF8') ~ '^[[:space:]]*-----BEGIN CERTIFICATE-----[[:space:]]+[A-Za-z0-9+/=[:space:]]+-----END CERTIFICATE-----[[:space:]]*$'
'@
                $parts = $response -csplit '\|', 3
                if ($parts.Count -ne 3 -or $parts[0] -cne $production -or $parts[1] -cne [string]$PostgresMajor) {
                    throw [P1PreflightException]::new('PG_CA_SOURCE_OR_FILE_UNVERIFIED')
                }
                $pem = [Text.Encoding]::ASCII.GetString([Convert]::FromBase64String($parts[2]))
                if ($pem.Length -gt 65536) { throw [P1PreflightException]::new('PG_CA_SINGLE_PEM_REQUIRED') }
                Confirm-ApprovedCa $pem
                New-Item -ItemType Directory -Path $temp | Out-Null
                $PostgresRootCertificate = Join-Path $temp 'verified-ca.pem'
                [IO.File]::WriteAllText($PostgresRootCertificate, $pem)
            } elseif ($PostgresRootCertificate -cne 'system') {
                Confirm-ApprovedCa ([IO.File]::ReadAllText($PostgresRootCertificate))
            } else {
                throw [P1PreflightException]::new('PG_CA_SOURCE_REQUIRED')
            }
        }
        $sourceConnection = Get-PgConnection $pg['DATABASE_PUBLIC_URL'] $ExpectedDatabaseName
        if ($Cloud) {
            $credential = Get-PgConnection $env:P1_PRODUCTION_READONLY_URL $ExpectedDatabaseName
            if ($credential.PGHOST -cne $sourceConnection.PGHOST -or $credential.PGPORT -ne $sourceConnection.PGPORT -or
                $credential.PGUSER -ceq $sourceConnection.PGUSER) { throw [P1PreflightException]::new('CLOUD_READONLY_BINDING_MISMATCH') }
            $sourceConnection = $credential
        }
        $phase = 'source-postgresql-diagnostic'
        $identity = Read-Pg $sourceConnection @'
SELECT system_identifier::text || '|' || (current_setting('server_version_num')::int / 10000)::text
FROM pg_control_system()
WHERE current_setting('transaction_read_only') = 'on'
  AND EXISTS (SELECT FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl)
'@
        if ($identity -cne "$production|$PostgresMajor") {
            throw [P1PreflightException]::new('PG_DIAGNOSTIC_IDENTITY_VERSION_OR_TLS_MISMATCH')
        }
        Write-Output '{"diagnostic":"PASS","tls":"verify-full","cluster":"verified","transaction":"read-only"}'
        return
    }
    $stagePgToken = if ($sameStaging) { $env:P1_RAILWAY_STAGING_TOKEN } else { $env:P1_RAILWAY_STAGING_DB_TOKEN }
    $stagePg = Get-RailwayVariables $StagingDatabaseProjectId $StagingDatabaseEnvironment $StagingDatabaseService $stagePgToken
    if ($api['WHATSAPP_PHONE_NUMBER_ID'] -cne $ExpectedWhatsAppPhoneNumberId -or
        !$api.Contains('WHATSAPP_APP_SECRET') -or $api['WHATSAPP_APP_SECRET'] -ceq '' -or
        !$api.Contains('WHATSAPP_VERIFY_TOKEN') -or $api['WHATSAPP_VERIFY_TOKEN'] -ceq '' -or
        $api['WHATSAPP_ORGANIZATION_ID'] -cnotmatch '^[a-zA-Z0-9_-]{1,128}$' -or
        $api['WHATSAPP_AUTO_REPLY_ENABLED'] -cnotin @($null, '', 'false')) { throw [P1PreflightException]::new('WHATSAPP_CONFIGURATION_MISMATCH') }
    $stagePublic = [string]$stagePg['DATABASE_PUBLIC_URL']
    $stagePrivate = [uri]$stagePg['DATABASE_URL']
    $stageUrl = if ($stagePublic) { [uri]$stagePublic } else { $stagePrivate }
    if (!$stageUrl -or !$stageUrl.AbsolutePath) { throw [P1PreflightException]::new('STAGING_DATABASE_ENDPOINT_REQUIRED') }
    $stageName = [uri]::UnescapeDataString($stageUrl.AbsolutePath.TrimStart('/'))
    Confirm-DatabaseBinding $api $pg $ExpectedDatabaseName $sameProduction
    $worker = Get-RailwayVariables $project production $ProductionWorkerService $env:P1_RAILWAY_PRODUCTION_TOKEN
    Confirm-DatabaseBinding $worker $pg $ExpectedDatabaseName $sameProduction
    $stageApi = Get-RailwayVariables $project $StagingEnvironment $StagingApiService $env:P1_RAILWAY_STAGING_TOKEN
    Confirm-DatabaseBinding $stageApi $stagePg $stageName $sameStaging
    if ($StagingWorkerService) {
        $stageWorker = Get-RailwayVariables $project $StagingEnvironment $StagingWorkerService $env:P1_RAILWAY_STAGING_TOKEN
        Confirm-DatabaseBinding $stageWorker $stagePg $stageName $sameStaging
        Remove-Variable stageWorker
    }
    Remove-Variable worker, stageApi, pgToken, stagePgToken
    $sourcePrivate = [uri]$pg['DATABASE_URL']
    if ($ProductionSshSource -and $Cloud) { throw [P1PreflightException]::new('PRODUCTION_SSH_SOURCE_REQUIRES_OPERATOR_SESSION') }
    $sourceConnection = if (!$ProductionSshSource) { Get-PgConnection $pg['DATABASE_PUBLIC_URL'] $ExpectedDatabaseName } else { $null }
    $stageConnection = if ($stagePublic) { Get-PgConnection $stagePublic $stageName } else { $null }
    if ($Cloud) {
        foreach ($pair in @(
            @{ Endpoint = $sourceConnection; Url = $env:P1_PRODUCTION_READONLY_URL }
            if ($stageConnection) { @{ Endpoint = $stageConnection; Url = $env:P1_STAGING_READONLY_URL } }
        )) {
            if (!$pair.Url) { throw [P1PreflightException]::new('CLOUD_SCOPED_ACCESS_REQUIRED') }
            $credential = Get-PgConnection $pair.Url $pair.Endpoint.PGDATABASE
            if ($credential.PGHOST -cne $pair.Endpoint.PGHOST -or $credential.PGPORT -ne $pair.Endpoint.PGPORT -or
                $credential.PGUSER -ceq $pair.Endpoint.PGUSER) { throw [P1PreflightException]::new('CLOUD_READONLY_BINDING_MISMATCH') }
            $pair.Endpoint.PGUSER = $credential.PGUSER
            $pair.Endpoint.PGPASSWORD = $credential.PGPASSWORD
        }
        Remove-Variable pair, credential
    }
    $org = $api['WHATSAPP_ORGANIZATION_ID']
    Remove-Variable api, pg, stagePg
    $phase = 'source-identities'
    $identityQuery = 'SELECT system_identifier::text FROM pg_control_system()'
    $sourceIdentityQuery = if ($ProductionSshSource) {
        "$identityQuery WHERE inet_server_addr() IS NULL AND current_setting('transaction_read_only') = 'on'"
    } else { $identityQuery }
    if ((Read-RehearsalSource $sourceIdentityQuery) -cne $production) { throw [P1PreflightException]::new('SOURCE_CLUSTER_MISMATCH') }
    $phase = 'staging-identity'
    $stagingIdentity = if ($stageConnection) {
        Read-Pg $stageConnection $identityQuery
    } else {
        Read-PrivateStagingIdentity $stagePrivate $stageName
    }
    if ($stagingIdentity -cne $staging -or $stagingIdentity -ceq $production) { throw [P1PreflightException]::new('STAGING_CLUSTER_MISMATCH') }
    $phase = 'source-role-and-binding'
    if ($Cloud) {
        $roleCheck = @'
SELECT
  (SELECT count(*) FROM pg_roles
    WHERE (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls
           OR rolname IN ('pg_write_all_data', 'pg_execute_server_program', 'pg_write_server_files'))
      AND pg_has_role(current_user, oid, 'MEMBER'))
  + (SELECT count(*) FROM pg_namespace
     WHERE nspname !~ '^pg_' AND nspname <> 'information_schema'
       AND has_schema_privilege(oid, 'CREATE'))
  + (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' AND c.relkind IN ('r','p','v','f')
       AND has_table_privilege(c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER'))
  + CASE WHEN has_database_privilege(current_database(), 'CREATE') THEN 1 ELSE 0 END
'@
        if ((Read-Pg $sourceConnection $roleCheck) -cne '0' -or
            ($stageConnection -and (Read-Pg $stageConnection $roleCheck) -cne '0')) { throw [P1PreflightException]::new('CLOUD_DATABASE_ROLE_TOO_PRIVILEGED') }
    }
    Remove-Variable stageConnection
    $orgQuery = "SELECT count(*) FROM `"Organization`" WHERE id = '$org' AND status = 'ACTIVE' AND (name ~* '^dekonica($|[^[:alnum:]_])' OR `"displayName`" ~* '^dekonica($|[^[:alnum:]_])')"
    if ((Read-RehearsalSource $orgQuery) -cne '1') { throw [P1PreflightException]::new('DEKONICA_BINDING_MISMATCH') }
    if ((Read-RehearsalSource "SELECT current_setting('server_version_num')::int / 10000") -ne [string]$PostgresMajor) {
        throw [P1PreflightException]::new('POSTGRES_MAJOR_VERSION_MISMATCH')
    }

    if ($BackupOnly) {
        $quiescentSql = @'
SELECT
  (SELECT count(*) FROM "Task" WHERE status::text = 'IN_PROGRESS')
  + (SELECT count(*) FROM "Agent" WHERE status::text = 'RUNNING')
  + (SELECT count(*) FROM "History" WHERE type = 'KALDEVA_SALES' AND report->>'status' = 'running')
  + (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()
     AND backend_type = 'client backend' AND pid <> pg_backend_pid())
'@
        if ($RequireQuiescent) {
            $phase = 'backup-only-quiescence-before'
            if ((Read-RehearsalSource $quiescentSql) -cne '0') {
                throw [P1PreflightException]::new('PRODUCTION_DATABASE_NOT_QUIESCENT')
            }
        }
        $phase = 'backup-only-export'
        $restoreTool = (Get-Command pg_restore -CommandType Application | Select-Object -First 1).Source
        if ((Invoke-Tool $restoreTool @('--version')) -notmatch ('^pg_restore \(PostgreSQL\) ' + $PostgresMajor + '\.')) {
            throw [P1PreflightException]::new('PG_RESTORE_MAJOR_MISMATCH')
        }
        $backup = [IO.File]::Open($BackupArchivePath, [IO.FileMode]::CreateNew,
            [IO.FileAccess]::Write, [IO.FileShare]::None)
        $backupCreated = $true
        $dump = $null
        try {
            $dump = Start-ProductionSshDump $sourcePrivate
            $null = $dump.StandardError.ReadToEndAsync()
            [void]$dump.StandardOutput.BaseStream.CopyToAsync($backup).WaitAsync(
                [TimeSpan]::FromSeconds($TimeoutSeconds)).GetAwaiter().GetResult()
            if (!$dump.WaitForExit(10000) -or $dump.ExitCode -ne 0 -or $backup.Length -eq 0) {
                throw [P1PreflightException]::new('BACKUP_EXPORT_FAILED')
            }
            $backup.Flush($true)
        } finally {
            $backup.Dispose()
            if ($dump) {
                if (!$dump.HasExited) { $dump.Kill($true) }
                $dump.Dispose()
            }
        }
        if ($RequireQuiescent) {
            $phase = 'backup-only-quiescence-after'
            if ((Read-RehearsalSource $quiescentSql) -cne '0') {
                throw [P1PreflightException]::new('PRODUCTION_DATABASE_NOT_QUIESCENT')
            }
        }
        $phase = 'backup-only-validate'
        $null = Invoke-Tool $restoreTool @('--list', $BackupArchivePath)
        $receipt = [ordered]@{
            result = 'PASS'; completedAtUtc = [DateTime]::UtcNow.ToString('o')
            productionCluster = $production; productionChanged = $false
            backupArchiveSha256 = (Get-FileHash -LiteralPath $BackupArchivePath -Algorithm SHA256).Hash.ToLowerInvariant()
            backupArchiveListVerified = $true; backupRestoreVerified = $false
            quiescenceSamplesVerified = [bool]$RequireQuiescent
        } | ConvertTo-Json
        New-Item -ItemType File -Path $ReceiptPath -Value $receipt | Out-Null
        $backupVerified = $true
        Write-Output $receipt
        return
    }

    $phase = 'prepare-isolated-runner'
    New-Item -ItemType Directory -Path $temp | Out-Null
    $archive = Join-Path $temp 'candidate.tar'
    $paths = @('package.json', 'package-lock.json', 'prisma', 'lib/openAIRequestPolicy.js')
    $checks = Join-Path $temp 'checks'
    New-Item -ItemType Directory -Path $checks | Out-Null
    foreach ($file in @('checkP1Isolation.js', 'preflightP1.js', 'check-ai-release-budget.js', 'p1MigrationChecksum.js')) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $checks
    }
    $null = Invoke-Tool $git (@('archive', '--output', $archive, $Candidate, '--') + $paths)
    $dockerfile = @'
FROM __PINNED_POSTGRES_IMAGE__ AS postgres
FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb
WORKDIR /app
COPY --from=postgres /usr/lib/*/libssl.so.3 /usr/lib/*/libcrypto.so.3 /usr/lib/
RUN ldconfig
ADD candidate.tar .
COPY checks/ scripts/
RUN npm ci --ignore-scripts --no-audit --no-fund && ./node_modules/.bin/prisma generate
USER node
'@
    $dockerfile = $dockerfile.Replace('__PINNED_POSTGRES_IMAGE__', $PostgresImage)
    [IO.File]::WriteAllText((Join-Path $temp 'Dockerfile'), $dockerfile)
    $null = Invoke-Tool $docker @('build', '-t', $image, $temp)
    $built = $true
    $restoreRoot = if ($PostgresMajor -eq 18) { '/var/lib/postgresql' } else { '/var/lib/postgresql/data' }
    $restoreData = if ($PostgresMajor -eq 18) { '/var/lib/postgresql/18/docker' } else { $restoreRoot }
    $restoreMount = "${restoreRoot}:rw"
    $started = $true
    $null = Invoke-Tool $docker @('run', '-d', '--network', 'none', '--tmpfs',
        $restoreMount, '-e', "PGDATA=$restoreData", '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '--name', $container, $PostgresImage)
    if ((Invoke-Tool $docker @('inspect', '--format', '{{.HostConfig.NetworkMode}} {{json .HostConfig.PortBindings}}', $container)) -notmatch '^none (null|\{\})$') {
        throw [P1PreflightException]::new('RESTORE_NETWORK_NOT_ISOLATED')
    }
    $mounts = Invoke-Tool $docker @('inspect', '--format', '{{json .HostConfig.Tmpfs}} {{json .Mounts}}', $container)
    if (!$mounts.StartsWith(('{"' + $restoreRoot + '":"rw"} ')) -or $mounts -match '"Type":"(bind|volume)"') {
        throw [P1PreflightException]::new('RESTORE_STORAGE_NOT_TEMPORARY')
    }
    $phase = 'restore-cluster'
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        try {
            $restore = Invoke-Tool $docker @('exec', $container, 'psql', '-h', '127.0.0.1', '-X', '-At',
                '-U', 'postgres', '-d', 'postgres', '-c', $identityQuery)
            break
        } catch {
            if ($attempt -eq 29) { throw }
            Start-Sleep -Seconds 1
        }
    }
    if ($restore -cnotmatch '^[0-9]{15,22}$' -or $restore -in @($production, $staging)) { throw [P1PreflightException]::new('RESTORE_CLUSTER_MISMATCH') }
    $restoreMajor = Invoke-Tool $docker @('exec', $container, 'psql', '-X', '-At', '-U', 'postgres',
        '-d', 'postgres', '-c', "SELECT current_setting('server_version_num')::int / 10000")
    if ($restoreMajor -cne [string]$PostgresMajor) { throw [P1PreflightException]::new('RESTORE_POSTGRES_MAJOR_MISMATCH') }
    $null = Invoke-Tool $docker @('exec', $container, 'createdb', '-U', 'postgres', $database)
    $phase = 'copy-production'
    Copy-Database $sourceConnection
    if ((Read-RehearsalSource $sourceIdentityQuery) -cne $production) { throw [P1PreflightException]::new('SOURCE_CLUSTER_CHANGED') }
    Remove-Variable sourceConnection

    $phase = 'restore-before'
    $before = Invoke-Isolated @('node', 'scripts/checkP1Isolation.js', 'restore-before') -Check | ConvertFrom-Json
    if (!$before.isolated -or $before.phase -ne 'restore-before') { throw [P1PreflightException]::new('RESTORE_BEFORE_INVALID') }
    $integritySql = 'SELECT (SELECT count(*) FROM "User"), (SELECT count(*) FROM "Organization"), (SELECT count(*) FROM "OrganizationMembership"), (SELECT count(*) FROM "FinancialDocument")'
    $integrityArgs = @('exec', $container, 'psql', '-X', '-At', '-v', 'ON_ERROR_STOP=1',
        '-U', 'postgres', '-d', $database, '-c', $integritySql)
    $rowCounts = Invoke-Tool $docker $integrityArgs
    $phase = 'migrate-isolated-copy'
    $null = Invoke-Isolated @('./node_modules/.bin/prisma', 'migrate', 'deploy')
    $phase = 'restore-after'
    $after = Invoke-Isolated @('node', 'scripts/checkP1Isolation.js', 'restore-after') -Check | ConvertFrom-Json
    if (!$after.isolated -or $after.phase -ne 'restore-after' -or @($after.pending).Count -ne 0) { throw [P1PreflightException]::new('RESTORE_AFTER_INVALID') }
    $binding = Invoke-Tool $docker @('exec', $container, 'psql', '-X', '-At', '-v', 'ON_ERROR_STOP=1',
        '-U', 'postgres', '-d', $database, '-c', $orgQuery)
    if ($binding -cne '1') { throw [P1PreflightException]::new('RESTORED_DEKONICA_BINDING_MISMATCH') }

    if ((Invoke-Tool $docker $integrityArgs) -cne $rowCounts) {
        throw [P1PreflightException]::new('RESTORED_CORE_ROW_COUNTS_CHANGED')
    }

    $phase = 'discard-isolated-copy'
    $null = Invoke-Tool $docker @('rm', '-f', '-v', $container)
    $started = $false
    $phase = 'write-receipt'
    $receipt = [ordered]@{
        result = 'PASS'; candidate = $Candidate; completedAtUtc = [DateTime]::UtcNow.ToString('o')
        productionCluster = $production; stagingCluster = $staging; restoreCluster = $restore
        pendingBefore = @($before.pending); queuesBefore = $before.queues; queuesAfter = $after.queues
        coreRowCountsPreserved = $true
        productionChanged = $false
    }
    if ($BackupArchivePath) {
        $receipt.backupArchiveSha256 = $backupHash
        $receipt.backupRestoreVerified = $true
    }
    $receipt = $receipt | ConvertTo-Json -Depth 8
    if ($ReceiptPath) { New-Item -ItemType File -Path $ReceiptPath -Value $receipt | Out-Null }
    $backupVerified = $true
    Write-Output $receipt
} catch {
    # External errors may contain URLs, credentials, SQL or personal data.
    $reason = if ($_.Exception -is [P1PreflightException]) { $_.Exception.Message } else { 'OPERATION_FAILED' }
    $line = $_.InvocationInfo.ScriptLineNumber
    $type = $_.Exception.GetType().Name
    throw "P1_PREFLIGHT_BLOCKED [$phase] line=$line type=$type $reason"
} finally {
    if ($backupCreated -and !$backupVerified) {
        try { Remove-Item -LiteralPath $BackupArchivePath -Force } catch { Write-Warning 'Cleanup required for incomplete backup archive' }
    }
    if ($started) {
        try { $null = Invoke-Tool $docker @('rm', '-f', '-v', $container) } catch { Write-Warning "Cleanup required for local container $container" }
    }
    if ($built) {
        try { $null = Invoke-Tool $docker @('image', 'rm', $image) } catch { Write-Warning "Cleanup required for local image $image" }
    }
    if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Recurse -Force }
}
