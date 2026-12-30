import test from "node:test";
import assert from "node:assert/strict";
import {catalogHeaders,parseCatalogCsv,parseCatalogRows,emptyCatalogCsv,catalogExpired,todayWarsaw,checkCatalogXlsx} from "../src/lib/quoteCatalog.mjs";
const now="2026-12-29";
const pc=["PC","TEST pompa 8","8","", "15000","1000","5000","500","2000","500","1000","0","20","8","PLN","2099-12-31","TEST CENNIK","Montaż i uruchomienie"];
const me=["MAGAZYN","TEST ME 20","10","20","10000","2000","3000","500","1000","500","500","0","25","23","PLN","2099-12-31","TEST CENNIK","Montaż magazynu"];
const parse=(...rows)=>parseCatalogRows([catalogHeaders,...rows],now);
test("complete package brings all 8 explicit costs, correct target margin, no mixed kW/kWh",()=>{
 const [a,b]=parse(pc,me);
 assert.equal(a.costCents,2500000);assert.equal(a.saleCents,3125000);assert.equal(a.power,"8,00");assert.equal(a.capacity,"");
 assert.equal(b.kind,"magazyn");assert.equal(b.capacity,"20,00");assert.equal(b.costCents,1750000);assert.equal(b.saleCents,2333334);assert.equal(b.rows[7].unit,"0,00");
});
test("reject missing cost, expired/invalid dates, unsupported currency, invalid margin, duplicates, missing scope",()=>{
 for(const [index,value] of [[4,""],[5,""],[5,"-10"],[12,"100"],[13,""],[14,"EUR"],[15,"2026-12-28"],[15,"2027-02-29"],[16,""],[17,""],[3,"1"]]){
  const r=[...pc];r[index]=value;assert.throws(()=>parse(r),/Wiersz 2/);
 }
 assert.throws(()=>parse(pc,pc),/Powtórzony/);
 assert.throws(()=>parseCatalogRows([catalogHeaders.slice(1),pc],now),/Nagłówki/);
 assert.throws(()=>parseCatalogRows([catalogHeaders,Array(18).fill("")],now),/Brak pozycji/);
});
test("UTF8 BOM, semicolon CSV, quoted multiline scope, no malformed quotes",()=>{
 const row=[...pc];row[17]='"Zakres; montaż\nWariant ""A"""';
 const parsed=parseCatalogRows(parseCatalogCsv(emptyCatalogCsv()+row.join(";")+"\r\n"),now);
 assert.equal(parsed[0].scope,'Zakres; montaż\nWariant "A"');
 assert.throws(()=>parseCatalogCsv('a;"bad'),/cudzysłów/);
 assert.throws(()=>parseCatalogCsv('a;"ok"x'),/cudzysłów/);
 assert.throws(()=>parseCatalogCsv(Array(19).fill("a").join(";")),/Za dużo/);
});
test("Excel numeric values and true Date input work; flexible column order, no forced price precision",()=>{
 const row=[...pc];row[2]=8;row[4]=15000;row[15]=new Date("2099-12-31T00:00:00Z");
 const entries=parseCatalogRows([[...catalogHeaders].reverse(),row.reverse()],now);
 assert.equal(entries[0].costCents,2500000);
});
test("price validity uses Warsaw civil day, not UTC",()=>{
 assert.equal(todayWarsaw(new Date("2026-12-29T23:30:00Z")),"2026-12-30");
 assert.ok(catalogExpired({validUntil:"2026-12-29"},"2026-12-30"));
 assert.ok(!catalogExpired({validUntil:"2026-12-29"},"2026-12-29"));
 assert.throws(()=>checkCatalogXlsx(new Uint8Array(22)),/format XLSX/);
});
