import test from "node:test";import assert from "node:assert/strict";import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../src/app/"+p,import.meta.url),"utf8");
test("critical mode and company selector controls have visible labels, 44px minimum height and keyboard state",()=>{
 const page=read("page.js"),menu=read("components/UserMenu.js");
 const mode=page.slice(page.indexOf("function DashboardModeSwitch"),page.indexOf("function SimpleCompanyNavigation"));
 assert.equal((mode.match(/min-h-11/g)||[]).length,2);assert.match(mode,/aria-label="Tryb pulpitu"/);assert.match(mode,/aria-pressed=\{simpleMode\}/);assert.match(mode,/aria-pressed=\{!simpleMode\}/);assert.match(mode,/flex-wrap/);
 assert.match(menu,/<span>Przełącz firmę<\/span>/);assert.match(menu,/aria-label="Przełącz firmę"/);assert.match(menu,/min-h-11 max-w-\[175px\]/);assert.match(menu,/min-h-11 items-center gap-1 rounded-lg border px-3/);
 assert.match(page,/aria-label=\{"Otwórz panel "\+\(o.displayName\|\|o.name\)\} className="flex min-h-11 min-w-11/);
});
test("Dzisiaj keyboard fragment target, navigation labels and visible global focus",()=>{
 const page=read("page.js"),today=read("components/CompanyToday.js"),css=read("globals.css");
 assert.match(page,/href="#dashboard-company-today"/);assert.match(today,/id="dashboard-company-today" tabIndex=\{-1\}/);
 const nav=page.slice(page.indexOf("function SimpleCompanyNavigation"),page.indexOf("export default function HomePage"));
 assert.match(nav,/aria-label="Nawigacja uproszczona"/);assert.match(nav,/min-h-12/);
 for(const label of ["Dzisiaj","Asystent","Projekty","Finanse","Komunikacja","Więcej"])assert.match(nav,new RegExp(label));
 assert.match(css,/:focus-visible \{\s*outline: 3px solid #a78bfa/);assert.match(css,/prefers-reduced-motion: reduce/);
});
test("finance click keeps explicit action, labeled year and concise live result announcement",()=>{
 const view=read("company/[id]/finance/FinanceSkillSummary.js");
 assert.match(view,/Rok faktur<input[^>]*min-h-11[^>]*border-slate-400/);
 assert.match(view,/onClick=\{load\} className="min-h-11/);
 assert.match(view,/role="status" aria-live="polite"[^>]*>\{busy\?"Pobieranie podsumowania…":result\?"Podsumowanie gotowe/);
 assert.match(view,/role="alert"/);assert.equal((view.match(/getFinanceSkillSummary\(/g)||[]).length,1);
});
