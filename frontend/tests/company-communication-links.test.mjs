import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const page=fs.readFileSync(new URL("../src/app/company/[id]/page.js",import.meta.url),"utf8");
const nav=page.slice(page.indexOf('<nav aria-label="Szybkie działania firmy"'),page.indexOf("</nav>"));
const settings=fs.readFileSync(new URL("../src/app/settings/page.js",import.meta.url),"utf8");
test("one company communication entry with honest pending status",()=>{
 assert.equal((nav.match(/>Komunikacja<\/summary>/g)||[]).length,1);
 assert.match(nav,/połączenie niepotwierdzone/);
 assert.match(nav,/HOME.PL · dostęp niepotwierdzony/);
 assert.match(nav,/Samo otwarcie nie włącza monitoringu ani wysyłki/);
 assert.doesNotMatch(nav,/Aktywne|Połączono/);
});
test("company communication roles and scope guard",()=>{
 const roleLine=page.match(/^ const isOwner=.+;$/m)?.[0];
 const owner=new Function("org",roleLine+"return isOwner;");
 assert.equal(owner({role:"OWNER"}),true);
 assert.equal(owner({role:"ADMIN"}),false);
 assert.equal(owner({role:"MEMBER"}),false);
 assert.equal(owner(null),false);
 assert.match(nav,/isOwner\?<a href="#company-today-whatsapp"/);
 assert.match(nav,/isOwner&&org.slug\?\.toLowerCase\(\)==="dekonica"\?<div/);
 assert.match(nav,/isOwner&&<Link href=\{"\/company\/"\+encodeURIComponent\(id\)\+"\/bank"\}/);
 assert.match(page,/const org=scopedData\?\.company/);
 assert.match(page,/data.payload\?\.company\?\.id===id/);
});
test("no auto-fetch of mail status or credential generation from navigation",()=>{
 assert.doesNotMatch(page,/getHomePlMailStatus|createTelegramLinkCode|setIntegrationEnabled/);
 assert.match(nav,/href="\/agents\/mail\/alerts" prefetch=\{false\}/);
 assert.match(nav,/href="\/agents\/telegram" prefetch=\{false\}/);
 assert.match(settings,/Ten ekran nie potwierdza połączenia Telegrama/);
});
