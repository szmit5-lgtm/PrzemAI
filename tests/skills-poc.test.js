"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createSkillRegistry, catalog } = require("../lib/skills/skillRegistry");
const scope = {userId:"uA",organizationId:"orgA"};
const run = {key:"finance-summary",year:2026};
const make = (overrides = {}) => ({
 financialSources:{invoices:true,bank:true},
 invoiceTotals:[
  {month:"2026-03",currency:"PLN",direction:"OUTGOING",count:2,gross:"100.10",net:"80.10",vat:"20.00",missingGross:0,missingNet:0,missingVat:0},
  {month:"2026-04",currency:"EUR",direction:"INCOMING",count:1,gross:"-31.20",net:"-26.00",vat:"-5.20",missingGross:0,missingNet:0,missingVat:0},
  {month:"2026-05",currency:"PLN",direction:"INCOMING",count:1,gross:"0.00",net:"0.00",vat:"0.00",missingGross:1,missingNet:1,missingVat:1},
  {month:"2025-03",currency:"PLN",direction:"OUTGOING",count:1,gross:"34567.34"}],
 bankBalances:[{account:"secret account text",currency:"PLN",balance:"0.00",balanceDate:new Date("2026-05-01")}],
 invoices:[{invoice:"secret raw document"}], bankPeriods:[{secret:"hidden"}], ...overrides
});
function fixture(byOrg = {orgA:make(),orgB:make({invoiceTotals:[],bankBalances:[{currency:"EUR",balance:"982341.22",balanceDate:"2026-06-01"}]})}) {
 const calls = [];
 const sources = {
  async authorize(s) {
   calls.push(["auth",s]);
   const allowed = s.userId === "uA" && s.organizationId === "orgA" ||
       s.userId === "uB" && s.organizationId === "orgB";
   return allowed;
  },
  async load() { assert.fail("Legacy general agent source must not be used by the skill"); },
  async loadFinanceSummary(s, year) {calls.push(["load",s,year]);return byOrg[s.organizationId];},
  async authorizeFinanceSummary(s, data) {
   return this.authorize({...s,financialSources:data.financialSources});
  }
 };
 return {registry:createSkillRegistry({sources}),calls,sources};
}
test("static catalog exposes one read-only skill and is immutable",()=>{
 assert.equal(catalog.length,1); assert.equal(catalog[0].mode,"read-only");
 assert.throws(()=>catalog[0].key="other",TypeError);
});
test("sources, correction, missing values, zero and dated balances retained; no raw data",async()=>{
 const {registry,calls}=fixture();
 const r=await registry.run(scope,run);
 assert.equal(r.invoiceReport.rows.length,3);
 assert.equal(r.invoiceReport.rows[1].grossKnownSubtotal,"-31.20");
 assert.equal(r.invoiceReport.rows[2].grossKnownSubtotal,null);
 assert.equal(r.invoiceReport.rows[2].missingGross,1);
 assert.equal(r.bankReport.balances[0].balance,"0.00");
 assert.equal(r.bankReport.balances[0].balanceDate,"2026-05-01");
 assert.equal(r.invoiceReport.source,"KSeF spółki");
 assert.equal(r.bankReport.status,"stored-data");
 assert.doesNotMatch(JSON.stringify(r),/secret|34567|982341/);
 assert.equal(calls.length,3);
 assert.deepEqual(calls[1],["load",{...scope,agentKey:"financial"},2026]);
 assert.deepEqual(calls[2][1].financialSources,{invoices:true,bank:true});
});
test("private context denied before source access",async()=>{
 const {registry,calls}=fixture();
 await assert.rejects(registry.run({...scope,organizationId:null},run),{status:403});
 assert.equal(calls.length,0);
});
test("untrusted request may not override company/user, select arbitrary skill or inject a year",async()=>{
 const {registry,calls}=fixture();
 for(const request of [{...run,organizationId:"orgB"},{...run,userId:"uB"},{...run,key:"eval"},{...run,year:"2026;SELECT"},{...run,year:2019}])
  await assert.rejects(registry.run(scope,request),{status:400});
 assert.equal(calls.length,0);
});
test("foreign organization cannot be read, each company sees its own values",async()=>{
 const {registry,calls}=fixture();
 await assert.rejects(registry.run({...scope,organizationId:"orgB"},run),{status:403});
 assert.equal(calls.length,1);
 const r=await registry.run({userId:"uB",organizationId:"orgB"},run);
 assert.equal(r.bankReport.balances[0].balance,"982341.22");
 assert.equal(r.invoiceReport.status,"no-data");
});
test("no invoice rights: even accidentally supplied invoice rows omitted",async()=>{
 const {registry}=fixture({orgA:make({financialSources:{invoices:false,bank:true}})});
 const r=await registry.run(scope,run);
 assert.equal(r.invoiceReport.status,"unavailable");
 assert.deepEqual(r.invoiceReport.rows,[]);
 assert.equal(r.invoiceReport.source,null);
});
test("bank source unavailable: even accidentally supplied bank rows omitted",async()=>{
 const {registry}=fixture({orgA:make({financialSources:{invoices:true,bank:false}})});
 const r=await registry.run(scope,run);
 assert.equal(r.bankReport.status,"unavailable-or-no-data");
 assert.deepEqual(r.bankReport.balances,[]);
});
test("accounts without known balance/date are not described as stored bank balances",async()=>{
 const {registry}=fixture({orgA:make({bankBalances:[{currency:"PLN",balance:null,balanceDate:null}]})});
 const r=await registry.run(scope,run);
 assert.equal(r.bankReport.status,"unavailable-or-no-data");
 assert.equal(r.bankReport.balances[0].balance,null);
});
test("lost permission between load and output: deny and never return report",async()=>{
 const {registry,sources}=fixture(); let n=0;
 sources.authorize=async()=> ++n===1;
 await assert.rejects(registry.run(scope,run),{status:403});
});
test("null/invalid source fails closed; errors never expose upstream data",async()=>{
 for(const data of [null,{}, {financialSources:{invoices:"true",bank:false}}]) {
  const {registry}=fixture({orgA:data});
  await assert.rejects(registry.run(scope,run),{status:403,message:"Raport niedostępny w tym zakresie."});
 }
 const {registry,sources}=fixture();
 sources.loadFinanceSummary=async()=>{throw new Error("SQL secret")};
 await assert.rejects(registry.run(scope,run),{status:503,message:"Źródło danych raportu chwilowo niedostępne."});
});
test("response is bounded; truncation is disclosed",async()=>{
 const {registry}=fixture({orgA:make({invoiceTotals:Array(301).fill(make().invoiceTotals[0]),bankBalances:Array(101).fill(make().bankBalances[0])})});
 const r=await registry.run(scope,run);
 assert.equal(r.invoiceReport.rows.length,300);
 assert.equal(r.invoiceReport.limited,true);
 assert.equal(r.bankReport.balances.length,100);
 assert.equal(r.bankReport.limited,true);
});
