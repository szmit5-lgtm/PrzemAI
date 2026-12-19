import assert from "node:assert/strict";
import test from "node:test";
import {heatPumpQuote,parseQuoteCents} from "../src/lib/heatPumpQuote.mjs";

const valid={power:"12",scope:"Syntetyczny montaż i rozruch",sale:"42 900,00",cost:"30 123,45"};

test("PLN decimal comma, spaces and financial arithmetic are deterministic",()=>{
 assert.equal(parseQuoteCents("1\u202f234\u00a0567,20"),123456720);
 assert.equal(parseQuoteCents("0"),0);
 assert.equal(parseQuoteCents("1234.5"),123450);
 for(const x of ["","-2","1.234","12 34","1e4","42900 PLN"])assert.equal(parseQuoteCents(x),null);
 const {financials}=heatPumpQuote(valid);
 assert.equal(financials.profitCents,1277655);
 assert.equal(financials.marginPercent,1277655/4290000*100);
});

test("incomplete or zero sale cannot produce figures or draft; explicit zero cost can",()=>{
 for(const patch of [{cost:""},{sale:""},{sale:"0"},{cost:"-1"}])assert.deepEqual(heatPumpQuote({...valid,...patch}),{financials:null,draft:null});
 assert.deepEqual(heatPumpQuote({...valid,cost:"0"}).financials,{profitCents:4290000,marginPercent:100});
 assert.equal(heatPumpQuote({...valid,cost:"50 000"}).financials.profitCents,-710000);
 assert.ok(heatPumpQuote({...valid,cost:"50 000"}).financials.marginPercent<0);
});

test("buyer-only local draft excludes internal figures, and requires complete scope",()=>{
 const {draft}=heatPumpQuote(valid);
 assert.match(draft,/DEKONICA.*Projekt oferty/);
 assert.match(draft,/Syntetyczny montaż i rozruch/);
 assert.match(draft,/42\s900,00.*netto/);
 assert.doesNotMatch(draft,/30\s123|12\s776|marża|koszt realizacji/i);
 assert.equal(heatPumpQuote({...valid,power:""}).draft,null);
 assert.equal(heatPumpQuote({...valid,scope:"   "}).draft,null);
});
