#!/usr/bin/env bash
set -euo pipefail

# Railway and production identifiers are simulated. PostgreSQL and Prisma are real.
sandbox=$(mktemp -d)
export PRZEMAI_FIXTURE_MAJOR="${PRZEMAI_FIXTURE_MAJOR:-16}"
export PRZEMAI_FIXTURE_CROSS_PROJECT="${PRZEMAI_FIXTURE_CROSS_PROJECT:-}"
fixture_image="postgres:$PRZEMAI_FIXTURE_MAJOR-bookworm"
export PRZEMAI_FIXTURE_CONTAINER="przemai-p1-source-$(basename "$sandbox" | tr -cd '[:alnum:]')"
cleanup() {
  docker rm -f -v "$PRZEMAI_FIXTURE_CONTAINER" >/dev/null 2>&1 || true
  rm -rf "$sandbox"
}
trap cleanup EXIT
mkdir "$sandbox/bin"
cat > "$sandbox/bin/railway" <<'MOCK'
#!/usr/bin/env bash
set -eu
case "$1" in
  whoami) echo operator ;;
  status) echo '{"id":"8b898b94-7bca-4a34-af28-8f114d776825"}' ;;
  variables)
    if [[ -n ${RAILWAY_TOKEN:-} ]]; then
      [[ -z ${P1_RAILWAY_PRODUCTION_TOKEN:-} && -z ${P1_PRODUCTION_READONLY_URL:-} ]]
      if [[ "$8" == 11111111-1111-4111-8111-111111111111 ]]; then
        [[ "$6" == ProdPg && "$RAILWAY_TOKEN" == test-db-token ]]
      else
        [[ "$RAILWAY_TOKEN" == "test-$4-token" ]]
      fi
    fi
    if [[ -n $PRZEMAI_FIXTURE_CROSS_PROJECT && "$6" =~ ^(PrzemAI|ProdWorker)$ ]]; then
      data='{"DATABASE_URL":"postgresql://postgres:x@synthetic-prod.invalid:5432/railway","WHATSAPP_APP_SECRET":"fixtureNeverPrint","WHATSAPP_VERIFY_TOKEN":"fixtureNeverPrint","WHATSAPP_ORGANIZATION_ID":"dekonica-test","WHATSAPP_PHONE_NUMBER_ID":"123456"}'
      if [[ -n ${PRZEMAI_FIXTURE_WRONG_ENDPOINT:-} ]]; then data="${data/synthetic-prod.invalid/wrong.invalid}"; fi
      echo "$data"
      exit
    fi
    case "$6" in
      PrzemAI) echo '{"DATABASE_URL":"postgresql://postgres:x@prod.railway.internal:5432/railway","WHATSAPP_APP_SECRET":"fixtureNeverPrint","WHATSAPP_VERIFY_TOKEN":"fixtureNeverPrint","WHATSAPP_ORGANIZATION_ID":"dekonica-test","WHATSAPP_PHONE_NUMBER_ID":"123456"}' ;;
      ProdWorker) echo '{"DATABASE_URL":"postgresql://postgres:x@prod.railway.internal:5432/railway"}' ;;
      ProdPg) echo '{"DATABASE_URL":"postgresql://postgres:x@prod.railway.internal:5432/railway","DATABASE_PUBLIC_URL":"postgresql://postgres:fixtureNeverPrint@synthetic-prod.invalid:5432/railway"}' ;;
      StagePg) if [[ -n ${PRZEMAI_FIXTURE_PRIVATE_STAGING:-} ]]; then
        echo '{"DATABASE_URL":"postgresql://postgres:fixtureNeverPrint@stage.railway.internal:5432/staging"}'
        exit
      fi
      echo '{"DATABASE_URL":"postgresql://postgres:x@stage.railway.internal:5432/staging","DATABASE_PUBLIC_URL":"postgresql://postgres:fixtureNeverPrint@synthetic-stage.invalid:5432/staging"}' ;;
      StageApi|StageWorker) echo '{"DATABASE_URL":"postgresql://postgres:x@stage.railway.internal:5432/staging"}' ;;
      *) exit 3 ;;
    esac ;;
  ssh)
    if [[ "$7" == ProdPg ]]; then
      [[ "$5" == production ]]
      if [[ "${14}" == p1-production-dump ]]; then
        [[ "${17}" == 7673220878021664822 && "${18}" == "$PRZEMAI_FIXTURE_MAJOR" ]]
        fixture_id=$(docker exec "$PRZEMAI_FIXTURE_CONTAINER" psql -X -qAt -U postgres -d railway -c 'SELECT system_identifier::text FROM pg_control_system()')
        exec docker exec "$PRZEMAI_FIXTURE_CONTAINER" sh -c "${13}" p1-production-dump "${15}" "${16}" "$fixture_id" "${18}"
      fi
      [[ "${14}" == p1-production-probe ]]
      if [[ -n ${PRZEMAI_FIXTURE_PROD_SSH_STATUS:-} ]]; then
        echo fixtureNeverPrint >&2
        exit "$PRZEMAI_FIXTURE_PROD_SSH_STATUS"
      fi
      [[ "${13}" == *"/var/run/postgresql"* && "${16}" == railway ]]
      if [[ "${17}" == *'_prisma_migrations'* ]]; then
        echo '{"cluster":"7673220878021664822","rows":[{"name":"20261113225000_whatsapp_messages","checksum":"fixtureNeverPrint","finished":true}]}'
      elif [[ "${17}" == *ssl_ca_file* ]]; then
        echo "7673220878021664822|$PRZEMAI_FIXTURE_MAJOR|$PRZEMAI_FIXTURE_APPROVED_CA"
      elif [[ "${17}" == 'SELECT system_identifier::text FROM pg_control_system() WHERE '* ]]; then
        echo 7673220878021664822
      elif [[ "${17}" == 'SELECT count(*) FROM "Organization"'* ]]; then
        exec docker exec "$PRZEMAI_FIXTURE_CONTAINER" psql -X -qAt -U postgres -d railway -c "${17}"
      elif [[ "${17}" == "SELECT current_setting('server_version_num')::int / 10000" ]]; then
        echo "$PRZEMAI_FIXTURE_MAJOR"
      else
        echo "7673220878021664822|$PRZEMAI_FIXTURE_MAJOR"
      fi
      exit
    fi
    [[ "$3" == 8b898b94-7bca-4a34-af28-8f114d776825 && "$5" == staging && "$7" == StagePg ]]
    [[ "$8" == --identity-file && -f "$9" && "${10}" == -- ]]
    [[ -z ${RAILWAY_TOKEN:-} && -z ${P1_PRODUCTION_READONLY_URL:-} ]]
    if [[ -n ${RAILWAY_API_TOKEN:-} ]]; then [[ "$RAILWAY_API_TOKEN" == test-staging-ssh ]]; fi
    [[ "${11}" == sh && "${12}" == -c && "${15}" == 5432 && "${16}" == staging ]]
    [[ "${13}" == *"/var/run/postgresql"* && "${17}" == *"inet_server_addr() IS NULL"* && "${13}" == *"default_transaction_read_only=on"* ]]
    if [[ -n ${PRZEMAI_FIXTURE_SSH_FAIL:-} ]]; then
      echo fixtureNeverPrint >&2
      exit "$PRZEMAI_FIXTURE_SSH_FAIL"
    fi
    echo "${PRZEMAI_FIXTURE_STAGE_ID:-7708100274115854395}"
    ;;
  *) exit 2 ;;
esac
MOCK
cat > "$sandbox/bin/psql" <<'MOCK'
#!/usr/bin/env bash
set -eu
if [[ "$1" == --version ]]; then echo "psql (PostgreSQL) $PRZEMAI_FIXTURE_MAJOR.0"; exit; fi
[[ "$PGOPTIONS" == *default_transaction_read_only=on* && "$PGSSLMODE" == verify-full ]]
[[ -z ${RAILWAY_TOKEN:-} && -z ${P1_PRODUCTION_READONLY_URL:-} ]]
[[ "$PGGSSENCMODE" == disable && "$PGSSLSNI" == 1 && "$LC_ALL" == C ]]
if [[ "${*: -1}" == *pg_stat_ssl* ]]; then
  [[ "$PGHOST" == synthetic-prod.invalid && "$PGPORT" == 5432 && "$PGDATABASE" == railway && "$PGUSER" == postgres ]]
  [[ "$PGPASSWORD" == fixtureNeverPrint ]]
  if [[ -n ${PRZEMAI_FIXTURE_PSQL_ERROR:-} ]]; then
    printf 'psql: error: %s\nfixtureNeverPrint\n' "$PRZEMAI_FIXTURE_PSQL_ERROR" >&2
    exit 2
  fi
  echo "7673220878021664822|${PRZEMAI_FIXTURE_MAJOR}"
  exit
fi
case "$PGHOST:${*: -1}" in
  *pg_roles*) [[ "$PGUSER" == readonly ]]; echo "${PRZEMAI_FIXTURE_ROLE_COUNT:-0}" ;;
  synthetic-prod.invalid:*system_identifier*) echo "${PRZEMAI_FIXTURE_PROD_ID:-7673220878021664822}" ;;
  synthetic-stage.invalid:*system_identifier*) echo 7708100274115854395 ;;
  synthetic-prod.invalid:*) exec docker exec "$PRZEMAI_FIXTURE_CONTAINER" psql -U postgres -d railway "$@" ;;
  *) exit 4 ;;
esac
MOCK
cat > "$sandbox/bin/pg_dump" <<'MOCK'
#!/usr/bin/env bash
set -eu
if [[ "$1" == --version ]]; then echo "pg_dump (PostgreSQL) $PRZEMAI_FIXTURE_MAJOR.0"; exit; fi
[[ "$PGHOST" == synthetic-prod.invalid && "$PGSSLMODE" == verify-full ]]
[[ "$PGOPTIONS" == *default_transaction_read_only=on* ]]
exec docker exec "$PRZEMAI_FIXTURE_CONTAINER" pg_dump -U postgres -d railway "$@"
MOCK
chmod +x "$sandbox/bin/"*
export PATH="$sandbox/bin:$PATH"

arguments=(-NoProfile -File scripts/Invoke-RailwayP1.ps1 -ProductionDatabaseService ProdPg
  -ProductionWorkerService ProdWorker -StagingDatabaseService StagePg -StagingApiService StageApi
  -ExpectedWhatsAppPhoneNumberId 123456 -TimeoutSeconds 240)
if [[ "$PRZEMAI_FIXTURE_MAJOR" == 18 ]]; then
  fixture_image=postgres:18-bookworm@sha256:e742a2668255221388004f3a42b6150a2103f5054ab3a4a93ae9e4f01e551c35
  arguments+=(-PostgresMajor 18 -PostgresImage "$fixture_image")
fi
if [[ -n "$PRZEMAI_FIXTURE_CROSS_PROJECT" ]]; then
  arguments+=(-ProductionDatabaseProjectId 11111111-1111-4111-8111-111111111111)
  export P1_RAILWAY_PRODUCTION_DB_TOKEN=test-db-token
  if PRZEMAI_FIXTURE_WRONG_ENDPOINT=1 pwsh "${arguments[@]}" > "$sandbox/wrong-endpoint" 2>&1; then
    echo 'Unexpected successful binding against another database endpoint' >&2
    exit 1
  fi
  grep -q APPLICATION_DATABASE_BINDING_MISMATCH "$sandbox/wrong-endpoint"
fi

if PRZEMAI_FIXTURE_PROD_ID=7708100274115854395 pwsh "${arguments[@]}" > "$sandbox/denied" 2>&1; then
  echo 'Unexpected success against incorrect source cluster' >&2
  exit 1
fi
if ! grep -q SOURCE_CLUSTER_MISMATCH "$sandbox/denied"; then
  grep -o 'P1_PREFLIGHT_BLOCKED .*' "$sandbox/denied" | tail -1 >&2 || true
  echo 'Preflight stopped before the expected source identity check' >&2
  exit 1
fi
! grep -q fixtureNeverPrint "$sandbox/denied"
echo 'Wrong production cluster rejected before copy and secrets redacted'
export P1_RAILWAY_PRODUCTION_TOKEN=test-production-token
export P1_RAILWAY_STAGING_TOKEN=test-staging-token
export P1_PRODUCTION_READONLY_URL=postgresql://readonly:fixtureNeverPrint@synthetic-prod.invalid:5432/railway
export P1_STAGING_READONLY_URL=postgresql://readonly:fixtureNeverPrint@synthetic-stage.invalid:5432/staging
if PRZEMAI_FIXTURE_ROLE_COUNT=1 pwsh "${arguments[@]}" -Cloud > "$sandbox/cloud-denied" 2>&1; then
  echo 'Unexpected success with a writable source role' >&2
  exit 1
fi
grep -q CLOUD_DATABASE_ROLE_TOO_PRIVILEGED "$sandbox/cloud-denied"
! grep -q fixtureNeverPrint "$sandbox/cloud-denied"
echo 'Cloud credentials scoped to their child processes and privileged PostgreSQL role rejected'
if [[ "${PRZEMAI_FIXTURE_MAJOR}" == 18 ]]; then
  export PRZEMAI_FIXTURE_PRIVATE_STAGING=1 P1_RAILWAY_STAGING_SSH_API_TOKEN=test-staging-ssh
  unset P1_STAGING_READONLY_URL
  touch "$sandbox/registered-ssh-key"
  arguments+=(-StagingSshIdentityFile "$sandbox/registered-ssh-key")
  if PRZEMAI_FIXTURE_STAGE_ID=7673220878021664822 pwsh "${arguments[@]}" -Cloud > "$sandbox/private-denied" 2>&1; then
    echo 'Unexpected success with staging reporting the production identifier' >&2
    exit 1
  fi
  grep -Eq 'P1_PREFLIGHT_BLOCKED \[staging-identity\] line=[0-9]+' "$sandbox/private-denied"
  grep -q 'type=P1PreflightException' "$sandbox/private-denied"
  grep -q STAGING_CLUSTER_MISMATCH "$sandbox/private-denied"
  for scenario in '72:STAGING_SSH_SOCKET_NOT_FOUND' '73:STAGING_SSH_POSTGRES_CONNECTION_FAILED' '74:STAGING_SSH_POSTGRES_QUERY_FAILED' '255:STAGING_SSH_TRANSPORT_FAILED'; do
    if PRZEMAI_FIXTURE_SSH_FAIL="${scenario%%:*}" pwsh "${arguments[@]}" -Cloud > "$sandbox/ssh-denied" 2>&1; then
      echo 'Unexpected success after private staging SSH failure' >&2
      exit 1
    fi
    grep -q "${scenario#*:}" "$sandbox/ssh-denied"
    ! grep -q fixtureNeverPrint "$sandbox/ssh-denied"
  done
  ! grep -q fixtureNeverPrint "$sandbox/private-denied"
  echo 'Private staging uses the scoped SSH socket, rejects the production cluster and redacts SSH diagnostics'
fi
diagnostic=(-NoProfile -File scripts/Invoke-RailwayP1.ps1 -DiagnoseProductionConnection
  -ProductionDatabaseService ProdPg -PostgresMajor "$PRZEMAI_FIXTURE_MAJOR")
if [[ -n "$PRZEMAI_FIXTURE_CROSS_PROJECT" ]]; then
  diagnostic+=(-ProductionDatabaseProjectId 11111111-1111-4111-8111-111111111111)
fi
pwsh "${diagnostic[@]}" > "$sandbox/diagnostic-pass"
grep -q '"diagnostic":"PASS","tls":"verify-full"' "$sandbox/diagnostic-pass"
diagnostic_cases=(
  'PG_TLS_HOSTNAME_MISMATCH|server certificate for x does not match host name fixtureNeverPrint'
  'PG_TLS_CA_UNAVAILABLE|root certificate file does not exist'
  'PG_TLS_CERTIFICATE_UNTRUSTED|SSL error: certificate verify failed'
  'PG_TLS_NEGOTIATION_FAILED|server does not support SSL, but SSL was required'
  'PG_DNS_FAILED|could not translate host name fixtureNeverPrint to address'
  'PG_CONNECTION_FAILED|Connection refused'
  'PG_AUTHENTICATION_FAILED|FATAL: password authentication failed for user fixtureNeverPrint'
  'PG_UNCLASSIFIED_FAILURE|UNEXPECTEDUPPERCASESECRET'
)
for diagnostic_case in "${diagnostic_cases[@]}"; do
  if PRZEMAI_FIXTURE_PSQL_ERROR="${diagnostic_case#*|}" pwsh "${diagnostic[@]}" > "$sandbox/diagnostic-denied" 2>&1; then
    echo 'Connection diagnostic accepted a failed PostgreSQL probe' >&2
    exit 1
  fi
  grep -q "${diagnostic_case%%|*}" "$sandbox/diagnostic-denied"
  ! grep -Eq 'fixtureNeverPrint|UNEXPECTEDUPPERCASESECRET' "$sandbox/diagnostic-denied"
done
echo 'Diagnostic distinguishes certificate, hostname, DNS, network and authentication without emitting provider output'
if [[ "$PRZEMAI_FIXTURE_MAJOR" == 18 ]]; then
  openssl req -new -newkey rsa:2048 -x509 -nodes -days 1 -subj /CN=P1-test-CA \
    -addext 'basicConstraints=critical,CA:TRUE' -out "$sandbox/ca.pem" -keyout "$sandbox/ca.key" 2>/dev/null
  export PRZEMAI_FIXTURE_APPROVED_CA
  PRZEMAI_FIXTURE_APPROVED_CA=$(base64 -w0 "$sandbox/ca.pem")
  fingerprint=$(openssl x509 -in "$sandbox/ca.pem" -noout -fingerprint -sha256 | cut -d= -f2 | tr -d :)
  ssh_args=(-ProductionSshIdentityFile "$sandbox/registered-ssh-key")
  pwsh "${diagnostic[@]}" "${ssh_args[@]}" -ApprovedCaSha256 "$fingerprint" > "$sandbox/ca-pass"
  grep -q '"tls":"verify-full"' "$sandbox/ca-pass"
  if pwsh "${diagnostic[@]}" "${ssh_args[@]}" -ApprovedCaSha256 "$(printf '%064d' 0)" > "$sandbox/ca-denied" 2>&1; then
    echo 'Unapproved CA was accepted' >&2
    exit 1
  fi
  grep -q PG_CA_APPROVED_FINGERPRINT_MISMATCH "$sandbox/ca-denied"
  pwsh "${diagnostic[@]}" "${ssh_args[@]}" -ProductionSshSocketDiagnostic > "$sandbox/socket-pass"
  grep -q '"transport":"railway-ssh-unix-socket"' "$sandbox/socket-pass"
  pwsh "${diagnostic[@]}" "${ssh_args[@]}" -DiagnoseMigrationLedger -Candidate fd8abc556f5fb8c76f8abe19eb5fe3add15be1f3 > "$sandbox/ledger-result"
  grep -q '"migration":"20261113225000_whatsapp_messages"' "$sandbox/ledger-result"
  ! grep -q fixtureNeverPrint "$sandbox/ledger-result"
  for scenario in '72:PRODUCTION_SSH_SOCKET_NOT_FOUND' '73:PRODUCTION_SSH_POSTGRES_CONNECTION_FAILED' '74:PRODUCTION_SSH_POSTGRES_QUERY_FAILED' '255:PRODUCTION_SSH_TRANSPORT_FAILED'; do
    if PRZEMAI_FIXTURE_PROD_SSH_STATUS="${scenario%%:*}" pwsh "${diagnostic[@]}" "${ssh_args[@]}" -ProductionSshSocketDiagnostic > "$sandbox/socket-denied" 2>&1; then
      exit 1
    fi
    grep -q "${scenario#*:}" "$sandbox/socket-denied"
    ! grep -q fixtureNeverPrint "$sandbox/socket-denied"
  done
  echo 'Approved CA pin and production SSH socket diagnostics passed'
fi
if [[ ${1:-} == --guards-only ]]; then exit; fi

docker run -d --name "$PRZEMAI_FIXTURE_CONTAINER" --network none   -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=railway "$fixture_image" >/dev/null
for attempt in {1..30}; do
  if docker exec "$PRZEMAI_FIXTURE_CONTAINER" pg_isready -h 127.0.0.1 >/dev/null 2>&1; then break; fi
  sleep 1
done
sql() {
  docker exec -i "$PRZEMAI_FIXTURE_CONTAINER" psql -X -qAt -v ON_ERROR_STOP=1 -U postgres -d railway "$@"
}
sql <<'SQL'
CREATE TABLE "_prisma_migrations" (
  id varchar(36) PRIMARY KEY, checksum varchar(64) NOT NULL, finished_at timestamptz,
  migration_name varchar(255) NOT NULL, logs text, rolled_back_at timestamptz,
  started_at timestamptz NOT NULL DEFAULT now(), applied_steps_count integer NOT NULL DEFAULT 0
);
SQL
candidate=fd8abc556f5fb8c76f8abe19eb5fe3add15be1f3
git ls-tree -r --name-only "$candidate" prisma/migrations | grep '/migration.sql$' > "$sandbox/migrations"
while read -r file; do
  migration=$(basename "$(dirname "$file")")
  git show "$candidate:$file" > "$sandbox/migration.sql"
  case "$migration" in
    20260725133257_init|20260731142121_add_tasks|20260802112639_task_upgrade|20260805175336_add_chat_history|20260807092022_add_memory|20260812172421_add_user_settings)
      node -e 'const fs=require("node:fs"), p=process.argv[1]; fs.writeFileSync(p,fs.readFileSync(p,"utf8").replace(/\r?\n/g,"\r\n"));' "$sandbox/migration.sql"
      ;;
  esac
  sql < "$sandbox/migration.sql"
  checksum=$(sha256sum "$sandbox/migration.sql" | cut -d' ' -f1)
  sql -c "INSERT INTO \"_prisma_migrations\" VALUES (gen_random_uuid()::text, '$checksum', now(), '$migration');" </dev/null
  [[ "$migration" == 20261113225000_whatsapp_messages ]] && break
done < "$sandbox/migrations"
sql -c "INSERT INTO \"Organization\" (id, name, slug, \"updatedAt\") VALUES ('dekonica-test', 'Dekonica', 'dekonica-test', now());"
source_count=$(sql -c 'SELECT count(*) FROM "_prisma_migrations"')
source_mode=(-Cloud)
if [[ "$PRZEMAI_FIXTURE_MAJOR" == 18 ]]; then
  source_mode=(-ProductionSshSource -ProductionSshIdentityFile "$sandbox/registered-ssh-key" -BackupArchivePath "$sandbox/backup.dump")
fi
pwsh "${arguments[@]}" "${source_mode[@]}" -Candidate "$candidate" -ReceiptPath "$sandbox/receipt.json" > "$sandbox/output" 2>&1 || {
  cat "$sandbox/output" >&2
  exit 1
}
! grep -q fixtureNeverPrint "$sandbox/output" "$sandbox/receipt.json"
node - "$sandbox/receipt.json" <<'JS'
const assert = require("node:assert/strict");
const result = JSON.parse(require("node:fs").readFileSync(process.argv[2], "utf8"));
assert.equal(result.result, "PASS");
assert.equal(result.productionChanged, false);
assert.equal(result.coreRowCountsPreserved, true);
assert.notEqual(result.restoreCluster, result.productionCluster);
assert.notEqual(result.restoreCluster, result.stagingCluster);
assert.ok(result.pendingBefore.length);
JS
if [[ "$PRZEMAI_FIXTURE_MAJOR" == 18 ]]; then
  sha=$(sha256sum "$sandbox/backup.dump" | cut -d" " -f1)
  node -e 'const r = require(process.argv[1]); if (!r.backupRestoreVerified || r.backupArchiveSha256 !== process.argv[2]) process.exit(1)' "$sandbox/receipt.json" "$sha"
fi
test "$source_count" = "$(sql -c 'SELECT count(*) FROM "_prisma_migrations"')"
echo 'PowerShell streamed a PostgreSQL dump, migrated the isolated copy and verified the unchanged source'
