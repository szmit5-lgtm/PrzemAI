"use strict";
// Reproducible, real Express/JWT/Prisma/PostgreSQL test. Only use a fresh local fixture.
const assert=require("node:assert/strict");
const {randomUUID,randomBytes}=require("node:crypto");
const {once}=require("node:events");
const url=new URL(process.env.DATABASE_URL||"invalid:");
assert.equal(process.env.PRZEMAI_DISPOSABLE_FINANCE_SKILL,"1");
assert.equal(url.protocol,"postgresql:");
assert.equal(url.hostname,"127.0.0.1");
assert.match(url.pathname,/^\/przemai_skill_e2e_[a-z0-9_]+$/);
assert.equal(url.username,"fixture");
assert.ok(url.port);
assert.equal(url.search,"");
assert.equal(url.hash,"");
process.env.NODE_ENV="test";
process.env.JWT_SECRET=randomBytes(32).toString("hex");
process.env.OPENAI_API_KEY="";
process.env.OPENAI_DAILY_REQUEST_LIMIT="0";
process.env.OPENAI_MONTHLY_BUDGET_PLN="0";
const express=require("express"),jwt=require("jsonwebtoken");
const {PrismaClient}=require("@prisma/client");
const globalDb=require("../lib/prisma");
const GeneralAgentSources=require("../api/services/GeneralAgentSources");
const verifyToken=require("../api/middleware/verifyToken");
const {createSkillRegistry}=require("../lib/skills/skillRegistry");
const {registerFinanceSkillRoute}=require("../api/routes/financeSkillRoute");
const control=new PrismaClient();
const sourcePrisma=new PrismaClient({log:[{emit:"event",level:"query"}]});
const sqls=[];
sourcePrisma.$on("query",event=>sqls.push(event.query));
const day=s=>new Date(s+"T00:00:00.000Z");
const reads=[];
let hook=null;
let passed=0;

const db=sourcePrisma.$extends({query:{$allModels:{$allOperations:async ({model,operation,args,query})=>{
 const allowed={
  OrganizationMembership:["findFirst"],OrganizationFinanceLink:["findUnique"],
  FinancialDocument:["groupBy"],BankAccount:["findMany"]
 };
 assert.ok(allowed[model]?.includes(operation),"Unexpected read or write: "+model+"."+operation);
 reads.push({model,operation});
 if(model==="BankAccount") {
  assert.ok(args.where.organizationId);
  assert.equal(args.select.statements.take,1);
 }
 const result=await query(args);
 // Deterministic interleaving: the real aggregate has executed against the local DB.
 if(model==="FinancialDocument"&&hook){const f=hook;hook=null;await f();}
 return result;
}}}});

async function main(){
 const suffix=randomUUID();
 const user=label=>control.user.create({data:{email:label+"-"+suffix+"@example.test",password:"synthetic"}});
 const ownerA=await user("ownerA"),ownerB=await user("ownerB"),member=await user("member"),viewer=await user("viewer"),outside=await user("outside");
 const company=async (label,owner,extra=[])=>control.organization.create({data:{
  name:label,slug:label+"-"+suffix,memberships:{create:[{userId:owner.id,role:"OWNER"},...extra]}
 }});
 const a=await company("fixture-A",ownerA,[{userId:member.id,role:"MEMBER",financeAccess:true},{userId:viewer.id,role:"ADMIN"}]);
 const b=await company("fixture-B",ownerB);
 const empty=await company("fixture-empty",ownerA);
 const linkA=await control.organizationFinanceLink.create({data:{organizationId:a.id,ownerUserId:ownerA.id,nip:"1111111111"}});
 await control.organizationFinanceLink.create({data:{organizationId:b.id,ownerUserId:ownerB.id,nip:"2222222222"}});
 const docs=[
  {userId:ownerA.id,source:"KSEF",buyerNip:"1111111111",issueDate:day("2026-03-01"),direction:"OUTGOING",currency:"PLN",netAmount:"100.00",vatAmount:"23.00",grossAmount:"123.00",invoiceNumber:"raw-A"},
  {userId:ownerA.id,source:"KSEF",buyerNip:"1111111111",issueDate:day("2026-03-10"),direction:"OUTGOING",currency:"PLN",grossAmount:null,invoiceNumber:"raw-missing"},
  {userId:ownerA.id,source:"KSEF",sellerNip:"1111111111",issueDate:day("2026-04-01"),direction:"INCOMING",currency:"EUR",grossAmount:"-61.50",invoiceNumber:"raw-correction"},
  {userId:ownerA.id,source:"KSEF",buyerNip:"1111111111",issueDate:day("2026-05-01"),direction:"OUTGOING",currency:"PLN",grossAmount:null},
  {userId:ownerA.id,source:"KSEF",buyerNip:"1111111111",issueDate:day("2025-03-01"),grossAmount:"900000.00",direction:"OUTGOING"},
  {userId:ownerB.id,source:"KSEF",buyerNip:"1111111111",issueDate:day("2026-03-01"),grossAmount:"777777.00",direction:"OUTGOING"},
  {userId:ownerA.id,source:"KSEF",buyerNip:"9999999999",issueDate:day("2026-03-01"),grossAmount:"888888.00",direction:"OUTGOING"},
  {userId:ownerA.id,source:"MANUAL",buyerNip:"1111111111",issueDate:day("2026-03-01"),grossAmount:"666666.00",direction:"OUTGOING"},
  {userId:ownerB.id,source:"KSEF",buyerNip:"2222222222",issueDate:day("2026-03-01"),grossAmount:"555555.00",direction:"OUTGOING",currency:"EUR"}
 ];
 await control.financialDocument.createMany({data:docs});
 const acctA=await control.bankAccount.create({data:{organizationId:a.id,iban:"SYNTHETIC_ACCT_A_1111",label:"raw-account-A",currency:"PLN"}});
 await control.bankAccount.create({data:{organizationId:a.id,iban:"SYNTHETIC_ACCT_MISSING",label:"raw-account-missing",currency:"EUR"}});
 const acctB=await control.bankAccount.create({data:{organizationId:b.id,iban:"SYNTHETIC_ACCT_B_2222",label:"raw-account-B",currency:"EUR"}});
 const statement=(org,acct,owner,number,date,balance)=>control.bankStatement.create({data:{
  organizationId:org.id,bankAccountId:acct.id,statementNumber:number,sourceHash:randomUUID(),
  periodEnd:day(date),closingBalance:balance,importedByUserId:owner.id
 }});
 await statement(a,acctA,ownerA,"old","2026-04-30","87500");
 await statement(a,acctA,ownerA,"new","2026-05-01","0");
 await statement(b,acctB,ownerB,"b","2026-06-01","444444.90");
 const app=express(),router=express.Router();
 const sources=new GeneralAgentSources(db);
 const registry=createSkillRegistry({sources});
 registerFinanceSkillRoute(router,verifyToken,registry);
 app.use("/api/organizations",router);
 const server=app.listen(0,"127.0.0.1");
 await once(server,"listening");
 const base="http://127.0.0.1:"+server.address().port+"/api/organizations/";
 const get=async(org,year="2026",actor=ownerA,query="",badToken=false)=>{
  const response=await fetch(base+encodeURIComponent(org)+"/skills/finance-summary/"+year+query,{headers:actor?{
   Authorization:"Bearer "+(badToken?"bad":jwt.sign({id:actor.id},process.env.JWT_SECRET,{expiresIn:"5m"}))
  }:{}});
  return {status:response.status,cache:response.headers.get("cache-control"),data:await response.json()};
 };
 const deny=async(org,actor,status,query="",year="2026",bad=false)=>{
  const r=await get(org,year,actor,query,bad);
  assert.equal(r.status,status);
  assert.equal(r.cache,"private, no-store");
  assert.equal(r.data.success,false);
  assert.equal(r.data.data,undefined);
  passed++;
 };
 async function snapshot(){
  return {
   docs:await control.financialDocument.findMany({where:{userId:{in:[ownerA.id,ownerB.id]}},orderBy:{id:"asc"}}),
   accounts:await control.bankAccount.findMany({where:{organizationId:{in:[a.id,b.id,empty.id]}},orderBy:{id:"asc"}}),
   statements:await control.bankStatement.findMany({where:{organizationId:{in:[a.id,b.id,empty.id]}},orderBy:{id:"asc"}}),
   tasks:await control.task.count(), memories:await control.memory.count(), conversations:await control.chatConversation.count()
  };
 }
 try{
  const before=await snapshot();
  const start=reads.length;
  await deny(a.id,null,401);
  await deny(a.id,ownerA,401,"","2026",true);
  await deny("personal",ownerA,400);
  await deny("a".repeat(129),ownerA,400);
  await deny(a.id,ownerA,400,"?organizationId="+b.id);
  await deny(a.id,ownerA,400,"?userId="+ownerB.id);
  await deny(a.id,ownerA,400,"","2019");
  assert.equal(reads.length,start);passed++;
  const response=await get(a.id);
  assert.equal(response.status,200);assert.equal(response.cache,"private, no-store");
  const report=response.data.data;
  assert.equal(report.organizationId,a.id);
  const march=report.invoiceReport.rows.find(r=>r.month==="2026-03");
  assert.deepEqual([march.count,march.missingGross,march.grossKnownSubtotal],[2,1,"123.00"]);
  assert.equal(report.invoiceReport.rows.find(r=>r.month==="2026-04").grossKnownSubtotal,"-61.50");
  assert.equal(report.invoiceReport.rows.find(r=>r.month==="2026-05").grossKnownSubtotal,null);
  const bank=report.bankReport.balances.find(r=>r.currency==="PLN");
  assert.equal(bank.balance,"0");assert.equal(bank.balanceDate,"2026-05-01");
  assert.equal(report.bankReport.balances.find(r=>r.currency==="EUR").balance,null);
  assert.doesNotMatch(JSON.stringify(report),/raw-|1111111111|SYNTHETIC|900000|777777|888888|666666|555555|444444|87500/);
  assert.equal(reads.filter(r=>r.model==="FinancialDocument").length,1);
  assert.equal(reads.filter(r=>r.model==="BankAccount").length,1);
  passed++;
  const bReport=(await get(b.id,"2026",ownerB)).data.data;
  assert.equal(bReport.invoiceReport.rows[0].grossKnownSubtotal,"555555.00");
  assert.equal(bReport.bankReport.balances[0].balance,"444444.9");
  assert.doesNotMatch(JSON.stringify(bReport),/123.00|raw-|1111111111/);
  passed++;
  const priorReads=reads.length;
  await deny(b.id,ownerA,403);
  await deny(a.id,outside,403);
  await deny(a.id,viewer,403);
  assert.ok(reads.slice(priorReads).every(r=>["OrganizationMembership","OrganizationFinanceLink"].includes(r.model)));
  passed++;
  const noData=(await get(empty.id)).data.data;
  assert.equal(noData.invoiceReport.status,"unavailable");
  assert.deepEqual(noData.invoiceReport.rows,[]);
  assert.equal(noData.bankReport.status,"unavailable-or-no-data");
  assert.equal(noData.bankReport.source,null);
  passed++;
  const memberReport=await get(a.id,"2026",member);
  assert.equal(memberReport.status,200);passed++;
  hook=()=>control.organizationMembership.update({where:{organizationId_userId:{organizationId:a.id,userId:member.id}},data:{financeAccess:false}});
  await deny(a.id,member,403);
  await deny(a.id,member,403);
  await control.organizationMembership.update({where:{organizationId_userId:{organizationId:a.id,userId:member.id}},data:{financeAccess:true}});
  hook=()=>control.organizationFinanceLink.update({where:{id:linkA.id},data:{nip:"3333333333"}});
  await deny(a.id,member,403);
  await control.organizationFinanceLink.update({where:{id:linkA.id},data:{nip:"1111111111"}});
  assert.equal((await get(a.id,"2026",member)).status,200);passed++;
  assert.deepEqual(await snapshot(),before);
  // All executed SQL on the skill connection is read-only. Hook writes use independent fixture client.
  assert.ok(sqls.length>0);
  assert.ok(sqls.every(sql=>/^\s*(SELECT|BEGIN|COMMIT|ROLLBACK|SET)\b/i.test(sql)), "Unexpected write SQL");
  assert.ok(!sqls.some(sql=>/"BankTransaction"/.test(sql)), "Unnecessary bank transaction read");
  passed++;
  console.log("Finance Skill real PostgreSQL + Express/JWT/Prisma:",passed,"assertion groups passed;",
   reads.length,"observed model reads,",sqls.length,"SQL statements; no skill writes or paid AI calls.");
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
 await Promise.all([control.$disconnect(),sourcePrisma.$disconnect(),globalDb.$disconnect()]);
});
