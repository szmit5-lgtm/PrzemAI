#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL:?Use an isolated PostgreSQL database}"
node -e 'const u=new URL(process.env.DATABASE_URL); if(u.protocol!=="postgresql:"||u.hostname!=="127.0.0.1"||!/^\/przemai_p0_e2e_[a-z0-9_]+$/.test(u.pathname)||u.search||u.hash)process.exit(1)'
root=$PWD
scratch=$(mktemp -d)
api_pid=
worker_pid=
api_container=
worker_container=
cleanup() {
  for container in "$api_container" "$worker_container"; do
    if [[ -n "$container" ]]; then timeout 15 docker rm -f "$container" >/dev/null 2>&1 || true; fi
  done
  for pid in "$api_pid" "$worker_pid"; do
    if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" || true; fi
  done
  rm -rf "$scratch"
}
trap cleanup EXIT
echo "Preparing previous P0 checkout"
git archive f04909be965db59b4f163cee8812816ab4fb5014 | tar -x -C "$scratch"
cp -a node_modules "$scratch/"
(
  cd "$scratch"
  echo "Generating previous P0 client and applying previous schema"
  ./node_modules/.bin/prisma generate
  ./node_modules/.bin/prisma migrate deploy
  node - <<'JS'
const {PrismaClient}=require("@prisma/client");
const db=new PrismaClient();
(async()=>{
 const user=await db.user.create({data:{id:"rollback-fixture",email:"rollback@example.test",password:"synthetic"}});
 await db.chatConversation.createMany({data:[
  {id:"rollback-web",userId:user.id,title:"Browser fixture",channel:"WEB"},
  {id:"rollback-telegram",userId:user.id,title:"Telegram fixture",channel:"TELEGRAM"}
 ]});
 const org=await db.organization.create({data:{id:"rollback-org",name:"Rollback fixture",slug:"rollback-whatsapp-fixture"}});
 await db.whatsAppMessage.create({data:{organizationId:org.id,externalMessageId:"wamid.rollback-fixture",
  phoneNumberId:"fixture",contactWaId:"48123456789",messageType:"text",text:"Existing WhatsApp message"}});
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.$disconnect());
JS
)
echo "Generating candidate client and applying candidate migrations"
./node_modules/.bin/prisma generate
./node_modules/.bin/prisma migrate deploy
./node_modules/.bin/prisma migrate deploy
./node_modules/.bin/prisma migrate status
echo "Starting previous P0 API and worker with AI disabled"
if [[ ${PRZEMAI_TEST_ROLLBACK_IMAGE:-} ]]; then
  suffix=$(basename "$scratch" | tr -cd 'a-zA-Z0-9')
  api_container="przemai-rollback-api-$suffix"
  worker_container="przemai-rollback-worker-$suffix"
  timeout 30 docker run -d --init --name "$api_container" --network host -e DATABASE_URL -e PORT=3917 \
    -e JWT_SECRET=local-rollback-only -e OPENAI_DAILY_REQUEST_LIMIT=0 -e WHATSAPP_APP_SECRET=local-wa-only \
    -e WHATSAPP_ORGANIZATION_ID=rollback-org -e WHATSAPP_PHONE_NUMBER_ID=700 "$PRZEMAI_TEST_ROLLBACK_IMAGE" >/dev/null
  timeout 30 docker run -d --init --name "$worker_container" --network host -e DATABASE_URL \
    -e WORKER_OWNER_USER_ID=rollback-fixture -e OPENAI_DAILY_REQUEST_LIMIT=0 \
    "$PRZEMAI_TEST_ROLLBACK_IMAGE" node worker.js >/dev/null
else
  (
    cd "$scratch"
    exec env -i PATH="$PATH" DATABASE_URL="$DATABASE_URL" PORT=3917 JWT_SECRET=local-rollback-only OPENAI_DAILY_REQUEST_LIMIT=0 WHATSAPP_APP_SECRET=local-wa-only WHATSAPP_ORGANIZATION_ID=rollback-org WHATSAPP_PHONE_NUMBER_ID=700 node server.js
  ) > "$scratch/api.log" 2>&1 &
  api_pid=$!
  (
    cd "$scratch"
    exec env -i PATH="$PATH" DATABASE_URL="$DATABASE_URL" WORKER_OWNER_USER_ID=rollback-fixture OPENAI_DAILY_REQUEST_LIMIT=0 node worker.js
  ) > "$scratch/worker.log" 2>&1 &
  worker_pid=$!
fi
for i in {1..50}; do
  if [[ -n "$worker_container" ]]; then
    timeout 5 docker logs "$worker_container" > "$scratch/worker.log" 2>&1 || true
  fi
  if curl --noproxy 127.0.0.1 --max-time 2 -fsS http://127.0.0.1:3917/health >/dev/null 2>&1 &&
      grep -q '\[Worker\] Cycle' "$scratch/worker.log"; then break; fi
  sleep 0.3
done
if ! grep -Eq '\[Worker\] Cycle .*"users":1,.*"failed":0,' "$scratch/worker.log"; then
  if [[ -n "$api_container" ]]; then
    timeout 5 docker logs "$api_container" > "$scratch/api.log" 2>&1 || true
  fi
  cat "$scratch/worker.log" "$scratch/api.log"
  exit 1
fi
cd "$root"
node - <<'JS'
const assert=require("node:assert/strict");
const jwt=require("jsonwebtoken");
const endpoint="http://127.0.0.1:3917/api/chat";
const {PrismaClient}=require("@prisma/client");
const db=new PrismaClient();
const headers={Authorization:"Bearer "+jwt.sign({id:"rollback-fixture"},"local-rollback-only")};
(async()=>{
 const result=await fetch(endpoint,{headers,signal:AbortSignal.timeout(3000)});
 assert.equal(result.status,200);
 assert.deepEqual((await result.json()).conversations.map(row=>row.id),["rollback-web"]);
 assert.equal((await fetch(endpoint+"/rollback-telegram",{headers,signal:AbortSignal.timeout(3000)})).status,404);
 const raw = JSON.stringify({object:"whatsapp_business_account",entry:[{changes:[{field:"messages",value:{
  metadata:{phone_number_id:"700"}, messages:[{id:"wamid.rollback.new",from:"48123456789",type:"text",text:{body:"Fixture"}}]
 }}]}]});
 const signature = require("node:crypto").createHmac("sha256","local-wa-only").update(raw).digest("hex");
 for(let i=0;i<2;i++) assert.equal((await fetch("http://127.0.0.1:3917/api/whatsapp/webhook",{
  method:"POST",signal:AbortSignal.timeout(3000),headers:{"content-type":"application/json","x-hub-signature-256":"sha256="+signature},body:raw})).status,200);
 assert.equal(await db.whatsAppMessage.count({where:{externalMessageId:"wamid.rollback.new"}}),1);
 const message=await db.whatsAppMessage.findUniqueOrThrow({where:{externalMessageId:"wamid.rollback-fixture"}});
 assert.equal(message.text,"Existing WhatsApp message");
 assert.equal(message.draftState,null);
 console.log("Native Prisma migration and previous P0 API/worker smoke passed");
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.$disconnect());
JS
if [[ -n "$worker_container" ]]; then
  timeout 20 docker stop -t 8 "$worker_container" "$api_container" >/dev/null
  docker logs "$worker_container" > "$scratch/worker.log" 2>&1
  grep -q '\[Worker\].*stopped' "$scratch/worker.log" || test "$(docker inspect -f '{{.State.ExitCode}}' "$worker_container")" = 0
fi
