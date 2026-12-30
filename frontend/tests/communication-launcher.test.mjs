import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {communicationLauncherScope} from "../src/lib/communicationLauncherScope.mjs";
const storage={getItem:key=>key==="przemai-primary-organization"?"fixture-A":null};
test("scope precedence: current company URL, explicit chat scope, setup and dashboard",()=>{
 for(const route of ["/company/fixture-B","/company/fixture-B/finance/reports","/company/fixture-B/communication","/company/fixture-B/sales"])
  assert.deepEqual(communicationLauncherScope(route,"",storage),{kind:"company",id:"fixture-B"});
 assert.deepEqual(communicationLauncherScope("/","",storage),{kind:"company",id:"fixture-A"});
 assert.deepEqual(communicationLauncherScope("/company/setup","firma=fixture-B",storage),{kind:"company",id:"fixture-B"});
 assert.deepEqual(communicationLauncherScope("/chat","firma=fixture-B",storage),{kind:"company",id:"fixture-B"});
 assert.deepEqual(communicationLauncherScope("/chat","organizationId=fixture-B&investmentId=fixture-P",storage),{kind:"company",id:"fixture-B"});
});
test("private/account modules do not inherit remembered company, malformed explicit scopes fail closed",()=>{
 for(const p of ["/finance","/agents/sales","/document","/communication","/settings","/company/bank/compare","/chat"])
  assert.deepEqual(communicationLauncherScope(p,"",storage),{kind:"account"});
 assert.deepEqual(communicationLauncherScope("/chat","zakres=osobisty&firma=fixture-B",storage),{kind:"account"});
 for(const [p,q] of [["/company/%2F/finance",""],["/chat","firma="],["/company/setup","firma=x%2Fy"]])
  assert.deepEqual(communicationLauncherScope(p,q,storage),{kind:"unavailable"});
});
test("launcher shows only verified links and never fetches messages or writes data",()=>{
 const component=readFileSync(new URL("../src/app/components/CommunicationLauncher.js",import.meta.url),"utf8");
 const guard=readFileSync(new URL("../src/app/components/AuthGuard.js",import.meta.url),"utf8");
 assert.match(guard,/!isPublic&&<Suspense fallback=\{null\}><CommunicationLauncher key=\{pathname\}/);
 assert.match(component,/if\(!visible\|\|opening.scope.kind!=="company"\)return/);
 assert.match(component,/activeCompanyForId\(response.data,requested\)/);
 assert.match(component,/linksAllowed=visible&&!pending&&!unavailable/);
 assert.match(component,/przemai-company-selection/);assert.match(component,/event.key==="Escape"/);
 assert.doesNotMatch(component,/listRecentCompanyWhatsApp|createTelegramLinkCode|sendChatMessage|setWhatsAppRoutineReplies|method:"POST"/);
});
