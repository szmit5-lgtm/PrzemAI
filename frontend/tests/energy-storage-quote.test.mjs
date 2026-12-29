import test from "node:test";
import assert from "node:assert/strict";
import {energyStorageQuote,printableEnergyStorageQuote,quoteTax} from "../src/lib/heatPumpQuote.mjs";
import {canUseDekonicaQuotes,normalizeQuoteType} from "../src/lib/salesQuoteAccess.mjs";
import {readFileSync} from "node:fs";
const fixture={capacity:"56",power:"39",scope:"TEST magazyn, falownik, EMS i montaż",sale:"120 000",cost:"100 000",vat:"23"};
test("energy capacity in kWh and output power in kW are separate, arithmetic uses only explicit input",()=>{
 const {draft,financials}=energyStorageQuote(fixture);
 assert.deepEqual(financials,{profitCents:2000000,marginPercent:2000000/12000000*100});
 assert.match(draft,/56,00 kWh/);assert.match(draft,/39,00 kW/);assert.match(draft,/Magazyn energii/);
 assert.equal(quoteTax(fixture).grossCents,14760000);
 assert.equal(energyStorageQuote({...fixture,cost:"130000"}).financials.profitCents,-1000000);
});
test("no fake missing financials, invalid technical fields or inferred VAT",()=>{
 for(const patch of [{capacity:""},{capacity:"0"},{power:""},{power:"-1"},{scope:" "},{sale:"0"},{cost:""},{capacity:"1000000,01"}])assert.equal(energyStorageQuote({...fixture,...patch}).draft,null);
 for(const patch of [{sale:"0"},{cost:""},{sale:"1e5"}])assert.equal(energyStorageQuote({...fixture,...patch}).financials,null);
 assert.equal(printableEnergyStorageQuote({...fixture,vat:""}),null);
 assert.equal(printableEnergyStorageQuote({...fixture,vat:"23%"}),null);
});
test("customer print contains agreed technical scope and gross, not internal cost/margin",()=>{
 const print=printableEnergyStorageQuote({...fixture,scope:'TEST <script>bad</script>'});
 assert.match(print,/DEKONICA/);assert.match(print,/56,00 kWh/);assert.match(print,/39,00 kW/);assert.match(print,/147\s600,00/);
 assert.match(print,/&lt;script&gt;bad&lt;\/script&gt;/);assert.match(print,/PROJEKT OFERTY/);assert.match(print,/Content-Security-Policy/);
 assert.doesNotMatch(print,/<script\b|<td>100\s000,00|<td>20\s000,00|marża|koszt realizacji/i);
});
test("only active owner/admin of Dekonica gets quote shortcuts",()=>{
 const company={id:"A",slug:"DEKONICA",status:"ACTIVE",role:"OWNER"};
 assert.equal(canUseDekonicaQuotes(company),true);
 assert.equal(canUseDekonicaQuotes({...company,role:"ADMIN"}),true);
 for(const patch of [{slug:"deherus"},{role:"MEMBER"},{status:"SUSPENDED"},{id:""}])assert.equal(canUseDekonicaQuotes({...company,...patch}),false);
 assert.equal(canUseDekonicaQuotes(null),false);
 assert.equal(normalizeQuoteType("magazyn"),"magazyn");assert.equal(normalizeQuoteType("pc"),"pc");assert.equal(normalizeQuoteType(null),"pc");
 const page=readFileSync(new URL("../src/app/company/[id]/sales/page.js",import.meta.url),"utf8");
 const home=readFileSync(new URL("../src/app/page.js",import.meta.url),"utf8");
 const shortcuts=readFileSync(new URL("../src/app/components/SalesQuoteLinks.js",import.meta.url),"utf8");
 assert.match(page,/result\.data\.status!=="ACTIVE"/);
 assert.match(page,/canUseDekonicaQuotes\(company\)/);
 assert.match(page,/kind="magazyn"/);
 assert.equal((home.match(/href=\{base\+"\/sales"\}/g)||[]).length,1);
 assert.doesNotMatch(home,/<SalesQuoteLinks|<HeatPumpQuote/);
 assert.match(shortcuts,/Wyceń magazyn energii/);
 assert.match(page,/canQuote\?<><QuoteCatalogImport[^>]*.*<SalesQuoteChoices/s);
});
