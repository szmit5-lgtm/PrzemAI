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

test("simplified dashboard has six primary categories and company-safe navigation", () => {
  const simpleNav = page.slice(page.indexOf("function SimpleCompanyNavigation"), page.indexOf("export default function HomePage"));
  assert.match(simpleNav, /aria-label="Nawigacja uproszczona"/);
  for (const label of ["Dzisiaj", "Asystent", "Projekty", "Finanse", "Komunikacja", "Więcej"]) {
    assert.ok(simpleNav.includes(label), label);
  }
  assert.equal((simpleNav.match(/<summary /g) || []).length, 1);
  assert.match(simpleNav,/href=\{base\+"\/communication"\}/);
  assert.match(simpleNav,/href=\{base\+"\/finance"\}/);
  assert.match(simpleNav,/href=\{base\+"\/investments"\}/);
  assert.match(simpleNav,/href=\{"\/chat\?firma="\+encodeURIComponent\(organization.id\)\}/);
  assert.match(simpleNav,/\["OWNER","ADMIN"\]\.includes\(organization.role\)/);
  assert.doesNotMatch(simpleNav,/href="\/(finance|chat)(?:["/]|$)/);
  assert.match(page, /simpleMode\?<SimpleCompanyNavigation organization=\{selectedOrg\}/);
  assert.match(page, /!simpleMode&&<section aria-label="Szybki dostęp"/);
  assert.doesNotMatch(page, /getExecutiveDashboard|getAgents/);
  assert.match(page, /przemai-dashboard-mode/);
});

test("personal account has the same persistent mode switch without mounting company data", () => {
  const personal = page.slice(page.indexOf("if(!scopedId)return <main"), page.indexOf(' return <main className="min-h-screen min-w-0 overflow-x-clip'));
  assert.match(personal, /<DashboardModeSwitch simpleMode=\{simpleMode\} switchMode=\{switchMode\}/);
  assert.match(personal, /!simpleMode&&<section aria-label="Funkcje osobiste"/);
  assert.match(personal, /href="\/document" title="Dokumenty osobiste"/);
  assert.match(personal, /href="\/settings" title="Ustawienia konta"/);
  assert.match(page, /useState\(true\)/);
  assert.match(page, /getItem\("przemai-dashboard-mode"\)!=="full"/);
  assert.doesNotMatch(personal, /<SimpleCompanyNavigation|<CompanyBankSnapshot|<Navbar|<Metric/);
  assert.equal((page.match(/<DashboardModeSwitch simpleMode=/g) || []).length, 2);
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
  assert.match(page, /selectedOrg&&companyFinanceState\?\.organizationId===scopedId&&companyFinanceState.revision===refresh/);
  assert.match(page, /selectedOrg&&companyReportState\?\.organizationId===scopedId&&companyReportState.revision===refresh/);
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
  assert.doesNotMatch(page, /getExecutiveDashboard|getAgents/);
  assert.match(page, /if\(!scopedId\)\{setCompanyFinance\(null\);setCompanyReport\(null\);return;\}/);
  assert.match(userMenu, /if\(canShowPersonalTasks\)getTasks\(/);
  assert.match(userMenu, /if\(onSelectCompany\)\{onSelectCompany\(id\);return;\}/);
  assert.match(userMenu, /removeItem\("przemai-primary-organization"\);\s*window\.location\.assign\("\/"\)/);
});

test("project shortcuts stay below six-category navigation and outside personal dashboard", () => {
  const personal = page.slice(page.indexOf("if(!scopedId)return <main"), page.indexOf(' return <main className="min-h-screen min-w-0 overflow-x-clip'));
  assert.doesNotMatch(personal, /quick-projects|Moje projekty/);
  assert.match(page, /selectQuickProjects\(selectedOrg,scopedId,projects\)/);
  assert.match(page, /href=\{"\/company\/"\+encodeURIComponent\(p.organizationId\)\+"\/investments\/"\+encodeURIComponent\(p.id\)\}/);
  const marker = page.indexOf('<section aria-labelledby="quick-projects-heading"');
  assert.ok(marker > page.indexOf('simpleMode?<SimpleCompanyNavigation organization={selectedOrg}'));
  assert.ok(marker < page.indexOf('<section aria-labelledby="dashboard-assistant-heading"'));
  assert.equal((page.match(/id="quick-projects-heading"/g) || []).length, 1);
  assert.match(page.slice(marker, page.indexOf('<section aria-labelledby="dashboard-assistant-heading"')), /prefetch=\{false\}/);
});
