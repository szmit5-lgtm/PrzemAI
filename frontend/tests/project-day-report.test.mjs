import test from "node:test";
import assert from "node:assert/strict";
import {projectDayReport,validReportDate,investmentTabFromHash,assignedProjectTeam} from "../src/lib/projectDayReport.mjs";
const panel={investment:{id:"projectA",organizationId:"A",name:"Budowa TEST"},canManage:true,moreTasks:false,tasks:[
 {id:"task-a",title:"Próba szczelności",status:"TODO",dueDate:"2026-12-30T12:00:00Z"},
 {id:"task-b",title:"Wylewka",status:"DONE"},
 {id:"foreign",title:"Dane obce",status:"TODO",organizationId:"B"}
]};
test("report uses only verified project, explicit date and actual manual observations",()=>{
 assert.equal(projectDayReport(panel,"B","projectA","2026-12-29",{work:"test"}),null);
 assert.equal(projectDayReport(panel,"A","other","2026-12-29",{work:"test"}),null);
 assert.equal(projectDayReport(panel,"A","projectA","2026-02-31",{work:"test"}),null);
 assert.equal(projectDayReport(panel,"A","projectA","2026-12-29",{}),null);
 assert.equal(validReportDate("2028-02-29"),true);
 const r=projectDayReport(panel,"A","projectA","2026-12-29",{work:"Wykonano próbę TEST",issues:"Usterka TEST"});
 assert.equal(r.name,"Szkic-raportu-dziennego-2026-12-29.txt");
 for(const phrase of ["SZKIC RAPORTU DZIENNEGO","Budowa TEST","Wykonano próbę TEST","Usterka TEST","Nie podano.","Próba szczelności (termin 2026-12-30)","Zakończone w rejestrze: 1","lista zadań może być niepełna","Nie wysłano go automatycznie"])assert.ok(r.text.includes(phrase),phrase);
 assert.doesNotMatch(r.text,/Dane obce|Wylewka/);
 assert.match(r.text,/nie jest to wykaz prac wykonanych tego dnia/);
});
test("hash navigation preserves task and finance deep links and fails safe for unknown hashes",()=>{
 for(const [a,b] of [["#finanse","finanse"],["#task-123","zadania"],["#dokumenty","dokumenty"],["#zespol","zespol"],["#sprawozdania","sprawozdania"],["#unknown","podsumowanie"],["","podsumowanie"]])assert.equal(investmentTabFromHash(a),b);
});
test("team lists only assignments confirmed for matching project and active organization directory",()=>{
 const investments={success:true,data:{scope:"ORGANIZATION_PROJECTS_ONLY",items:[{id:"projectA",organizationId:"A",assignedUserIds:["one","two","three"]},{id:"foreign",organizationId:"B",assignedUserIds:["foreign"]}]}};
 const members={success:true,data:[{status:"ACTIVE",role:"MEMBER",user:{id:"one",email:"one@example.test"}},{status:"REVOKED",user:{id:"two",email:"hidden@example.test"}},{status:"ACTIVE",organizationId:"B",user:{id:"three",email:"other@example.test"}},{status:"ACTIVE",user:{id:"unassigned",email:"notassigned@example.test"}}]};
 assert.deepEqual(assignedProjectTeam("A","projectA",investments,members),{items:[{id:"one",email:"one@example.test",role:"MEMBER"}],incomplete:true});
 assert.equal(assignedProjectTeam("B","projectA",investments,members),null);
 assert.equal(assignedProjectTeam("A","projectA",{success:true,data:{items:investments.data.items}},members),null);
 assert.equal(assignedProjectTeam("A","projectA",investments,{success:false}),null);
});
