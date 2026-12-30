/* Run only with explicit disposable local DATABASE_URL; provider is mocked. */
"use strict";
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const express=require("express");
const jwt=require("jsonwebtoken");
const {PrismaClient}=require("@prisma/client");
const {OrganizationMailSetupService}=require("../../api/services/OrganizationMailSetupService");
const {createOrganizationMailRouter}=require("../../api/routes/organizationMailRoutes");
const verifyToken=require("../../api/middleware/verifyToken");
const {unseal}=require("../../lib/companyMailSecurity");
const target=new URL(process.env.DATABASE_URL||"");
assert.equal(target.hostname,"127.0.0.1");assert.equal(target.pathname,"/przem_mail_fixture");
assert.equal(process.env.PRZEMAI_MAIL_INTEGRATION_FIXTURE,"true");
const db=new PrismaClient();
let count=0,server,providerCalls=[],revokeDuringTest=null,disconnectDuringHeaders=null;
const check=(label)=>{console.log("PASS",++count,label);};
async function main(){
 const users={};
 for(const n of ["owner","other","member","revoked","rate","race"]){
  users[n]=await db.user.create({data:{email:n+"@fixture.invalid",password:"FIXTURE-NOT-LOGIN"}});
 }
 const A=await db.organization.create({data:{name:"Dekonica FIXTURE",slug:"dek-fixture"}});
 const B=await db.organization.create({data:{name:"Deherus FIXTURE",slug:"deh-fixture"}});
 for(const [org,name,role] of [[A,"owner","OWNER"],[A,"other","OWNER"],[A,"member","MEMBER"],[A,"revoked","OWNER"],[A,"rate","OWNER"],[A,"race","OWNER"],[B,"owner","OWNER"]]){
  await db.organizationMembership.create({data:{organizationId:org.id,userId:users[name].id,role,status:"ACTIVE"}});
 }
 process.env.JWT_SECRET="FIXTURE-ONLY-JWT-KEY-NOT-PRODUCTION-2026";
 const key=crypto.randomBytes(32);
 const env={PRZEMAI_MAIL_SETUP_ENABLED:"true",PRZEMAI_MAIL_CREDENTIAL_KEY:key.toString("base64"),PRZEMAI_MAIL_DOMAINS_JSON:JSON.stringify({[A.id]:["dekonica.example"],[B.id]:["deherus.example"]})};
 const input={email:"office@dekonica.example",imapHost:"serwer1234.home.pl",password:"LOCAL-SYNTHETIC-CREDENTIAL",confirmStore:true};
 const mock={
  async test(cfg){providerCalls.push({type:"test",email:cfg.email});assert.equal(cfg.password,input.password);if(revokeDuringTest){const f=revokeDuringTest;revokeDuringTest=null;await f();}return true;},
  async headers(cfg){providerCalls.push({type:"headers",email:cfg.email});assert.equal(cfg.password,input.password);if(disconnectDuringHeaders){const f=disconnectDuringHeaders;disconnectDuringHeaders=null;await f();}return [{uid:42,subject:"SYNTHETIC HEADER",from:"fixture@sender.invalid",receivedAt:null}];}
 };
 const service=new OrganizationMailSetupService({db,env,mail:mock});
 const app=express();app.use(express.json({limit:"10kb"}));
 app.use("/api/organizations/:id/mail",verifyToken,createOrganizationMailRouter(service));
 server=app.listen(0,"127.0.0.1");
 await new Promise(resolve=>server.once("listening",resolve));
 const origin="http://127.0.0.1:"+server.address().port;
 const call=async(name,org,method,path,body)=>{
  const headers={};if(name)headers.Authorization="Bearer "+jwt.sign({id:users[name].id},process.env.JWT_SECRET);
  if(body)headers["Content-Type"]="application/json";
  const request=await fetch(origin+"/api/organizations/"+org.id+"/mail/"+path,{method,headers,body:body?JSON.stringify(body):undefined});
  const data=await request.json();assert.ok(!JSON.stringify(data).includes(input.password),"password leak");
  return {status:request.status,data,cache:request.headers.get("cache-control")};
 };
 let r=await call(null,A,"GET","setup");assert.equal(r.status,401);check("unauthenticated denied");
 for(const [name,org] of [["member",A],["other",B]])assert.equal((await call(name,org,"GET","setup")).status,403);
 assert.equal(providerCalls.length,0);check("member/foreign denied before provider");
 const disabled=new OrganizationMailSetupService({db,env:{...env,PRZEMAI_MAIL_SETUP_ENABLED:"false"},mail:mock});
 assert.equal((await disabled.setup(users.owner.id,A.id)).ready,false);await assert.rejects(disabled.test(users.owner.id,A.id,input),{status:503});assert.equal(providerCalls.length,0);check("disabled gate fail closed");
 r=await call("owner",A,"GET","setup");assert.equal(r.status,200);assert.equal(r.data.data.ready,true);assert.equal(r.cache,"private, no-store");assert.deepEqual(r.data.data.accounts,[]);check("ready setup metadata only");
 assert.equal((await call("owner",A,"POST","test",{...input,email:"office@deherus.example"})).status,400);
 assert.equal((await call("owner",A,"POST","test",{...input,imapHost:"evil.example"})).status,400);
 assert.equal(providerCalls.length,0);check("wrong company domain and host denied");
 r=await call("owner",A,"POST","test",input);assert.equal(r.status,200);assert.equal(r.data.data.tested,true);assert.equal(await db.organizationMailAccount.count(),0);check("test authenticates without storing account");
 assert.equal((await call("owner",A,"POST","connect",{...input,confirmStore:false})).status,400);assert.equal(await db.organizationMailAccount.count(),0);check("explicit storage approval required");
 r=await call("owner",A,"POST","connect",input);assert.equal(r.status,200);assert.equal(r.data.data.state,"CONNECTED");assert.ok(!Object.hasOwn(r.data.data,"credential"));
 const account=await db.organizationMailAccount.findUnique({where:{id:r.data.data.id}});
 assert.ok(!account.credential.includes(input.password));assert.equal(unseal(account.credential,key,account),input.password);check("actual DB encrypted storage / public metadata redacted");
 const first=providerCalls.length;
 assert.equal((await call("other",A,"GET",account.id+"/inbox")).status,403);
 assert.equal((await call("owner",B,"GET",account.id+"/inbox")).status,403);
 assert.equal((await call("member",A,"GET",account.id+"/inbox")).status,403);
 assert.equal(providerCalls.length,first);
 assert.deepEqual((await call("other",A,"GET","setup")).data.data.accounts,[]);check("second owner, wrong org and member cannot read private mailbox");
 r=await call("owner",A,"GET",account.id+"/inbox");assert.equal(r.status,200);assert.equal(r.data.data.items[0].subject,"SYNTHETIC HEADER");check("authorized owner's manual header read");
 assert.equal((await call("owner",A,"POST","connect",input)).status,409);assert.equal(await db.organizationMailAccount.count(),1);check("duplicate account not overwritten");
 assert.equal((await call("other",A,"PATCH",account.id+"/disconnect",{confirmDisconnect:true})).status,403);
 assert.equal((await call("owner",A,"PATCH",account.id+"/disconnect",{confirmDisconnect:false})).status,400);
 r=await call("owner",A,"PATCH",account.id+"/disconnect",{confirmDisconnect:true});assert.equal(r.status,200);
 const disconnected=await db.organizationMailAccount.findUnique({where:{id:account.id}});assert.equal(disconnected.state,"DISCONNECTED");assert.equal(disconnected.credential,null);
 assert.equal((await call("owner",A,"GET",account.id+"/inbox")).status,403);check("disconnect destroys stored credential without deleting account or contacting provider");
 r=await call("owner",A,"POST","connect",input);assert.equal(r.status,200);assert.equal(r.data.data.id,account.id);check("reconnect reuses same account after new successful test");
 revokeDuringTest=()=>db.organizationMembership.updateMany({where:{organizationId:A.id,userId:users.revoked.id},data:{status:"REVOKED"}});
 r=await call("revoked",A,"POST","connect",input);assert.equal(r.status,403);
 assert.equal(await db.organizationMailAccount.count({where:{ownerUserId:users.revoked.id}}),0);check("revocation during provider test blocks save under transaction lock");
 const race=await Promise.all([call("race",A,"POST","connect",input),call("race",A,"POST","connect",input)]);
 assert.deepEqual(race.map(x=>x.status).sort(),[200,409]);assert.equal(await db.organizationMailAccount.count({where:{ownerUserId:users.race.id}}),1);check("concurrent saves one connected account");
 const raceAccount=await db.organizationMailAccount.findFirst({where:{ownerUserId:users.race.id}});
 disconnectDuringHeaders=async()=>{await service.disconnect(users.race.id,A.id,raceAccount.id,{confirmDisconnect:true});await service.connect(users.race.id,A.id,input);};
 assert.equal((await call("race",A,"GET",raceAccount.id+"/inbox")).status,403);check("disconnect/reconnect while reading invalidates captured revision");
 const before=providerCalls.length;
 const many=await Promise.all(Array.from({length:15},()=>call("rate",A,"POST","test",input)));
 assert.equal(many.filter(x=>x.status===200).length,10);assert.equal(many.filter(x=>x.status===429).length,5);
 assert.equal(providerCalls.length-before,10);check("atomic rate cap across concurrent HTTP requests");
 await db.organizationMembership.updateMany({where:{organizationId:A.id,userId:users.owner.id},data:{status:"REVOKED"}});
 assert.equal((await call("owner",A,"GET",account.id+"/inbox")).status,403);check("revoked owner denied even with stored encrypted password");
 console.log("POSTGRES/Express/JWT groups:",count);
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{if(server)await new Promise(r=>server.close(r));await db.$disconnect();});
