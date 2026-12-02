#requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Mandatory)][uri[]]$ApiOrigins,
    [Parameter(Mandatory)][uri]$WebOrigin,
    [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9._-]{8,80}$')][string]$WindowId,
    [switch]$ApiOnlyWeb
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($ApiOrigins.Count -lt 2 -or @($ApiOrigins.Host | Sort-Object -Unique).Count -lt 2 -or
    -not ($ApiOrigins.Host -match '\.up\.railway\.app$')) {
    throw 'DIRECT_RAILWAY_AND_PUBLIC_API_ORIGINS_REQUIRED'
}
foreach ($origin in @($ApiOrigins) + @($WebOrigin)) {
    if (!$origin.IsAbsoluteUri -or $origin.Scheme -cne 'https' -or
        $origin.AbsolutePath -cne '/' -or $origin.Query -or $origin.Fragment -or $origin.UserInfo -or
        !$origin.IsDefaultPort) { throw 'INVALID_MAINTENANCE_ORIGIN' }
}
$client = [Net.Http.HttpClient]::new([Net.Http.HttpClientHandler]@{ AllowAutoRedirect = $false })
$client.Timeout = [TimeSpan]::FromSeconds(10)
function Assert-Maintenance([uri]$Origin, [string]$Route, [Net.Http.HttpMethod]$Method) {
    $request = [Net.Http.HttpRequestMessage]::new($Method, [uri]::new($Origin, $Route))
    try {
        if ($Method -eq [Net.Http.HttpMethod]::Post) {
            # No credentials or real events. Verify only after GET is fenced.
            $request.Content = [Net.Http.StringContent]::new('{}', [Text.Encoding]::UTF8, 'application/json')
        }
        $response = $client.Send($request, [Net.Http.HttpCompletionOption]::ResponseHeadersRead)
        try {
            if ([int]$response.StatusCode -ne 503 -or
                !$response.Headers.Contains('X-PrzemAI-Maintenance') -or
                (@($response.Headers.GetValues('X-PrzemAI-Maintenance')) -join ',') -cne $WindowId -or
                !$response.Headers.CacheControl -or !$response.Headers.CacheControl.NoStore) {
                throw 'MAINTENANCE_FENCE_NOT_VERIFIED'
            }
        } finally { $response.Dispose() }
    } finally { $request.Dispose() }
}
try {
    foreach ($origin in $ApiOrigins) {
        foreach ($route in @('/health', '/api/chat', '/api/whatsapp/webhook', '/api/telegram/webhook')) {
            Assert-Maintenance $origin $route ([Net.Http.HttpMethod]::Get)
        }
    }
    if (!$ApiOnlyWeb) { Assert-Maintenance $WebOrigin '/' ([Net.Http.HttpMethod]::Get) }
    Assert-Maintenance $WebOrigin '/api/chat' ([Net.Http.HttpMethod]::Get)
    foreach ($origin in @($ApiOrigins) + @($WebOrigin)) {
        foreach ($route in @('/api/chat', '/api/whatsapp/webhook', '/api/telegram/webhook')) {
            Assert-Maintenance $origin $route ([Net.Http.HttpMethod]::Post)
        }
    }
    [ordered]@{ result = 'PASS'; window = $WindowId; verifiedAtUtc = [DateTime]::UtcNow.ToString('o') } | ConvertTo-Json
} finally { $client.Dispose() }
