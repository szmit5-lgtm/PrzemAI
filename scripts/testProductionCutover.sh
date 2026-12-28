#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL:?Use an isolated PostgreSQL database}"
: "${PRZEMAI_TEST_POSTGRES_CONTAINER:?Use a disposable source PostgreSQL 16 container}"
: "${PRZEMAI_TEST_RESTORE_CONTAINER:?Use a separate disposable restore PostgreSQL 16 container}"
: "${PRZEMAI_TEST_RESTORE_PORT:?Set the local port of the restore PostgreSQL container}"
[[ "$PRZEMAI_TEST_RESTORE_PORT" =~ ^[0-9]{2,5}$ ]]
[[ "$PRZEMAI_TEST_POSTGRES_CONTAINER" != "$PRZEMAI_TEST_RESTORE_CONTAINER" ]]
node -e 'const u=new URL(process.env.DATABASE_URL); if(u.protocol!=="postgresql:"||u.hostname!=="127.0.0.1"||!/^\/przemai_p0_e2e_[a-z0-9_]+$/.test(u.pathname)||u.search||u.hash)process.exit(1)'
[[ "$PRZEMAI_TEST_POSTGRES_CONTAINER" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]]
[[ "$PRZEMAI_TEST_RESTORE_CONTAINER" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]]
source_pg() { local command=$1; shift; docker exec -i "$PRZEMAI_TEST_POSTGRES_CONTAINER" "$command" -U postgres "$@"; }
restore_pg() { local command=$1; shift; docker exec -i "$PRZEMAI_TEST_RESTORE_CONTAINER" "$command" -U postgres "$@"; }
cluster() { "$1" psql -X -At -d postgres -c 'SELECT system_identifier FROM pg_control_system()'; }
source_cluster=$(cluster source_pg)
restore_cluster=$(cluster restore_pg)
[[ "$source_cluster" =~ ^[0-9]{15,22}$ && "$restore_cluster" =~ ^[0-9]{15,22}$ && "$source_cluster" != "$restore_cluster" ]]
root=$PWD
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
chmod 700 "$scratch"
api_sha=198d58c5b96c3cde83424280443ed62d9be7cb0f
worker_sha=729ef733d114a2ab7d611e9139394867873cc34d
for entry in "api:$api_sha" "worker:$worker_sha"; do
  component=${entry%%:*}
  sha=${entry#*:}
  git cat-file -e "$sha^{commit}" 2>/dev/null || git fetch --no-tags origin "$sha"
  mkdir "$scratch/$component"
  git archive "$sha" | tar -x -C "$scratch/$component"
  (
    cd "$scratch/$component"
    FFMPEG_BIN="$(command -v ffmpeg)" npm ci --no-audit --no-fund
    ./node_modules/.bin/prisma generate
  )
done
# createdb fails if the name already exists. Never clean up an existing database.
suffix=$(node -e 'process.stdout.write(require("crypto").randomBytes(6).toString("hex"))')
source_db=przemai_p0_e2e_old_$suffix
restore_db=przemai_p0_e2e_restore_$suffix
source_pg createdb "$source_db"
restore_pg createdb "$restore_db"
db_url() { node -e 'const u=new URL(process.env.DATABASE_URL); u.pathname="/"+process.argv[1]; if(process.argv[2])u.port=process.argv[2]; process.stdout.write(u.href)' "$1" "${2:-}"; }
export DATABASE_URL="$(db_url "$source_db")"
(
  cd "$scratch/api"
  ./node_modules/.bin/prisma migrate deploy
  node - <<'JS'
const db = new (require("@prisma/client").PrismaClient)();
(async () => {
  await db.user.create({ data: { id: "cutover-owner", email: "cutover@example.test", password: "fixture" } });
  await db.task.create({ data: { id: "cutover-legacy-queue", userId: "cutover-owner",
    title: "Legacy queue fixture", tags: [], status: "TODO" } });
  await db.chatConversation.create({ data: { id: "cutover-web", userId: "cutover-owner", title: "Backup fixture" } });
  const org = await db.organization.create({ data: { id: "cutover-wa", slug: "cutover-wa", name: "Dekonica" } });
  await db.whatsAppMessage.create({ data: { organizationId: org.id, externalMessageId: "wamid.cutover",
    phoneNumberId: "700", contactWaId: "48123456789", messageType: "text", text: "Existing WhatsApp receipt" } });
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
JS
)
source_pg pg_dump --format=custom --no-owner --no-privileges "$source_db" > "$scratch/backup.dump"
restore_pg pg_restore --exit-on-error --single-transaction --no-owner --no-privileges -d "$restore_db" < "$scratch/backup.dump"
snapshot() {
  local client=$1 db=$2
  "$client" psql -X -At -v ON_ERROR_STOP=1 -d "$db" -c '
    SELECT id, title FROM "ChatConversation" WHERE id = '\''cutover-web'\'';
    SELECT id, status FROM "Task" WHERE id = '\''cutover-legacy-queue'\'';
    SELECT "externalMessageId", "phoneNumberId", text FROM "WhatsAppMessage" WHERE "organizationId" = '\''cutover-wa'\'';
    SELECT migration_name, checksum FROM "_prisma_migrations" ORDER BY migration_name;
  ' > "$scratch/$db.txt"
}
snapshot source_pg "$source_db"
snapshot restore_pg "$restore_db"
test -s "$scratch/$source_db.txt"
cmp "$scratch/$source_db.txt" "$scratch/$restore_db.txt"
echo "PostgreSQL backup and restore: fixture and Prisma migration ledger match"

cp "$scratch/$source_db.txt" "$scratch/source-before.txt"
export DATABASE_URL="$(db_url "$restore_db" "$PRZEMAI_TEST_RESTORE_PORT")"
cd "$root"
preflight() {
  EXPECTED_DATABASE_NAME="$restore_db" EXPECTED_WHATSAPP_PHONE_NUMBER_ID=700 \
  WHATSAPP_PHONE_NUMBER_ID=700 WHATSAPP_ORGANIZATION_ID=cutover-wa WHATSAPP_APP_SECRET=fixture \
  WHATSAPP_VERIFY_TOKEN=fixture OPENAI_API_KEY=fixture OPENAI_DAILY_REQUEST_LIMIT=250 \
  OPENAI_MONTHLY_BUDGET_PLN=200 OPENAI_PRICE_BOUNDS_JSON='{"gpt-5.5":{"input":1,"output":1,"validUntil":"2030-01-01"}}' \
  node scripts/preflightP1.js "$1"
}
isolated() {
  PRZEMAI_RESTORE_MODE=true PRZEMAI_EXPECTED_CLUSTER_ID="$restore_cluster" \
  PRZEMAI_PRODUCTION_CLUSTER_ID="$source_cluster" PRZEMAI_EXPECTED_DATABASE_NAME="$restore_db" \
  OPENAI_DAILY_REQUEST_LIMIT=0 OPENAI_MONTHLY_BUDGET_PLN=0 node scripts/checkP1Isolation.js "$1"
}
isolated restore-before
preflight before
./node_modules/.bin/prisma migrate deploy
./node_modules/.bin/prisma migrate deploy
./node_modules/.bin/prisma migrate status
preflight after
isolated restore-after
node scripts/testProductionCutover.js "$scratch/api" "$scratch/worker"
snapshot source_pg "$source_db"
cmp "$scratch/source-before.txt" "$scratch/$source_db.txt"
echo "Source database and queue unchanged after the isolated candidate exercise"
