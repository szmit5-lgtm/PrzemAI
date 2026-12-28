"use strict";
const assert=require("node:assert/strict");
const {randomUUID,randomBytes}=require("node:crypto");
const {once}=require("node:events");
const url=new URL(process.env.DATABASE_URL||"invalid:");
assert.equal(process.env.PRZEMAI_DISPOSABLE_CHAT_LOCK,"1");
assert.equal(url.protocol,"postgresql:");assert.equal(url.hostname,"127.0.0.1");
assert.equal(url.username,"fixture");assert.match(url.pathname,/^\/przemai_chat_lock_[a-z0-9_]+$/);
assert.equal(url.search,"");assert.equal(url.hash,"");
process.env.NODE_ENV="test";process.env.JWT_SECRET=randomBytes(32).toString("hex");
process.env.OPENAI_API_KEY="";process.env.OPENAI_DAILY_REQUEST_LIMIT="0";process.env.OPENAI_MONTHLY_BUDGET_PLN="0";
const express=require("express"),jwt=require("jsonwebtoken");
const db=require("../lib/prisma");
const router=require("../api/routes/chatRoutes");
const chat=require("../api/services/ChatService");
let paid=0;
chat.ai.ask=async()=>{paid++;throw Error("Unexpected model invocation")};
chat.ai.extractMemories=async()=>{paid++;throw Error("Unexpected model invocation")};
let passed=0;
async function main(){
 const suffix=randomUUID();
 const owner=await db.user.create({data:{email:"http-lock-"+suffix+"@example.test",password:"synthetic"}});
 const org=label=>db.organization.create({data:{name:label,slug:label+"-"+suffix,memberships:{create:[{userId:owner.id,role:"OWNER"}]}}});
 const A=await org("fixture-A"),B=await org("fixture-B");
 const thread=async()=>{
  const t=await db.chatConversation.create({data:{userId:owner.id,channel:"WEB",title:"synthetic A",
   messages:{create:[{role:"user",content:"fixture A",metadata:{organizationId:A.id}},
   {role:"assistant",content:"fixture A reply",metadata:{organizationId:A.id}}]}}});
  return t.id;
 };
 const rows=id=>db.chatMessage.findMany({where:{conversationId:id},orderBy:{id:"asc"}});
 const app=express();app.use(express.json());app.use("/api/chat",router);const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const base="http://127.0.0.1:"+server.address().port+"/api/chat";
 const token=jwt.sign({id:owner.id},process.env.JWT_SECRET,{expiresIn:"5m"});
 const post=async(path,body)=>{
  const response=await fetch(base+path,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body)});
  return {status:response.status,data:await response.json()};
 };
 const ask=(id,org,pin=false)=>post("/",{message:"Zapamiętaj testową notatkę",conversationId:id,organizationId:org,...(pin&&{workspaceScope:"company"})});
 async function reject(r){assert.equal(r.status,404);assert.equal(r.data.success,false)}
 try{
  const a=await thread();
  assert.equal((await ask(a,A.id,true)).status,200);
  const old=await rows(a);assert.ok(old.some(r=>r.role==="user"&&r.metadata.workspaceScope==="company"));
  await reject(await ask(a,B.id));assert.deepEqual(await rows(a),old);passed++;
  const b=await thread();assert.equal((await ask(b,B.id)).status,200);const mixed=await rows(b);
  await reject(await ask(b,A.id,true));assert.deepEqual(await rows(b),mixed);passed++;
  for(let i=0;i<8;i++){
   const t=await thread();
   const pair=i%2?[ask(t,B.id),ask(t,A.id,true)]:[ask(t,A.id,true),ask(t,B.id)];
   const result=await Promise.all(pair);
   assert.deepEqual(result.map(r=>r.status).sort(),[200,404]);
   const persisted=await rows(t);assert.equal(persisted.length,4);
   const pin=persisted.some(r=>r.metadata.workspaceScope==="company");
   if(pin)assert.ok(persisted.every(r=>r.metadata.organizationId===A.id));
   else assert.ok(persisted.some(r=>r.metadata.organizationId===B.id));
   passed++;
  }
  // Existing shared bridge entrypoint calls the actual ChatService, not a model.
  for(const channel of ["TELEGRAM","WHATSAPP"]){
   const result=await chat.chat(owner.id,"Zapamiętaj testową notatkę z komunikatora",a,
     {organizationId:A.id,sharedWebThread:true,channel});
   assert.equal(result.message.metadata.organizationId,A.id);
  }
  assert.ok((await rows(a)).every(r=>r.metadata.organizationId===A.id));
  const sharedBefore=await rows(a);
  await assert.rejects(chat.chat(owner.id,"Zapamiętaj testową notatkę B",a,
    {organizationId:B.id,sharedWebThread:true,channel:"TELEGRAM"}),{status:403});
  assert.deepEqual(await rows(a),sharedBefore);passed++;
  const personal=await post("/personal",{message:"Zapamiętaj testową osobistą notatkę"});
  assert.equal(personal.status,200);const privateId=personal.data.conversationId;
  assert.ok((await rows(privateId)).every(r=>r.metadata.workspaceScope==="personal"));
  await reject(await ask(privateId,A.id));passed++;
  // Delay a model response with a controlled in-memory stub. No provider request.
  const delayed=await thread();let entered,release;const waiting=new Promise(r=>entered=r),hold=new Promise(r=>release=r);
  const oldHandle=chat.general.handleTurn;chat.general.handleTurn=async()=>null;
  chat.ai.ask=async()=>{entered();await hold;return "synthetic delayed answer"};
  const pending=post("/",{message:"Testowa opóźniona odpowiedź",conversationId:delayed,organizationId:A.id,workspaceScope:"company"});
  await Promise.race([waiting,pending.then(r=>{throw Error("Response completed before mock: "+r.status)})]);
  try{await reject(await ask(delayed,B.id));}
  finally{release();}
  const final=await pending;chat.general.handleTurn=oldHandle;
  assert.equal(final.status,200);assert.ok((await rows(delayed)).every(r=>r.metadata.organizationId===A.id));
  assert.equal((await rows(delayed)).length,4);passed++;
  assert.equal(paid,0);
  console.log("Scoped chat write-lock real HTTP/JWT/ChatService/PostgreSQL:",passed,"assertion groups passed; provider mocked/disabled; no paid AI.");
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>db.$disconnect());
