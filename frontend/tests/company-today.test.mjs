import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {canReadCompanyToday,companyToday} from "../src/lib/companyToday.mjs";
const org={id:"synthetic-A",status:"ACTIVE",role:"OWNER"};
const task=(id,patch={})=>({id,title:"Test "+id,metadata:{organizationId:org.id},status:"TODO",priority:"MEDIUM",dueDate:null,...patch});
const payload=(tasks,company=org)=>({scope:"ORGANIZATION_ONLY",company,tasks});
const now=new Date("2026-12-28T23:10:00Z");
const due=day=>"2026-12-"+day+"T12:00:00.000Z";
test("Warsaw day, rank, top 3, completed excluded, no inferred deadlines",()=>{
 const data=payload([task("late",{dueDate:due(28)}),task("today",{dueDate:due(29)}),task("urgent",{priority:"URGENT"}),
 task("high",{priority:"HIGH"}),task("near",{dueDate:due(30)}),task("done",{status:"DONE",dueDate:due(27)}),task("ordinary")]);
 assert.deepEqual(companyToday(org,data,now),{items:[
 {id:"late",title:"Test late",due:"2026-12-28",label:"Po terminie"},
 {id:"today",title:"Test today",due:"2026-12-29",label:"Dzisiaj"},
 {id:"urgent",title:"Test urgent",due:null,label:"Pilne"}],incomplete:false});
 assert.equal(companyToday(org,data,new Date("2026-12-28T22:59:59Z")).items[0].label,"Dzisiaj");
});
test("DST dates and near deadlines use Warsaw civil days, not duration",()=>{
 const date=new Date("2026-03-28T23:30:00Z");
 const data=payload([task("dst",{dueDate:"2026-03-29T12:00:00.000Z"}),task("seven",{dueDate:"2026-04-05T12:00:00.000Z"}),task("eight",{dueDate:"2026-04-06T12:00:00.000Z"})]);
 assert.deepEqual(companyToday(org,data,date).items.map(x=>[x.id,x.label]),[["dst","Dzisiaj"],["seven","Najbliższe 7 dni"]]);
});
test("roles, scope, personal and other company fail closed; admin explicitly allowed",()=>{
 assert.equal(canReadCompanyToday(null),false);
 for(const role of ["MEMBER","NONE","UNKNOWN"])assert.equal(companyToday({...org,role},payload([],{...org,role}),now),null);
 assert.equal(companyToday({...org,status:"INACTIVE"},payload([]),now),null);
 assert.equal(companyToday(org,{...payload([]),scope:"PERSONAL"},now),null);
 assert.equal(companyToday(org,payload([],{...org,id:"synthetic-B"}),now),null);
 assert.equal(companyToday(org,payload([],{...org,role:"MEMBER"}),now),null);
 assert.equal(companyToday({...org,role:"ADMIN"},payload([],{...org,role:"ADMIN"}),now).items.length,0);
});
test("unknown, foreign, investment, duplicate and malformed records never claim completion",()=>{
 const data=payload([task("foreign",{metadata:{organizationId:"synthetic-B"},priority:"URGENT"}),
 task("investment",{investmentId:"project-a",priority:"URGENT"}),task("duplicate",{priority:"URGENT"}),task("duplicate",{priority:"HIGH"}),
 task("badDate",{dueDate:"2026-02-31T12:00:00.000Z"}),task("badPriority",{priority:"XX"}),task("badStatus",{status:"ERROR"}),
 task("real",{priority:"HIGH"}),task("near",{dueDate:due(30)})]);
 assert.deepEqual(companyToday(org,data,now),{items:[{id:"real",title:"Test real",due:null,label:"Wysoki priorytet"},{id:"near",title:"Test near",due:"2026-12-30",label:"Najbliższe 7 dni"}],incomplete:true});
 assert.deepEqual(companyToday(org,payload([]),now),{items:[],incomplete:false});
 assert.equal(companyToday(org,payload(Array.from({length:150},(_,i)=>task(String(i)))),now).incomplete,true);
});
test("company-only keyed mount follows existing Dzisiaj link, no extra personal call or write",()=>{
 const page=readFileSync(new URL("../src/app/page.js",import.meta.url),"utf8");
 const component=readFileSync(new URL("../src/app/components/CompanyToday.js",import.meta.url),"utf8");
 const personal=page.slice(page.indexOf("if(!scopedId)return <main"),page.indexOf(' return <main className="min-h-screen min-w-0'));
 assert.doesNotMatch(personal,/CompanyToday|getOrganizationWorkspace\(/);
 assert.match(page,/href="#dashboard-company-today"[^>]*><CalendarDays/);
 assert.match(page,/CompanyToday key=\{JSON.stringify\(\[scopedId,selectedOrg.role,selectedOrg.status,refresh\]\)\}/);
 assert.match(component,/if\(!allowed\)return;[\s\S]*getOrganizationWorkspace\(organizationId\)/);
 assert.match(component,/if\(!active\)return/);
 assert.match(component,/state\?\.organizationId===organizationId&&state.role===role/);
 assert.doesNotMatch(component,/fetch\(|localStorage|sessionStorage|sendChatMessage|createOrganizationTask|changeOrganizationTaskStatus/);
});
