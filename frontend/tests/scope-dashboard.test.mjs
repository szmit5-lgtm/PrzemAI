import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("../src/app/page.js",import.meta.url),"utf8");
test("dashboard never requests executive briefing, agents or personal task badge in either mode",()=>{
 assert.doesNotMatch(source,/\bgetExecutiveDashboard\b|\bgetAgents\b|summary\.openTasks|summary\.overdueTasks|AgentTile|Włączeni agenci/);
 assert.match(source,/<UserMenu showTasks=\{false\} selectedCompany=""/);
 assert.match(source,/<UserMenu showTasks=\{false\} selectedCompany=\{scopedId\}/);
 assert.match(source,/Agenci · brak danych spółki/);
 assert.match(source,/const taskHref=companyHref\+"#company-workspace-tabs"/);
 assert.doesNotMatch(source,/href="\/tasks"/);
 assert.match(source,/const switchMode=mode=>/);
 if(source.includes("function SimpleCompanyNavigation")){
  const nav=source.slice(source.indexOf("function SimpleCompanyNavigation"),source.indexOf("export default function HomePage"));
  for(const name of ["Dzisiaj","Asystent","Projekty","Finanse","Komunikacja","Więcej"])assert.match(nav,new RegExp(name));
  assert.match(nav,/grid-cols-6/);
  assert.match(source,/DashboardModeSwitch simpleMode=\{simpleMode\} switchMode=\{switchMode\}/);
 }
});
function controlled(){
 const calls=[],writes={finance:[],report:[]},responses=[];
 const start=source.indexOf(" useEffect(()=>{\n  if(!scopedId){setCompanyFinance");
 const end=source.indexOf(" const selectPrimaryCompany=",start);
 const text=source.slice(start,end);
 assert.match(text,/\},\[scopedId,refresh\]\);/);
 const context=Function("scopedId","refresh","simpleMode","useEffect","setCompanyFinance","setCompanyReport","getOrganizationFinanceAnnualReport","getOrganizationFinanceSummary",text);
 const request=(kind,id)=>{calls.push({kind,id});return new Promise((resolve,reject)=>responses.push({kind,id,resolve,reject}));};
 function run(id,revision,mode){let cleanup;context(id,revision,mode,fn=>cleanup=fn(),v=>writes.finance.push(v),v=>writes.report.push(v),id=>request("report",id),id=>request("finance",id));return cleanup;}
 return {calls,writes,responses,run};
}
test("actual scoped effect personal/A/B and mode changes cannot initiate legacy calls; late A ignored",async()=>{
 const t=controlled();
 t.run("",0,false);
 assert.equal(t.calls.length,0);
 const stopA=t.run("synthetic-A",1,false);
 stopA();
 t.run("synthetic-B",2,true);
 assert.deepEqual(t.calls,[{kind:"report",id:"synthetic-A"},{kind:"finance",id:"synthetic-A"},{kind:"report",id:"synthetic-B"},{kind:"finance",id:"synthetic-B"}]);
 for(const r of t.responses)r.resolve({data:{synthetic:r.id}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(t.writes.finance.at(-1),{organizationId:"synthetic-B",revision:2,data:{synthetic:"synthetic-B"}});
 assert.deepEqual(t.writes.report.at(-1),{organizationId:"synthetic-B",revision:2,data:{synthetic:"synthetic-B"}});
 assert.equal([...t.writes.finance,...t.writes.report].some(v=>v?.organizationId==="synthetic-A"),false);
 assert.match(source,/companyFinanceState\?\.organizationId===scopedId&&companyFinanceState.revision===refresh/);
 assert.match(source,/companyReportState\?\.organizationId===scopedId&&companyReportState.revision===refresh/);
});
test("failed company finance/report requests produce scoped nulls, never personal fallback",async()=>{
 const t=controlled();t.run("synthetic-A",3,false);
 for(const r of t.responses)r.reject(Object.assign(Error("fixture unauthorized"),{status:403}));
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(t.writes.finance.at(-1),{organizationId:"synthetic-A",revision:3,data:null,error:"Nie można pobrać KSeF."});
 assert.deepEqual(t.writes.report.at(-1),{organizationId:"synthetic-A",revision:3,data:null});
});
