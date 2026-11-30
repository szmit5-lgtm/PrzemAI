#requires -Version 7.4
[CmdletBinding()]
param(
    [string]$RailwayCli = 'railway',
    [string]$SshIdentityFile = (Join-Path $HOME '.ssh/id_ed25519')
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$project = '8b898b94-7bca-4a34-af28-8f114d776825'
$environment = '64404202-9c65-4076-a917-111e6448281a'
$service = '1f155ed3-d2b7-4d65-b476-c040d02d8fa6'
$candidate = '09acc2d1674b1fb38b44c5a3d20d2ee0bd3fd1c7'
if (!(Test-Path -LiteralPath $SshIdentityFile -PathType Leaf)) { throw 'STAGING_SSH_KEY_REQUIRED' }
$scope = @('--project', $project, '--environment', $environment, '--service', $service)

function Invoke-Railway([string[]]$Arguments, [string]$Failure, [int]$Timeout = 45) {
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = $RailwayCli
    $start.UseShellExecute = $false
    $start.RedirectStandardInput = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    foreach ($argument in $Arguments) { $start.ArgumentList.Add($argument) }
    $process = [Diagnostics.Process]::Start($start)
    try {
        $process.StandardInput.Close()
        $out = $process.StandardOutput.ReadToEndAsync()
        $null = $process.StandardError.ReadToEndAsync()
        if (!$process.WaitForExit($Timeout * 1000) -or $process.ExitCode -ne 0) { throw $Failure }
        return $out.GetAwaiter().GetResult().Trim()
    } finally {
        if (!$process.HasExited) { $process.Kill($true) }
        $process.Dispose()
    }
}

function Get-LatestStagingDeployment {
    $raw = Invoke-Railway (@('deployment', 'list', '--json', '--limit', '1') + $scope) 'STAGING_DEPLOYMENT_LIST_FAILED'
    $deployment = @(ConvertFrom-Json -AsHashtable -InputObject $raw)
    if ($deployment.Count -ne 1 -or $deployment[0]['id'] -notmatch '^[a-f0-9-]{36}$') { throw 'STAGING_DEPLOYMENT_UNVERIFIED' }
    return $deployment[0]
}

function Test-StagingRuntime([string]$DeploymentId, [switch]$RequireP1Schema) {
    $program = @'
const keys = ["OPENAI_API_KEY","ANTHROPIC_API_KEY","TELEGRAM_TOKEN","TELEGRAM_WEBHOOK_SECRET","WHATSAPP_APP_SECRET","WHATSAPP_ACCESS_TOKEN","DEKONICA_MAIL_PASSWORD"];
const switches = ["KSEF_SYNC_ENABLED","KSEF_DEHERUS_SYNC_ENABLED","KSEF_OWNER_BOOT_RUN","CLAUDE_DEV_ENABLED","TELEGRAM_NOTIFICATIONS_ENABLED","TELEGRAM_WEBHOOK_AUTO_REGISTER","WHATSAPP_SEND_ENABLED","WHATSAPP_OUTBOUND_ENABLED","WHATSAPP_AUTO_REPLY_ENABLED"];
async function check() {
  const e = process.env;
  const url = new URL(e.DATABASE_URL);
  if (e.RAILWAY_PROJECT_ID !== "8b898b94-7bca-4a34-af28-8f114d776825" ||
      e.RAILWAY_ENVIRONMENT_ID !== "64404202-9c65-4076-a917-111e6448281a" ||
      e.RAILWAY_SERVICE_ID !== "1f155ed3-d2b7-4d65-b476-c040d02d8fa6" ||
      e.RAILWAY_DEPLOYMENT_ID !== process.argv[2] ||
      !["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== "postgres-vycl.railway.internal" ||
      (url.port && url.port !== "5432") || url.pathname !== "/railway" || url.hash ||
      [...url.searchParams].some(([k,v]) => k !== "schema" || v !== "public") ||
      keys.some(k => e[k]) || switches.some(k => e[k] && e[k] !== "false")) throw Error();
  const { PrismaClient } = require("@prisma/client");
  const db = new PrismaClient();
  try {
    await db.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const [row] = await tx.$queryRaw`SELECT system_identifier::text AS cluster FROM pg_control_system()`;
      if (row?.cluster !== "7708100274115854395") throw Error();
      if (process.argv[3] === "p1") {
        const [schema] = await tx.$queryRaw`
          SELECT count(DISTINCT migration_name)::int AS applied
          FROM "_prisma_migrations"
          WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL AND migration_name IN (
            '20261126150000_telegram_natural_chat', '20261126160000_investment_workspace',
            '20261126170000_openai_request_budget', '20261126171000_keep_orphaned_investment_tasks_private',
            '20261126180000_openai_monthly_budget', '20261127120000_whatsapp_chat_draft',
            '20261129153000_whatsapp_outbound'
          )
        `;
        if (schema?.applied !== 7) throw Error();
      }

    });
    const port = e.PORT || "3000";
    if (!/^\d{1,5}$/.test(port)) throw Error();
    const response = await fetch("http://127.0.0.1:" + port + "/health", { signal: AbortSignal.timeout(5000), redirect: "error" });
    if (!response.ok || (await response.json()).status !== "ok") throw Error();
  } finally { await db.$disconnect(); }
}
check().then(() => console.log("STAGING_RUNTIME_VERIFIED")).catch(() => { process.exitCode = 1; });
'@
    $encoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($program))
    $key = (Resolve-Path -LiteralPath $SshIdentityFile).ProviderPath
    $mode = if ($RequireP1Schema) { 'p1' } else { 'base' }
    $result = Invoke-Railway (@('ssh') + $scope + @('--identity-file', $key, '--', 'node', '-e',
        'eval(Buffer.from(process.argv[1],"base64").toString("utf8"))', $encoded, $DeploymentId, $mode)) 'STAGING_RUNTIME_PROBE_FAILED'
    if ($result -cne 'STAGING_RUNTIME_VERIFIED') { throw 'STAGING_RUNTIME_UNVERIFIED' }
}

$previous = Get-LatestStagingDeployment
if ($previous['status'] -ine 'SUCCESS') { throw 'STAGING_ACTIVE_DEPLOYMENT_NOT_VERIFIED' }
Test-StagingRuntime $previous['id']
$current = $previous
if (!$previous['meta'] -or $previous['meta']['commitHash'] -cne $candidate) {
    # Railway's explicit commit redeploy targets an existing service and leaves source settings intact.
    $null = Invoke-Railway (@('redeploy', '--commit', $candidate, '--yes', '--json') + $scope) 'STAGING_CANDIDATE_DEPLOY_FAILED' 120
    $current = $null
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        $observed = Get-LatestStagingDeployment
        if ($observed['id'] -cne $previous['id']) {
            if (!$observed['meta'] -or $observed['meta']['commitHash'] -cne $candidate) { throw 'STAGING_UNEXPECTED_DEPLOYMENT' }
            if ($observed['status'] -ieq 'SUCCESS') { $current = $observed; break }
            if ($observed['status'] -in @('FAILED', 'CRASHED', 'REMOVED', 'CANCELED', 'CANCELLED', 'SKIPPED')) {
                throw 'STAGING_CANDIDATE_NOT_HEALTHY'
            }
        }
        Start-Sleep -Seconds 5
    }
    if (!$current) { throw 'STAGING_DEPLOYMENT_NOT_CONFIRMED' }
}
Test-StagingRuntime $current['id'] -RequireP1Schema
[ordered]@{
    candidate = $candidate
    stagingApiDeployment = $current['id']
    previousStagingApiDeployment = $previous['id']
    stagingApiHealthClusterAndLedgerVerified = $true
    rolloutAuthorizedByThisScript = $false
} | ConvertTo-Json
