"use strict";

const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { isAbsolute, join } = require("node:path");
const { tmpdir } = require("node:os");
const { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { setTimeout: wait } = require("node:timers/promises");

const project = "8b898b94-7bca-4a34-af28-8f114d776825";
const dbProject = "223a6d3c-c283-4d34-a17b-cbb3306ac4c2";
const candidate = "09acc2d1674b1fb38b44c5a3d20d2ee0bd3fd1c7";
const stage = "64404202-9c65-4076-a917-111e6448281a";
const stagingApiService = "1f155ed3-d2b7-4d65-b476-c040d02d8fa6";
const api = "PrzemAI";
const worker = "PrzemAI-worker-production";
const knownStagingWorker = "3fdad42e-10fc-4408-a901-df94bb416285";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function gate(ok, code) { if (!ok) throw new Error(code); }
function config() {
  const settings = JSON.parse(readFileSync(process.env.P1_OPERATOR_MANIFEST, "utf8"));
  settings.stageWorkerService ||= knownStagingWorker;
  return settings;
}

function run(exe, args, code, timeout = 60000) {
  try {
    return execFileSync(exe, args, { timeout, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch { throw new Error(code); }
}
function railway(args, timeout) { return run(process.env.P1_RAILWAY_EXE, args, "RAILWAY_COMMAND_FAILED", timeout); }
function scope(service, environment = "production") {
  return ["--project", project, "--environment", environment, "--service", service];
}
function latest(service, environment) {
  const [row] = JSON.parse(railway(["deployment", "list", "--json", "--limit", "1", ...scope(service, environment)]));
  gate(uuid.test(row?.id), "RAILWAY_DEPLOYMENT_UNVERIFIED");
  return row;
}
function vercel(args, timeout = 120000) {
  return run(process.env.P1_NODE_EXE, [process.env.P1_VERCEL_JS, ...args], "VERCEL_COMMAND_FAILED", timeout);
}
function inspectWeb(host, commit, id, expectedProject, staged = false) {
  gate(typeof host === "string" && /^[a-z0-9-]+\.vercel\.app$/.test(host), "VERCEL_HOST_UNVERIFIED");
  gate(/^dpl_[a-zA-Z0-9]+$/.test(id) && /^prj_[a-zA-Z0-9]+$/.test(expectedProject), "VERCEL_ID_UNVERIFIED");
  const metadata = JSON.parse(vercel(["api", "/v13/deployments/" + id, "--method", "GET"]));
  gate(metadata.id === id && metadata.url === host && metadata.projectId === expectedProject && metadata.readyState === "READY" &&
    (metadata.meta?.githubCommitSha === commit || (staged && metadata.meta?.p1SourceSha === commit)),
    "VERCEL_DEPLOYMENT_UNVERIFIED");
  return metadata;
}

function verifyAlias(origin, id) {
  gate(/^https:\/\/[a-zA-Z0-9.-]+\/?$/.test(origin), "VERCEL_ALIAS_UNVERIFIED");
  const alias = JSON.parse(vercel(["inspect", origin, "--json"]));
  gate(alias.id === id && alias.readyState === "READY", "VERCEL_ALIAS_UNVERIFIED");
}

function localMigratorFailure(error) {
  if (error?.code === "ETIMEDOUT") return "LOCAL_PRIVATE_MIGRATOR_TIMEOUT";
  const providerOutput = typeof error?.stderr === "string" ? error.stderr.trim() : "";
  const allowed = /^(?:MIGRATOR_[A-Z_]{1,60}|TRUSTED_PRODUCTION_TUNNEL_REQUIRED|PRODUCTION_CLUSTER_OR_TRANSPORT_MISMATCH|MIGRATION_LEDGER_[A-Z_]{1,50}|UNEXPECTED_PENDING_MIGRATIONS|PRODUCTION_BASELINE_MISSING|MIGRATIONS_PENDING)$/;
  return allowed.test(providerOutput) ? providerOutput : "LOCAL_PRIVATE_MIGRATOR_FAILED";
}

function remote(mode) {
  const c = config();
  const localCheckout = process.env.P1_LOCAL_MIGRATOR_CHECKOUT;
  if (localCheckout) {
    const args = [join(__dirname, "rolloutP1.js"), mode, localCheckout,
      ...(mode === "migrate-quiesced" ? [candidate] : [])];
    try {
      return JSON.parse(execFileSync(process.env.P1_NODE_EXE, args, {
        timeout: 900000, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]
      }));
    } catch (error) {
      throw new Error(localMigratorFailure(error));
    }
  }
  const safePath = /^\/[a-zA-Z0-9_./-]+$/;
  gate(safePath.test(c.migratorScript) && safePath.test(c.migratorCheckout), "MIGRATOR_PATH_UNVERIFIED");
  const sha = createHash("sha256").update(readFileSync(join(__dirname, "rolloutP1.js"))).digest("hex");
  const remoteCommand = 'set -eu; command -v node >/dev/null && command -v git >/dev/null || { echo MIGRATOR_NODE_OR_GIT_MISSING; exit 0; }; [ -r "$1" ] || { echo MIGRATOR_SCRIPT_MISSING; exit 0; }; actual=$(sha256sum "$1"); [ "${actual%% *}" = "$2" ] || { echo MIGRATOR_SCRIPT_CHECKSUM_MISMATCH; exit 0; }; [ -x "$4/node_modules/.bin/prisma" ] || { echo MIGRATOR_PRISMA_RUNTIME_MISSING; exit 0; }; script="$1"; shift 2; exec node "$script" "$@"';
  const output = railway(["ssh", "--project", dbProject, "--environment", "production", "--service", "Postgres",
    "--identity-file", process.env.P1_SSH_IDENTITY, "--", "sh", "-c", remoteCommand, "p1-migrator", c.migratorScript, sha, mode, c.migratorCheckout,
    ...(mode === "migrate-quiesced" ? [candidate] : [])], 900000);
  if (/^MIGRATOR_[A-Z_]+$/.test(output)) throw new Error(output);
  const proof = JSON.parse(output);
  gate(proof.result === (mode === "migrate-quiesced" ? "PRIVATE_MIGRATION_APPLIED" : "PRIVATE_MIGRATOR_VERIFIED") &&
    Array.isArray(proof.pending) && !!proof.queues, "MIGRATOR_RESULT_UNVERIFIED");
  return proof;
}

function verifyStagingWorker(service, deployment) {
  const script = `
const e = process.env;
async function probe() {
  const url = new URL(e.DATABASE_URL);
  if (e.RAILWAY_PROJECT_ID !== process.argv[1] || e.RAILWAY_ENVIRONMENT_ID !== process.argv[2] ||
      e.RAILWAY_SERVICE_ID !== process.argv[3] || e.RAILWAY_DEPLOYMENT_ID !== process.argv[4] ||
      url.hostname !== "postgres-vycl.railway.internal" || url.pathname !== "/railway" ||
      ["OPENAI_API_KEY","ANTHROPIC_API_KEY","TELEGRAM_TOKEN","WHATSAPP_ACCESS_TOKEN","DEKONICA_MAIL_PASSWORD"]
        .some(key => e[key]) ||
      ["TELEGRAM_NOTIFICATIONS_ENABLED","TELEGRAM_WEBHOOK_AUTO_REGISTER","WHATSAPP_SEND_ENABLED",
       "WHATSAPP_OUTBOUND_ENABLED","WHATSAPP_AUTO_REPLY_ENABLED","KSEF_SYNC_ENABLED","KSEF_DEHERUS_SYNC_ENABLED"]
        .some(key => e[key] && e[key] !== "false")) throw Error();
  const db = new (require("@prisma/client").PrismaClient)({ log: [] });
  try {
    await db.$transaction(async tx => {
      await tx.$executeRaw\`SET TRANSACTION READ ONLY\`;
      const [row] = await tx.$queryRaw\`SELECT system_identifier::text AS cluster FROM pg_control_system()\`;
      if (row?.cluster !== "7708100274115854395") throw Error();
    });
  } finally { await db.$disconnect(); }
}
probe().then(() => console.log("STAGING_WORKER_CLUSTER_VERIFIED")).catch(() => { process.exitCode = 1; });
`;
  const encoded = Buffer.from(script).toString("base64");
  const proof = railway(["ssh", ...scope(service, stage), "--identity-file", process.env.P1_SSH_IDENTITY,
    "--", "node", "-e", 'eval(Buffer.from(process.argv.splice(1,1)[0],"base64").toString("utf8"))',
    encoded, project, stage, service, deployment]);
  gate(proof === "STAGING_WORKER_CLUSTER_VERIFIED", "STAGING_WORKER_CLUSTER_UNVERIFIED");
}

function verifyStagingWorkerTarget(c) {
  gate(uuid.test(c.stageWorkerService) && c.stageWorkerService !== stagingApiService, "STAGING_WORKER_ID_REQUIRED");
  const deployed = latest(c.stageWorkerService, stage);
  gate(deployed.status === "SUCCESS" && deployed.meta?.commitHash === candidate, "STAGING_WORKER_CANDIDATE_UNVERIFIED");
  verifyStagingWorker(c.stageWorkerService, deployed.id);
  return deployed;
}

function verifyProxyRoutes(routes, stagingOrigin) {
  gate(Array.isArray(routes), "STAGING_WEB_ROUTES_UNAVAILABLE");
  const proxies = routes.filter(route => typeof route.dest === "string" && /^https?:\/\//i.test(route.dest));
  gate(proxies.length > 0, "STAGING_WEB_REWRITE_UNAVAILABLE");
  gate(proxies.every(route => {
    const target = new URL(route.dest);
    return target.origin === stagingOrigin && !target.username && !target.password && target.pathname.startsWith("/api/");
  }), "STAGING_WEB_PROXY_NOT_ISOLATED");
}

function stagingApi(c) {
  const staging = latest(stagingApiService, stage);
  gate(staging.status === "SUCCESS" && staging.meta?.commitHash === candidate, "STAGING_API_CANDIDATE_UNVERIFIED");
  const response = JSON.parse(railway(["domain", "list", "--json", ...scope(stagingApiService, stage)]));
  const domains = response.domains;
  const hostname = c.stageApiHost;
  gate(typeof hostname === "string" && /^[a-z0-9-]+\.up\.railway\.app$/.test(hostname) &&
    Array.isArray(domains) && domains.some(row => row?.domain === hostname), "STAGING_API_DOMAIN_UNVERIFIED");
  return { staging, origin: "https://" + hostname };
}

function verifyStagingWeb(c) {
  gate(/^dpl_[a-zA-Z0-9]+$/.test(c.stageWebId || "") && !!c.stageWebHost, "STAGING_WEB_DEPLOYMENT_REQUIRED");
  gate(c.stageWebId !== c.productionWebId && c.stageWebHost !== c.productionWebHost, "STAGING_WEB_EQUALS_PRODUCTION");
  const { staging, origin } = stagingApi(c);
  const staged = inspectWeb(c.stageWebHost, candidate, c.stageWebId, c.stageWebProjectId, c.stageWebProjectId !== c.productionWebProjectId);
  verifyProxyRoutes(staged.routes, origin);
  return staging;
}

function verifyRailwayRollback(c) {
  gate(uuid.test(c.rollbackStageService) && uuid.test(c.rollbackStageDeployment) &&
    c.rollbackStageService !== stagingApiService && c.rollbackStageService !== c.stageWorkerService,
  "RAILWAY_ROLLBACK_STAGING_TARGET_REQUIRED");
  const source = c.evidence?.rollbackImage?.source;
  gate(typeof source === "string" && /^[^\s@]+@sha256:[a-f0-9]{64}$/.test(source), "RAILWAY_ROLLBACK_DIGEST_REQUIRED");
  const deployments = JSON.parse(railway(["deployment", "list", "--json", "--limit", "30",
    ...scope(c.rollbackStageService, stage)]));
  const deployed = deployments.find(row => row.id === c.rollbackStageDeployment);
  gate(deployed?.status === "SUCCESS" &&
    [deployed.meta?.image, deployed.meta?.imageUrl, deployed.meta?.source?.image].includes(source), "RAILWAY_ROLLBACK_DIGEST_NOT_OBSERVED");
}

async function evidence() {
  const c = config();
  railway(["whoami"]);
  const stagedWorker = verifyStagingWorkerTarget(c);
  const stageApi = verifyStagingWeb(c);
  verifyRailwayRollback(c);
  inspectWeb(c.productionWebHost, candidate, c.productionWebId, c.productionWebProjectId);
  inspectWeb(c.rollbackWebHost, c.rollbackWebSha, c.rollbackWebId, c.productionWebProjectId);
  gate(c.stageWebId !== c.productionWebId && c.productionWebId !== c.rollbackWebId &&
    latest(api).id === c.baselineApi && latest(worker).id === c.baselineWorker, "PRODUCTION_BASELINE_CHANGED");
  verifyAlias(c.smokeWeb, c.rollbackWebId);
  return { ...c.evidence, stage: { ...c.evidence.stage, apiDeployment: stageApi.id,
    apiSha: stageApi.meta?.commitHash, workerSha: stagedWorker.meta?.commitHash, webSha: candidate } };
}

async function redeploy(service, environment = "production", attestedPrevious) {
  const previous = latest(service, environment);
  gate(!attestedPrevious || previous.id === attestedPrevious, "RAILWAY_DEPLOYMENT_CHANGED");
  railway(["redeploy", "--commit", candidate, "--yes", "--json", ...scope(service, environment)], 120000);
  for (let attempt = 0; attempt < 60; attempt++) {
    await wait(5000);
    const row = latest(service, environment);
    if (row.id === previous.id) continue;
    gate(row.meta?.commitHash === candidate, "RAILWAY_UNEXPECTED_COMMIT");
    if (row.status === "SUCCESS") return candidate;
    gate(!["FAILED", "CRASHED", "CANCELED", "CANCELLED", "REMOVED", "SKIPPED"].includes(row.status), "RAILWAY_DEPLOYMENT_FAILED");
  }
  throw new Error("RAILWAY_DEPLOYMENT_TIMEOUT");
}

function operator(step, instruction) {
  // Read only from the terminal. The approval words are release acknowledgements, never secrets.
  process.stderr.write(instruction + "\nWpisz " + step + " po weryfikacji: ");
  const fd = require("node:fs").openSync(process.platform === "win32" ? "CONIN$" : "/dev/tty", "r");
  try {
    const bytes = Buffer.alloc(512);
    const size = require("node:fs").readSync(fd, bytes, 0, bytes.length, null);
    gate(bytes.subarray(0, size).toString().trim() === step, "OPERATOR_GATE_NOT_CONFIRMED");
    return true;
  } finally { require("node:fs").closeSync(fd); }
}

async function checkRemaining() {
  const c = config();
  const checks = {
    privateMigrator: () => remote("probe-migrator"),
    railwayRollback: () => verifyRailwayRollback(c),
    stagingWorker: () => verifyStagingWorkerTarget(c),
    stagingWww: () => verifyStagingWeb(c)
  };
  const report = {};
  for (const [name, check] of Object.entries(checks)) {
    try { await check(); report[name] = "PASS"; }
    catch (error) {
      report[name] = /^[A-Z][A-Z0-9_]{2,80}$/.test(error?.message) ? error.message : "CHECK_FAILED";
    }
  }
  console.log(JSON.stringify(report, null, 2));
  if (Object.values(report).some(status => status !== "PASS")) process.exitCode = 1;
}

async function stageWorkerOnly() {
  const c = config();
  const id = c.stageWorkerService;
  gate(uuid.test(id) && id !== stagingApiService && id !== c.rollbackStageService, "STAGING_WORKER_ID_REQUIRED");
  const existing = latest(id, stage);
  gate(existing.status === "SUCCESS", "STAGING_WORKER_BASELINE_UNVERIFIED");
  verifyStagingWorker(id, existing.id);
  if (existing.meta?.commitHash !== candidate) {
    operator("STAGING-WORKER", "Potwierdź wyłącznie izolowany worker, wyłączone harmonogramy i integracje, sprawdzoną komendę startową oraz dostępny limit obecnego planu.");
    await redeploy(id, stage, existing.id);
  }
  const deployed = verifyStagingWorkerTarget(c);
  console.log(JSON.stringify({ stagingWorkerService: id, stagingWorkerDeployment: deployed.id, candidate }));
}

function stageWebOnly(checkout) {
  const c = config();
  const { origin } = stagingApi(c);
  gate(checkout && isAbsolute(checkout), "ABSOLUTE_STAGING_WEB_CHECKOUT_REQUIRED");
  const git = args => run("git", ["-C", checkout, ...args], "STAGING_WEB_GIT_FAILED");
  gate(git(["rev-parse", "HEAD"]) === candidate && !git(["status", "--porcelain"]), "EXACT_CLEAN_CANDIDATE_REQUIRED");
  const link = JSON.parse(readFileSync(join(checkout, ".vercel", "project.json"), "utf8"));
  gate(/^prj_[a-zA-Z0-9]+$/.test(c.stageWebProjectId) && /^prj_[a-zA-Z0-9]+$/.test(c.productionWebProjectId) &&
    link.projectId === c.stageWebProjectId && link.projectId !== c.productionWebProjectId &&
    /^(?:team|user)_[a-zA-Z0-9]+$/.test(link.orgId), "SEPARATE_VERCEL_STAGING_PROJECT_REQUIRED");
  inspectWeb(c.productionWebHost, candidate, c.productionWebId, c.productionWebProjectId);
  if (c.stageWebHost && c.stageWebId) {
    verifyStagingWeb(c);
    console.log(JSON.stringify({ stageWebHost: c.stageWebHost, stageWebId: c.stageWebId, stageWebProjectId: link.projectId }));
    return;
  }
  operator("STAGING-WWW", "Potwierdź istniejący projekt staging Vercel bez integracji produkcyjnych i dostępny limit kompilacji w obecnym planie.");
  const workspace = mkdtempSync(join(tmpdir(), "przemai-p1-stage-"));
  try {
    const bundle = join(workspace, "candidate.tar");
    const source = join(workspace, "source");
    mkdirSync(source);
    git(["archive", "--format=tar", "-o", bundle, candidate]);
    run("tar", ["-xf", bundle, "-C", source], "STAGING_WEB_ARCHIVE_FAILED");
    mkdirSync(join(source, ".vercel"));
    writeFileSync(join(source, ".vercel", "project.json"), JSON.stringify({ projectId: link.projectId, orgId: link.orgId }));
    const deploymentUrl = vercel(["deploy", "--cwd", source, "--yes", "--skip-domain", "--build-env",
      "API_PROXY_TARGET=" + origin, "--meta", "p1SourceSha=" + candidate], 900000);
    gate(/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(deploymentUrl), "STAGING_WEB_URL_UNVERIFIED");
    const summary = JSON.parse(vercel(["inspect", deploymentUrl, "--json"]));
    gate(/^dpl_[a-zA-Z0-9]+$/.test(summary.id) && summary.readyState === "READY", "STAGING_WEB_DEPLOYMENT_UNVERIFIED");
    const released = JSON.parse(vercel(["api", "/v13/deployments/" + summary.id, "--method", "GET"]));
    const host = new URL(deploymentUrl).hostname;
    gate(released.id === summary.id && released.projectId === link.projectId && released.url === host &&
      released.readyState === "READY" && released.meta?.p1SourceSha === candidate, "STAGING_WEB_DEPLOYMENT_UNVERIFIED");
    verifyProxyRoutes(released.routes, origin);
    console.log(JSON.stringify({ stageWebHost: host, stageWebId: summary.id, stageWebProjectId: link.projectId }));
  } finally { rmSync(workspace, { recursive: true, force: true }); }
}

async function cli() {
  switch (process.argv[2]) {
    case "stage-worker": return stageWorkerOnly();
    case "stage-web": return stageWebOnly(process.argv[3]);
    default: return checkRemaining();
  }
}

if (require.main === module) cli().catch(error => {
  console.error(/^[A-Z][A-Z0-9_]{2,80}$/.test(error?.message) ? error.message : "P1_OPERATOR_COMMAND_FAILED");
  process.exitCode = 1;
});

module.exports = {
  localMigratorFailure,
  verifyProxyRoutes,
  evidence,
  snapshot: phase => remote(phase === "after" ? "probe-after" : "probe-migrator"),
  migrate: () => remote("migrate-quiesced"),
  acquireLock: () => operator("LOCK", "Potwierdź wyłączną blokadę wdrożeń w zatwierdzonym oknie."),
  quiesce: () => operator("QUIESCED", "Wstrzymaj ruch, API, wszystkie repliki workera, harmonogramy, AI i wysyłkę. Potwierdź w panelu rzeczywisty stan."),
  deployApi: async () => {
    const sha = await redeploy(api);
    operator("API", "Sprawdź health, powiązanie Dekoniki, budżet oraz wyłączone AI i wysyłkę.");
    return sha;
  },
  promoteWeb: () => {
    const c = config();
    inspectWeb(c.productionWebHost, candidate, c.productionWebId, c.productionWebProjectId);
    vercel(["promote", "https://" + c.productionWebHost, "--yes"]);
    verifyAlias(c.smokeWeb, c.productionWebId);
    return candidate;
  },
  startOneWorker: async () => {
    operator("WORKER-ZERO", "Potwierdź zero replik i że redeploy na tej usłudze zachowa zero replik oraz właściwy guard.");
    const sha = await redeploy(worker);
    operator("WORKER-ONE", "Uruchom jedną replikę w zatwierdzonym regionie i potwierdź guard oraz pierwszy cykl bez duplikacji.");
    return sha;
  },
  functionalSmoke: () => operator("SMOKE", "Sprawdź odczyty finansowe, inwestycje, istniejące rozmowy i izolację spółek bez AI i wysyłki."),
  resume: () => operator("RESUME", "Po smoke wznów uzgodniony ruch. Potwierdź, że automatyczne odpowiedzi WhatsApp są wyłączone."),
  contain: () => operator("CONTAINED", "Zatrzymaj ruch i workera. Sprawdź stan wszystkich replik."),
  rollbackApps: ({ rollback }) => {
    operator("ROLLBACK", "Przywróć zweryfikowany obraz po digescie i zgodny WWW według runbooka. Potwierdź w Railway rzeczywisty digest uruchomionego obrazu API i workera. Pozostaw ruch wstrzymany.");
    const c = config();
    inspectWeb(c.rollbackWebHost, c.rollbackWebSha, c.rollbackWebId, c.productionWebProjectId);
    vercel(["promote", "https://" + c.rollbackWebHost, "--yes"]);
    verifyAlias(c.smokeWeb, c.rollbackWebId);
    return rollback;
  }
};
