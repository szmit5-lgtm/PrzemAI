#requires -Version 7.4
[CmdletBinding()]
param(
    [string]$RailwayCli = 'railway',
    [string]$SshIdentityFile = (Join-Path $HOME '.ssh/id_ed25519')
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$railway = (Get-Command $RailwayCli -CommandType Application | Select-Object -First 1).Source
$identity = (Resolve-Path -LiteralPath $SshIdentityFile).ProviderPath
$repo = Split-Path -Parent $PSScriptRoot
$files = @{}
foreach ($relative in @('scripts/provisionStagingWorkerFixture.js', 'scripts/runStagingWorkerCycle.js',
        'scripts/check-staging-isolation.js', 'lib/workerOwnerScope.js', 'lib/workerDueAgents.js')) {
    $files[$relative] = [IO.File]::ReadAllText((Join-Path $repo $relative))
}
$bundle = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($files | ConvertTo-Json -Compress)))
$bootstrap = @'
const Module = require("node:module");
const path = require("node:path");
const root = process.cwd();
const files = JSON.parse(Buffer.from(process.argv[1], "base64").toString("utf8"));
const cache = new Map();
function load(key) {
  if (cache.has(key)) return cache.get(key).exports;
  const file = path.join(root, key);
  const loaded = new Module(file);
  loaded.filename = file;
  loaded.paths = require.resolve.paths("@prisma/client");
  loaded.require = name => {
    if (!name.startsWith(".")) return require(name);
    let next = path.posix.normalize(path.posix.join(path.posix.dirname(key), name));
    if (!next.endsWith(".js")) next += ".js";
    if (!Object.hasOwn(files, next)) throw Error("MODULE_NOT_IN_BUNDLE");
    return load(next);
  };
  cache.set(key, loaded);
  loaded._compile(files[key], file);
  return loaded.exports;
}
load("scripts/provisionStagingWorkerFixture.js").main();
'@
$loader = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($bootstrap))
# Keep the SSH argv shell-neutral on Windows and avoid writing tools or data remotely.
$arguments = @('ssh', '--project', '8b898b94-7bca-4a34-af28-8f114d776825',
    '--environment', '64404202-9c65-4076-a917-111e6448281a',
    '--service', '3fdad42e-10fc-4408-a901-df94bb416285', '--identity-file', $identity,
    '--', 'node', '-e', 'eval(Buffer.from(process.argv.splice(1,1)[0],"base64").toString("utf8"))',
    $loader, $bundle)
& $railway @arguments
if ($LASTEXITCODE -ne 0) { throw 'STAGING_WORKER_FIXTURE_FAILED' }
