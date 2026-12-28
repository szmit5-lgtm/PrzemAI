"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const http=require("node:http");
const fs=require("node:fs");
const path=require("node:path");
const Module=require("node:module");
const {createSkillRegistry}=require("../lib/skills/skillRegistry");
const {registerFinanceSkillRoute}=require("../api/routes/financeSkillRoute");
const baseline=path.resolve(__dirname,"../api");
const day = x => new Date(x+"T00:00:00Z");
const member=(userId, organizationId, role, financeAccess)=>({id:userId+organizationId,userId,organizationId,role,financeAccess,status:"ACTIVE",organization:{status:"ACTIVE"}});
function matches(row, where) {
 return Object.entries(where||{}).every(([k,v])=>{
  if(k==="AND")return v.every(w=>matches(row,w));
  if(k==="OR")return v.some(w=>matches(row,w));
  if(v && typeof v==="object"&&!Array.isArray(v)&&!(v instanceof Date)){
   if("in" in v)return v.in.includes(row[k]);
   if("gte" in v || "lt" in v)return (!("gte" in v)||row[k]>=v.gte)&&(!("lt" in v)||row[k]<v.lt);
   if("not" in v)return row[k]!==v.not;
   return matches(row[k]||{},v);
  }
  return row[k]===v;
 });
}
function fixture(){
 const state={members:[member("uA","orgA","OWNER",true),member("uB","orgB","OWNER",true),member("uM","orgA","MEMBER",true),member("uL","orgA","MEMBER",false)],revoke:false,replaceLink:false,reads:[]};
 const links=[{id:"linkA",organizationId:"orgA",ownerUserId:"uA",nip:"1111111111"},{id:"linkB",organizationId:"orgB",ownerUserId:"uB",nip:"2222222222"}];
 const docs=[
  {id:"a1",userId:"uA",source:"KSEF",buyerNip:"1111111111",issueDate:day("2026-03-01"),direction:"OUTGOING",currency:"PLN",netAmount:"100.00",grossAmount:"123.00",vatAmount:"23.00",invoiceNumber:"raw A"},
  {id:"a2",userId:"uA",source:"KSEF",sellerNip:"1111111111",issueDate:day("2026-04-01"),direction:"INCOMING",currency:"PLN",netAmount:"-50.00",grossAmount:"-61.50",vatAmount:"-11.50",invoiceNumber:"raw A2"},
  {id:"a3",userId:"uA",source:"KSEF",buyerNip:"1111111111",issueDate:day("2025-03-01"),direction:"OUTGOING",currency:"PLN",netAmount:"90000.00",grossAmount:"90000.00",vatAmount:"0.00"},
  {id:"b1",userId:"uB",source:"KSEF",buyerNip:"2222222222",issueDate:day("2026-03-01"),direction:"OUTGOING",currency:"EUR",netAmount:"999999.00",grossAmount:"999999.00",vatAmount:"0.00"}
 ];
 const statements=[{organizationId:"orgA",bankAccountId:"accA",periodEnd:day("2026-05-01"),closingBalance:"0.00",importedAt:day("2026-05-02")},{organizationId:"orgB",bankAccountId:"accB",periodEnd:day("2026-05-01"),closingBalance:"999999.90",importedAt:day("2026-05-02")}];
 const accounts=[{organizationId:"orgA",id:"accA",iban:"TEST1111",label:"raw account A",accountType:"CURRENT",currency:"PLN",statements:statements.filter(s=>s.organizationId==="orgA")},{organizationId:"orgB",id:"accB",iban:"TEST2222",label:"raw account B",accountType:"CURRENT",currency:"EUR",statements:statements.filter(s=>s.organizationId==="orgB")}];
 const query=(table, rows, where)=>{state.reads.push({table,where});return rows.filter(r=>matches(r,where))};
 const db={
   organizationMembership:{findFirst:async({where})=>query("membership",state.members,where)[0]||null},
   organizationFinanceLink:{findUnique:async({where})=>query("financeLink",links,where)[0]||null},
   financialDocument:{
     groupBy:async({where})=>{
       const rows=query("invoiceGroups",docs,where).map(r=>({...r,_sum:{netAmount:r.netAmount,grossAmount:r.grossAmount,vatAmount:r.vatAmount},_count:{_all:1,netAmount:1,grossAmount:1,vatAmount:1}}));
       if(state.replaceLink) links[0]={...links[0],id:"new-link",nip:"3333333333"};
       return rows;
     },
     findMany:async()=>assert.fail("Skill must not read raw invoices")
   },
   bankAccount:{findMany:async({where})=>{
     const rows=query("accounts",accounts,where);
     if(state.revoke) state.members=state.members.map(m=>m.userId==="uM"?{...m,financeAccess:false}:m);
     return rows;
   }},
   bankStatement:{findMany:async()=>assert.fail("Skill must not read statement history")},
   bankTransaction:{findMany:async()=>assert.fail("Skill must not read bank transactions")}
 };
 const cache = new Map();
 const builtins = new Set(["node:crypto","node:dns/promises"]);
 function source(file) {
   const resolved=path.join(baseline,file);
   if(cache.has(resolved))return cache.get(resolved).exports;
   const mod=new Module(resolved,module);
   cache.set(resolved,mod);
   mod.require=function(spec){
     if(spec==="../../lib/prisma")return db;
     if(builtins.has(spec))return require(spec);
     // No third-party deps are installed in the offline test machine.
     // Use actual verifyToken middleware, with JWT verifier test double.
     if(spec==="jsonwebtoken")return {verify(token){
       const identities={"valid-A":"uA","valid-B":"uB","valid-M":"uM","valid-L":"uL"};
       if(!identities[token])throw new Error("invalid");
       return {id:identities[token]};
     }};
     // The unused document/investment code must not execute.
     if(spec==="./OrganizationInvestmentService")return {OrganizationInvestmentService:class {},visibleInvestmentWhere(){throw Error("unexpected");}};
     if(spec==="./InvestmentContextService")return {normalize(){throw Error("unexpected");}};
     if(spec==="./ChatAttachmentService")return {extractAttachment(){throw Error("unexpected");}};
     if(spec==="../../lib/aiContext")return {redactText:value=>value||"",documentReport(){throw Error("unexpected");}};
     if(spec.startsWith("./"))return source(path.relative(baseline,path.resolve(path.dirname(resolved),spec+".js")));
     throw Error("Unexpected dependency "+spec);
   };
   mod._compile(fs.readFileSync(resolved,"utf8"),resolved);
   return mod.exports;
 }
 const Sources=source("services/GeneralAgentSources.js");
 const verifyToken=source("middleware/verifyToken.js");
 const registry=createSkillRegistry({sources:new Sources(db)});
 let chain;
 registerFinanceSkillRoute({get(pattern,...handlers){
   assert.equal(pattern,"/:id/skills/finance-summary/:year");
   chain=handlers;
 }},verifyToken,registry);
 const server=http.createServer((request,response)=>{
   const u=new URL(request.url,"http://127.0.0.1");
   const m=/^\/api\/organizations\/([^/]+)\/skills\/finance-summary\/([^/]+)$/.exec(u.pathname);
   if(!m || request.method!=="GET") {response.statusCode=404;response.end();return;}
   request.params={id:decodeURIComponent(m[1]),year:decodeURIComponent(m[2])};
   request.query=Object.fromEntries(u.searchParams);
   const res={
     set(k,v){response.setHeader(k,v);return this;},
     status(n){response.statusCode=n;return this;},
     json(data){response.setHeader("Content-Type","application/json");response.end(JSON.stringify(data));return this;}
   };
   let i=0;
   const next=()=>{Promise.resolve(chain[i++](request,res,next)).catch(()=>{response.statusCode=500;response.end();});};
   next();
 });
 return {state,server};
}
async function withFixture(fn){
 const {server,state}=fixture();
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const base="http://127.0.0.1:"+server.address().port;
 const get=async(org="orgA",year="2026",token="valid-A",query="")=>{
   const url=base+"/api/organizations/"+org+"/skills/finance-summary/"+year+query;
   const r=await fetch(url,{headers:token?{authorization:"Bearer "+token}:{}});
   return {status:r.status,cache:r.headers.get("cache-control"),body:await r.json()};
 };
 try {await fn(get,state);} finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
test("HTTP auth missing/invalid: no database reads; all replies no-store",()=>withFixture(async(get,s)=>{
 for(const token of ["","invalid"]) {const r=await get("orgA","2026",token); assert.equal(r.status,401);assert.equal(r.cache,"private, no-store");}
 assert.equal(s.reads.length,0);
}));
test("HTTP real source + synthetic database: monthly KSeF, correction and dated zero bank balance",()=>withFixture(async(get,s)=>{
 const r=await get();
 assert.equal(r.status,200);assert.equal(r.cache,"private, no-store");
 assert.equal(r.body.data.invoiceReport.rows[0].grossKnownSubtotal,"123.00");
 assert.equal(r.body.data.invoiceReport.rows[1].grossKnownSubtotal,"-61.50");
 assert.equal(r.body.data.bankReport.balances[0].balance,"0.00");
 assert.equal(r.body.data.bankReport.balances[0].balanceDate,"2026-05-01");
 assert.doesNotMatch(JSON.stringify(r.body),/raw|90000|999999|TEST1111/);
 for(const read of s.reads.filter(r=>["accounts","statements","transactions"].includes(r.table))) assert.equal(read.where.organizationId,"orgA");
 assert.equal(s.reads.filter(r=>r.table==="invoiceGroups").length,1);
 assert.equal(s.reads.filter(r=>r.table==="accounts").length,1);
 const read=s.reads.find(r=>r.table==="invoiceGroups");
 assert.equal(read.where.AND[0].userId,"uA");assert.equal(read.where.AND[0].OR[0].buyerNip,"1111111111");
}));
test("HTTP cross-company denied before business reads; other owner sees only their data",()=>withFixture(async(get,s)=>{
 const r=await get("orgB","2026","valid-A");assert.equal(r.status,403);
 assert.equal(s.reads.every(r=>r.table==="membership"),true);
 const b=await get("orgB","2026","valid-B");assert.equal(b.status,200);
 assert.equal(b.body.data.bankReport.balances[0].balance,"999999.90");
 assert.equal(b.body.data.invoiceReport.rows[0].currency,"EUR");
}));
test("HTTP private/invalid year/body-scope substitution query denied without data reads",()=>withFixture(async(get,s)=>{
 for(const args of [["personal"],["orgA","2019"],["orgA","2026","valid-A","?organizationId=orgB"],["orgA","2026","valid-A","?userId=uB"]]){
  const r=await get(...args);assert.equal(r.status,400);
 }
 assert.equal(s.reads.length,0);
}));
test("HTTP membership alone not enough; explicit finance grant required; revocation immediately blocks retry",()=>withFixture(async(get,s)=>{
 let r=await get("orgA","2026","valid-L");assert.equal(r.status,403);
 r=await get("orgA","2026","valid-M");assert.equal(r.status,200);
 r=await get("orgA","2026","valid-M");assert.equal(r.status,200); // retry, no writes/caching
 s.revoke=true; r=await get("orgA","2026","valid-M");assert.equal(r.status,403);
 assert.deepEqual(Object.keys(r.body).sort(),["error","success"]);
 r=await get("orgA","2026","valid-M");assert.equal(r.status,403);
}));

test("HTTP finance link replaced during aggregate: deny old data even when membership remains valid",()=>withFixture(async(get,s)=>{
 s.replaceLink=true;
 const r=await get("orgA","2026","valid-M");
 assert.equal(r.status,403);
 assert.deepEqual(Object.keys(r.body).sort(),["error","success"]);
 assert.doesNotMatch(JSON.stringify(r.body),/123|1111111111|new-link/);
 assert.equal(s.reads.filter(r=>r.table==="invoiceGroups").length,1);
}));
