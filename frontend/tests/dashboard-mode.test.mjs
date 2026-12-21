import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const page = fs.readFileSync(new URL("../src/app/page.js", import.meta.url), "utf8");

test("dashboard exposes accessible simple/full switch", () => {
  assert.match(page, /aria-label="Tryb pulpitu"/);
  assert.match(page, /aria-pressed=\{simpleMode\}/);
  assert.match(page, /aria-pressed=\{!simpleMode\}/);
  assert.match(page, /switchMode\(true\)/);
  assert.match(page, /switchMode\(false\)/);
});

test("simplified dashboard preserves quick access to agents and financial data", () => {
  for (const route of ["/chat", "/agents", "/finance", "/finance/projects", "/agents/sales"]) {
    assert.ok(page.includes('href="'+route+'"'), route);
  }
  assert.match(page, /\{<section aria-label="Szybki dostęp"/);
  const quickAccess = page.match(/<section aria-label="Szybki dostęp"[\s\S]*?<\/section>/)?.[0];
  assert.ok(quickAccess);
  for (const route of ["/chat", "/agents", "/finance", "/finance/projects", "/agents/sales"]) {
    assert.ok(quickAccess.includes('href="'+route+'"'), route);
  }
  assert.match(page, /przemai-dashboard-mode/);
});

test("company chooser links only to organizations returned for the account", () => {
  assert.match(page, /aria-label="Wybór spółki"/);
  const chooser = page.match(/<section aria-label="Wybór spółki"[\s\S]*?<\/section>/)?.[0];
  assert.ok(chooser);
  assert.match(chooser, /organizations\.map\(o=><div key=\{o\.id\}/);
  assert.match(chooser, /onClick=\{\(\)=>selectPrimaryCompany\(o\.id\)\}/);
  assert.match(chooser, /href=\{"\/company\/"\+encodeURIComponent\(o\.id\)\}/);
  assert.match(page, /const selectedOrg=organizations\.find\(o=>o\.id===primaryCompany\)/);
  assert.match(page, /if\(!scopedId\)\{setCompanyFinance\(null\);setCompanyReport\(null\)/);
  assert.match(page, /selectedOrg&&companyFinanceState\?\.organizationId===primaryCompany/);
  assert.match(page, /selectedOrg&&companyReportState\?\.organizationId===primaryCompany/);
  assert.match(page, /const projects=primaryCompany&&!selectedOrg\?\[\]/);
  assert.match(page, /Dostępne spółki/);
  assert.match(page, /bez niezweryfikowanej konsolidacji/);
});

test("company selector does not aggregate projects or unscoped financial data", () => {
  assert.match(page, /Nie znaleziono spółek przypisanych do konta/);
  assert.match(page, /nie sumuje danych osobistych ani nie ujawnia danych innych kont/);
  assert.match(page, /getOrganizations\(\)/);
  assert.doesNotMatch(page, /organizations\.concat\(|!primaryCompany\|\||getFinanceSummary|getFinancePeriodReport/);
  assert.match(page, /if\(!scopedId\)\{setOrgProjects\(null\);return;\}/);
  assert.match(page, /organizationRows\.filter\(o=>o\.id===scopedId\)/);
});

test("chat-first hero is present in both dashboard modes and opens existing chat", () => {
  const assistantStart = page.indexOf('<section aria-labelledby="dashboard-assistant-heading"');
  const modeLayoutStart = page.indexOf('(!simpleMode?"xl:grid-cols', assistantStart);
  assert.ok(assistantStart >= 0 && modeLayoutStart > assistantStart);
  const hero = page.slice(assistantStart, modeLayoutStart);
  assert.match(hero, /<h1 id="dashboard-assistant-heading"/);
  assert.ok(hero.includes('<Link href={"/chat?firma="+encodeURIComponent(scopedId)} prefetch={false}'));
  assert.match(hero, /Zapytaj o/);
  assert.match(hero, /onClick=\{\(\)=>setRefresh\(v=>v\+1\)\}/);
  assert.match(hero, /focus-visible:outline/);
  assert.match(hero, /motion-safe:animate-spin/);
  assert.doesNotMatch(hero, /<input|fetch\(/);
});

const userMenu = fs.readFileSync(new URL("../src/app/components/UserMenu.js", import.meta.url), "utf8");

test("personal dashboard mounts no company components or generic links even after a company was selected", () => {
  const personal = page.slice(page.indexOf("if(!scopedId)return <main"), page.indexOf(' return <main className="min-h-screen min-w-0 overflow-x-clip'));
  assert.match(personal, /Konto osobiste/);
  assert.match(personal, /href="\/chat\?zakres=osobisty" prefetch=\{false\}/);
  assert.match(personal, /<UserMenu showTasks=\{false\}/);
  assert.match(personal, /onClick=\{\(\)=>selectPrimaryCompany\(o\.id\)\}/);
  assert.doesNotMatch(personal, /<Navbar|<CompanyBankSnapshot|<Metric|href="\/(finance|agents|tasks)/);
  assert.match(page, /if\(!scopedId\)\{setData\(null\);setErrors\(0\);setLoading\(false\);return;\}/);
  assert.match(userMenu, /if\(showTasks\)getTasks\(/);
  assert.match(userMenu, /if\(onSelectCompany\)\{onSelectCompany\(id\);return;\}/);
  assert.match(userMenu, /removeItem\("przemai-primary-organization"\);\s*window\.location\.assign\("\/"\)/);
});


test("Dekonica project shortcuts use only verified scoped projects and are not in the personal dashboard", () => {
  const personal = page.slice(page.indexOf("if(!scopedId)return <main"), page.indexOf(' return <main className="min-h-screen min-w-0 overflow-x-clip'));
  assert.doesNotMatch(personal, /quick-projects|Moje projekty/);
  assert.match(page, /selectedOrg\?\.slug\?\.toLowerCase\(\)==="dekonica"\?\["mielno","zgorzelec"\]/);
  assert.match(page, /p\.organizationId===scopedId&&p\.id/);
  assert.match(page, /return matches\.length===1\?matches:\[\]/);
});
