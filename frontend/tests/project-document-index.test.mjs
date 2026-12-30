import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { projectDocumentIndex } from "../src/lib/projectDocumentIndex.mjs";

const panel={investment:{id:"synthetic-a",organizationId:"fixture-company"}, documents:[
 {id:"a",name:"Rysunek-ŻÓŁĆ-R01.pdf",createdAt:"2026-04-04T10:00:00Z",isInvestmentReport:false,size:100},
 {id:"b",name:"Konstrukcja-R02.pdf",createdAt:"2026-05-01T10:00:00Z",isInvestmentReport:false,size:200},
 {id:"c",name:"Notatka.pdf",isInvestmentReport:false,size:300}
],reports:[{id:"d",name:"Rysunek-raport.pdf",isInvestmentReport:true}]};
const index=(data=panel,query="")=>projectDocumentIndex(data,"fixture-company","synthetic-a",query);
test("existing metadata is preserved without pretending to classify or approve revisions",()=>{
 assert.deepEqual(index().map(x=>x.id),["a","b","c"]);
 assert.deepEqual(index(panel,"żółć").map(x=>x.id),["a"]);
 assert.deepEqual(index(panel,"R02").map(x=>x.id),["b"]);
 assert.deepEqual(index(panel,"architektura"),[]);
 assert.deepEqual(index()[0],{id:"a",name:"Rysunek-ŻÓŁĆ-R01.pdf",uploaded:"2026-04-04T10:00:00Z"});
 assert.equal(index()[2].uploaded,null);
});
test("personal, foreign, or unknown investment cannot use index",()=>{
 assert.equal(projectDocumentIndex(panel,"","synthetic-a"),null);
 assert.equal(projectDocumentIndex(panel,"other-company","synthetic-a"),null);
 assert.equal(projectDocumentIndex(panel,"fixture-company","other-project"),null);
 assert.equal(index(null),null);
 assert.equal(index({...panel,documents:null}),null);
});
test("reports, malformed, duplicate or explicitly foreign records do not become links",()=>{
 const data={...panel,documents:[...panel.documents,{...panel.documents[1]},panel.reports[0],
 {id:"f",name:"Obcy.pdf",organizationId:"other",isInvestmentReport:false},
 {id:"g",name:"Inna.pdf",investmentId:"other",isInvestmentReport:false},
 {name:"BrakID.pdf",isInvestmentReport:false},{id:"x",name:"Unknown.pdf"},
 {id:"e",name:"Nieznana data.pdf",createdAt:"bad",isInvestmentReport:false}]};
 assert.deepEqual(index(data).map(x=>x.id),["a","b","c","e"]);
 assert.equal(index(data)[3].uploaded,null);
});
test("existing user entry uses matched scoped panel and original scoped download; no new API",()=>{
 const page=readFileSync(new URL("../src/app/company/[id]/investments/[investmentId]/page.js",import.meta.url),"utf8");
 assert.match(page,/\["dokumenty","Projekt",FileText\]/);
 assert.match(page,/id="dokumenty" title="Rysunki i dokumenty"/);
 assert.match(page,/projectDocumentIndex\(panel, organizationId, investmentId, query\)/);
 assert.match(page,/data\?\.investment\?\.id !== investmentId \|\| data\.investment\.organizationId !== organizationId/);
 assert.match(page,/downloadOrganizationDocument\(organizationId, file.id, investmentId\)/);
 assert.match(page,/key=\{JSON.stringify\(\[id, investmentId\]\)\}/);
 assert.match(page,/Brak rejestru rewizji, branż i zatwierdzeń/);
 const section=page.slice(page.indexOf("function ProjectDocuments"),page.indexOf("function AttachRecords"));
 assert.doesNotMatch(section,/fetch\(|localStorage|sessionStorage|uploadOrganizationDocument\(/);
});
