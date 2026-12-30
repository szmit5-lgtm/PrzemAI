import test from "node:test";
import assert from "node:assert/strict";
import {companyIdFromPath, companyNavDestination, activeCompanyForId, readCompanySelection, readSetupSelection, rememberCompanySelection} from "../src/lib/companyNavigation.mjs";
const companies=[{id:"A",status:"ACTIVE",role:"OWNER"},{id:"B",status:"ACTIVE",role:"ADMIN"},{id:"C",status:"DISABLED",role:"OWNER"}];
const storage=()=>{const values=new Map();return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};};
test("company ID is recognized on all nested routes, never on shared setup or bank comparison",()=>{
 for(const id of ["A","B"])for(const sub of ["","/finance","/finance/reports","/investments/fixture","/sales","/bank/reports","/documents","/communication"])
  assert.equal(companyIdFromPath("/company/"+id+sub),id);
 for(const path of ["/","/finance","/company/setup","/company/bank/compare","/company/%E0%A4%A","/company/%2F"])
  assert.equal(companyIdFromPath(path),"");
});
test("selection synchronizes both historic keys, explicit personal clears both",()=>{
 const s=storage();s.setItem("przemai-active-organization","A");
 assert.equal(readCompanySelection(s),"A");
 rememberCompanySelection(s,"B");assert.equal(readCompanySelection(s),"B");assert.equal(s.getItem("przemai-active-organization"),"B");
 assert.equal(readSetupSelection("?firma=A",s),"A");
 assert.equal(readSetupSelection("?firma=",s),"");
 rememberCompanySelection(s,"");assert.equal(readCompanySelection(s),"");
});
test("Dekonica and Deherus stay in matching company routes across requested modules",()=>{
 for(const {id,role} of companies.slice(0,2)){
  assert.equal(companyNavDestination("/finance",id,role),"/company/"+id+"/finance");
  assert.equal(companyNavDestination("/communication",id,role),"/company/"+id+"/communication");
  assert.equal(companyNavDestination("/agents/sales",id,role),"/company/"+id+"/sales");
  assert.equal(companyNavDestination("/company/setup",id,role),"/company/setup?firma="+id);
  assert.equal(companyNavDestination("/chat",id,role),"/chat?firma="+id);
  assert.equal(companyNavDestination("/document",id,role),"/company/"+id+"/documents");
  assert.equal(companyNavDestination("/tasks",id,role),"/company/"+id+"#company-workspace-tabs");
  for(const href of ["/history","/memory","/meeting"]) assert.equal(companyNavDestination(href,id,role),null);
 }
});
test("unknown/revoked company cannot become active; personal links remain personal",()=>{
 for(const id of ["C","missing",""])assert.equal(activeCompanyForId(companies,id),null);
 assert.equal(activeCompanyForId(companies,"B").role,"ADMIN");
 assert.equal(companyNavDestination("/document","B","MEMBER"),null);
 assert.equal(companyNavDestination("/finance","","OWNER"),"/finance");
 assert.equal(companyNavDestination("/agents/sales","","OWNER"),"/agents/sales");
});
