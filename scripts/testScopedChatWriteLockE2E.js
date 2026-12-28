"use strict";
const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const {setTimeout:delay}=require("node:timers/promises");
const url=new URL(process.env.DATABASE_URL||"invalid:");
assert.equal(process.env.PRZEMAI_DISPOSABLE_CHAT_LOCK,"1");
assert.equal(url.protocol,"postgresql:");
assert.equal(url.hostname,"127.0.0.1");
assert.equal(url.username,"fixture");
assert.match(url.pathname,/^\/przemai_chat_lock_[a-z0-9_]+$/);
assert.equal(url.search,"");assert.equal(url.hash,"");
process.env.OPENAI_API_KEY="";process.env.OPENAI_DAILY_REQUEST_LIMIT="0";process.env.OPENAI_MONTHLY_BUDGET_PLN="0";
const {PrismaClient}=require("@prisma/client");
const {appendScopedChatMessage}=require("../api/services/ScopedChatWriteLock");
const db=new PrismaClient();
let passed=0;
const A={organizationId:"fixture-company-A"},B={organizationId:"fixture-company-B"};
const pinA={...A,workspaceScope:"company"},person={workspaceScope:"personal"};
const append=(conversationId,metadata,role="user",id=null)=>appendScopedChatMessage(db,{conversationId,role,content:role+"-fixture",...(metadata&&{metadata})},id);
const rows=id=>db.chatMessage.findMany({where:{conversationId:id},orderBy:{createdAt:"asc"}});
const denied=async(fn,status)=>assert.rejects(fn,status===403?{status:403}:{code:"CHAT_CONVERSATION_NOT_FOUND"});
async function main(){
 const user=await db.user.create({data:{email:"chat-lock-"+randomUUID()+"@example.test",password:"fixture"}});
 const thread=async(seed)=>{
  const t=await db.chatConversation.create({data:{userId:user.id,channel:"WEB",title:"synthetic"}});
  if(seed)await append(t.id,seed);
  return t.id;
 };
 // Explicit company A wins first; subsequent legacy B and delayed B assistant rejected.
 const a=await thread(A);
 await append(a,pinA);
 const before=await rows(a);
 await denied(()=>append(a,B));await denied(()=>append(a,B,"assistant"));
 assert.deepEqual(await rows(a),before);passed++;
 // Legacy B wins first; explicit A cannot pin mixed history, no partial write.
 const b=await thread(A);await append(b,B);
 const mixed=await rows(b);await denied(()=>append(b,pinA));assert.deepEqual(await rows(b),mixed);passed++;
 // Repeat two competing legitimate callers: exactly one append commits, never mixed pinned.
 for(let i=0;i<20;i++){
  const t=await thread(A);
  const contenders=i%2?[append(t,B),append(t,pinA)]:[append(t,pinA),append(t,B)];
  const result=await Promise.allSettled(contenders);
  assert.equal(result.filter(x=>x.status==="fulfilled").length,1);
  assert.equal(result.find(x=>x.status==="rejected").reason.code,"CHAT_CONVERSATION_NOT_FOUND");
  const persisted=await rows(t);assert.equal(persisted.length,2);
  if(persisted.some(x=>x.metadata?.workspaceScope==="company"))
   assert.ok(persisted.every(x=>x.metadata.organizationId===A.organizationId));
  else assert.ok(persisted.some(x=>x.metadata.organizationId===B.organizationId));
  passed++;
 }
 // Force a real DB lock wait: a queued pin must reread the just committed legacy turn.
 async function forcedWinner(first,second){
  const t=await thread(A);
  let ready,release;const locked=new Promise(r=>ready=r),wait=new Promise(r=>release=r);
  const winner=db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT "id" FROM "ChatConversation" WHERE "id"=${t} FOR UPDATE`;
   ready();await wait;await tx.chatMessage.create({data:{conversationId:t,role:"user",content:"fixture-winner",metadata:first}});
  },{isolationLevel:"ReadCommitted"});
  await locked;
  let settled=false;const loser=append(t,second).then(()=>{settled=true;return null},error=>{settled=true;return error});
  await delay(50);assert.equal(settled,false);release();await winner;
  const error=await loser;assert.equal(error?.code,"CHAT_CONVERSATION_NOT_FOUND");
  assert.equal((await rows(t)).length,2);passed++;
 }
 await forcedWinner(B,pinA);await forcedWinner(pinA,B);
 // Same-company legacy and shared bridge writes continue, cross-company sharing denied.
 await append(a,A);await append(a,{...A,sharedChannel:"TELEGRAM"});await append(a,{...A,sharedChannel:"WHATSAPP"},"assistant");
 const sharedBefore=await rows(a);await denied(()=>append(a,{...B,sharedChannel:"WHATSAPP"}),403);
 assert.deepEqual(await rows(a),sharedBefore);passed++;
 // Personal scope never allows legacy or shared writes; explicit personal remains usable.
 const p=await thread(person);await append(p,person);await append(p,person,"assistant");
 const pBefore=await rows(p);await denied(()=>append(p,null));await denied(()=>append(p,A));
 await denied(()=>append(p,{sharedChannel:"TELEGRAM"}),403);assert.deepEqual(await rows(p),pBefore);passed++;
 // Existing unmarked legacy thread remains mixed and can continue.
 await append(b,A);assert.equal((await rows(b)).length,3);passed++;
 // New empty company thread can be pinned, and explicit idempotency never upgrades an old unmarked id.
 const n=await thread();const turnId="fixture-"+randomUUID();
 const m=await append(n,pinA,"user",turnId);assert.equal((await append(n,pinA,"user",turnId)).id,m.id);
 assert.equal((await rows(n)).length,1);await denied(()=>append(n,B));passed++;
 const old=await thread();const oldId="old-"+randomUUID();await append(old,A,"user",oldId);
 await assert.rejects(()=>append(old,pinA,"user",oldId),{code:"CHAT_REQUEST_CONFLICT"});
 assert.equal((await rows(old)).length,1);assert.equal((await rows(old))[0].metadata.workspaceScope,undefined);passed++;
 console.log("Scoped chat write-lock real PostgreSQL:",passed,"groups passed; no partial writes, no external calls.");
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>db.$disconnect());
