import test from "node:test";
import assert from "node:assert/strict";
import {selectQuickProjects} from "../src/lib/quickProjects.mjs";
const org = {id:"demo-a",slug:"DEKONICA"};
const row = (id,name,organizationId=org.id)=>({id,name,organizationId});
test("three known town names form deterministic scoped one-click shortcuts",()=> {
  assert.deepEqual(selectQuickProjects(org,org.id,[row("z","Zgorzelec — TEST"),row("m","TEST Mielno"),row("b","Barwice")]).map(p=>p.id),["m","b","z"]);
});
test("personal, mismatched organization and other organization produce no shortcuts",()=> {
  const fixtures=[row("m","Mielno")];
  assert.deepEqual(selectQuickProjects(null,"",fixtures),[]);
  assert.deepEqual(selectQuickProjects(org,"demo-b",fixtures),[]);
  assert.deepEqual(selectQuickProjects({...org,slug:"deherus"},org.id,fixtures),[]);
});
test("foreign, absent and malformed identifiers are never activated",()=> {
  assert.deepEqual(selectQuickProjects(org,org.id,[row("m","Mielno","other"),row("","Mielno"),row(100,"Barwice"),row("none",42)]),[]);
});
test("ambiguous project names are omitted, unrelated substrings are not matched",()=> {
  assert.deepEqual(selectQuickProjects(org,org.id,[row("m1","Mielno A"),row("m2","Mielno B"),row("z","NowyZgorzelec"),row("b","Barwice")]).map(p=>p.id),["b"]);
});
test("combined project names do not duplicate links and empty response is safe",()=> {
  assert.deepEqual(selectQuickProjects(org,org.id,[row("m","Mielno / Barwice")]).map(p=>p.id),["m"]);
  assert.deepEqual(selectQuickProjects(org,org.id,null),[]);
});
