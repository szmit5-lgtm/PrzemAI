#requires -Version 7.4
[CmdletBinding()]
param([Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9._-]{8,80}$')][string]$WindowId, [switch]$FenceOnly)
$ErrorActionPreference = 'Stop'
$file = Join-Path $PSScriptRoot 'p1MaintenanceRuntime.js'
$payload = [Convert]::ToBase64String([IO.File]::ReadAllBytes($file))
$mode = if ($FenceOnly) { 'fence-only' } else { 'guarded-api' }
# A shell-safe command for the Railway Linux runtime. argv uses only a
# validated window identifier and base64, avoiding PowerShell/bash quoting.
"node -e 'const M=require(`"node:module`");const m=new M(`"p1-maintenance`");m.paths=module.paths;m._compile(Buffer.from(process.argv[1],`"base64`").toString(`"utf8`"),`"p1-maintenance.js`");m.exports.start(process.argv[2],process.argv[3])' $payload $WindowId $mode"
