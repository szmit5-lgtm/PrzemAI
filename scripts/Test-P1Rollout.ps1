#requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$ReceiptPath,
    [Parameter(Mandatory)][string]$WwwProductionUrl,
    [string]$RailwayCli = 'railway'
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$PSNativeCommandUseErrorActionPreference = $true
$candidate = 'fd8abc556f5fb8c76f8abe19eb5fe3add15be1f3'
$rollbackSha = 'f04909be965db59b4f163cee8812816ab4fb5014'
$production = '7673220878021664822'
$applicationProject = '8b898b94-7bca-4a34-af28-8f114d776825'
$uri = [uri]$WwwProductionUrl
if ($uri.Scheme -cne 'https' -or !$uri.Host -or $uri.UserInfo -or $uri.Query -or $uri.Fragment) {
    throw 'P1_VALID_HTTPS_WWW_ORIGIN_REQUIRED'
}
$receipt = Get-Content -Raw -LiteralPath $ReceiptPath | ConvertFrom-Json
if ($receipt.result -cne 'PASS' -or $receipt.candidate -cne $candidate -or
    $receipt.productionCluster -cne $production -or $receipt.stagingCluster -cne '7708100274115854395' -or
    $receipt.restoreCluster -cnotmatch '^\d{15,22}$' -or
    $receipt.restoreCluster -in @($receipt.productionCluster, $receipt.stagingCluster) -or
    $receipt.productionChanged -ne $false -or $receipt.coreRowCountsPreserved -ne $true -or
    @($receipt.pendingBefore).Count -ne 7) { throw 'P1_REHEARSAL_RECEIPT_DOES_NOT_MATCH' }
foreach ($queues in @($receipt.queuesBefore, $receipt.queuesAfter)) {
    foreach ($name in @('queued', 'running', 'runningAgents', 'queuedSales', 'runningSales')) {
        if ($queues.$name -ne 0) { throw 'P1_REHEARSAL_QUEUE_NOT_EMPTY' }
    }
}

$null = & $RailwayCli whoami
& $RailwayCli status --project $applicationProject --environment production
foreach ($service in @('PrzemAI', 'PrzemAI-worker-production')) {
    & $RailwayCli deployment list --project $applicationProject --environment production --service $service --limit 3
}
& vercel inspect ($uri.GetLeftPart([UriPartial]::Authority))

$artifact = Join-Path (Get-Location) ('rollback-f04909be-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $artifact | Out-Null
& gh run download 46526430006 --repo szmit5-lgtm/PrzemAI --name przemai-rollback-f04909be --dir $artifact
$archive = Join-Path $artifact 'przemai-rollback-f04909be.tar.gz'
$checksum = (Get-Content -Raw -LiteralPath (Join-Path $artifact 'przemai-rollback-f04909be.sha256')).Trim()
if ($checksum -cnotmatch '^([a-f0-9]{64})\s+\*?przemai-rollback-f04909be\.tar\.gz$') {
    throw 'P1_ROLLBACK_CHECKSUM_FILE_INVALID'
}
$expectedHash = $Matches[1]
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ine $expectedHash) { throw 'P1_ROLLBACK_ARCHIVE_HASH_MISMATCH' }
& docker image load --input $archive
$image = 'przemai-rollback:f04909be'
$revision = & docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' $image
if ($revision -cne $rollbackSha) { throw 'P1_ROLLBACK_IMAGE_REVISION_MISMATCH' }
$imageId = & docker image inspect --format '{{.Id}}' $image

[ordered]@{
    candidate = $candidate
    rehearsalReceiptMatches = $true
    rollbackArchive = $archive
    rollbackArchiveSha256 = $expectedHash
    rollbackImageId = $imageId
    rolloutAuthorizedByThisScript = $false
} | ConvertTo-Json
