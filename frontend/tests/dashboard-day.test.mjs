import test from "node:test";
import assert from "node:assert/strict";
import {dashboardDay,verifiedDashboardProjects,findDashboardProjects} from "../src/lib/dashboardDay.mjs";
const org={id:"A",status:"ACTIVE",role:"OWNER",displayName:"A"};
const item=(id,name,organizationId="A")=>({id,name,organizationId});
const payload=items=>({scope:"ORGANIZATION_PROJECTS_ONLY",items});
test("Warsaw: DST, Monday start, year crossing and date labels",()=>{
 const d=dashboardDay(new Date("2026-12-31T23:10:00Z"));
 assert.equal(d.today,"2027-01-01");assert.match(d.label,/1 stycznia 2027/);
 assert.equal(d.week[0].key,"2026-12-28");assert.equal(d.week[6].key,"2027-01-03");
 assert.equal(d.week.filter(x=>x.today).length,1);assert.equal(d.week[4].today,true);
 assert.equal(dashboardDay(new Date("2026-03-29T22:10:00Z")).today,"2026-03-30");
 assert.equal(dashboardDay(new Date("2026-10-25T22:10:00Z")).today,"2026-10-25");
 assert.equal(dashboardDay(new Date(NaN)),null);
});
test("requires active role, explicit project scope, and matching organization id",()=>{
 assert.equal(verifiedDashboardProjects(null,payload([])),null);
 assert.equal(verifiedDashboardProjects({...org,status:"PENDING"},payload([])),null);
 assert.equal(verifiedDashboardProjects({...org,role:"UNKNOWN"},payload([])),null);
 assert.equal(verifiedDashboardProjects(org,{items:[]}),null);
 const res=verifiedDashboardProjects(org,payload([item("1","Mielno"),item("2","Secret","B"),item("3","Missing",null),item("4","Dup"),item("4","Another"),item("..","Bad path"),item("6","Łódź")]));
 assert.equal(res.incomplete,true);assert.deepEqual(res.items.map(x=>x.id),["1","6"]);
 assert.equal(verifiedDashboardProjects({...org,role:"MEMBER"},payload([])).items.length,0);
 assert.equal(verifiedDashboardProjects(org,payload(Array.from({length:150},(_,i)=>item(String(i),"Projekt")))).incomplete,true);
});
test("search is case and diacritics insensitive with multiple words and scoped exact route",()=>{
 const current={scope:"A",role:"OWNER",items:verifiedDashboardProjects(org,payload([item("1","Modernizacja Łódź"),item("2","Żłobek Mielno"),item("3","Mielno"),item("4","Secret","B")])).items};
 assert.deepEqual(findDashboardProjects(org,"A",current,"LODZ modernizacja"),[{id:"1",name:"Modernizacja Łódź",href:"/company/A/investments/1"}]);
 assert.equal(findDashboardProjects(org,"A",current,"zlobek mielno").length,1);
 assert.equal(findDashboardProjects(org,"A",current,"").length,0);
 assert.equal(findDashboardProjects(org,"A",current,"secret").length,0);
 assert.equal(findDashboardProjects(null,"A",current,"Mielno").length,0);
 assert.equal(findDashboardProjects(org,"B",current,"Mielno").length,0);
 assert.equal(findDashboardProjects({...org,role:"MEMBER"},"A",current,"Mielno").length,0);
 assert.equal(findDashboardProjects(org,"A",{...current,error:true},"Mielno").length,0);
 assert.equal(findDashboardProjects(org,"A",{...current,items:[item("a..","Mielno"),item("foreign","Mielno","B")]},"Mielno").length,0);
});
