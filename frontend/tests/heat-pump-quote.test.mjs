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

import {quoteTax,printableHeatPumpQuote} from "../src/lib/heatPumpQuote.mjs";
test("no inferred VAT; explicit input and integer cent rounding",()=>{
 const base={sale:"1000,05",vat:"8"};
 assert.deepEqual(quoteTax(base),{saleCents:100005,rateBasisPoints:800,vatCents:8000,grossCents:108005});
 assert.equal(quoteTax({sale:"0,05",vat:"10"}).vatCents,1);
 assert.equal(quoteTax({...base,vat:"0"}).vatCents,0);
 for(const vat of ["","-8","NaN","100,01","23%"]) assert.equal(quoteTax({...base,vat}),null);
 assert.equal(quoteTax({sale:"999999999,99",vat:"100"}).grossCents,199999999998);
});
test("standalone design contains net/gross and escaped scope, not internal fields",()=>{
 const values={power:"8",scope:'Montaż <script>alert("synthetic")</script> & rozruch',sale:"1000,05",cost:"777,77",vat:"8"};
 const html=printableHeatPumpQuote(values);
 assert.match(html,/PROJEKT OFERTY — DO AKCEPTACJI/);
 assert.match(html,/Cena netto.*1\s?000,05.*VAT.*80,00.*Cena brutto.*1\s?080,05/);
 assert.match(html,/&lt;script&gt;alert\(&quot;synthetic&quot;\)&lt;\/script&gt; &amp; rozruch/);
 assert.doesNotMatch(html,/<script\b|777,77|222,28|marża|koszt realizacji|https?:\/\//i);
 assert.match(html,/Content-Security-Policy/);
 for(const patch of [{cost:""},{power:""},{scope:" "},{vat:""},{sale:"0"}])assert.equal(printableHeatPumpQuote({...values,...patch}),null);
});

import {readFileSync} from "node:fs";
test("quote entry keeps the existing verified company/admin gate and no network or persistent writes",()=>{
 const page=readFileSync(new URL("../src/app/company/[id]/page.js",import.meta.url),"utf8");
 const component=readFileSync(new URL("../src/app/company/[id]/HeatPumpQuote.js",import.meta.url),"utf8");
 assert.match(page,/const isAdmin=\["OWNER","ADMIN"\]\.includes\(org\?\.role\);/);
 assert.match(page,/isAdmin&&org\.slug\?\.toLowerCase\(\)==="dekonica"&&<HeatPumpQuote key=\{id\}/);
 assert.doesNotMatch(component,/fetch\(|localStorage|sessionStorage|navigator\.sendBeacon|mailto:/);
 assert.match(component,/Tylko wewnętrznie/);
 assert.match(component,/nie rejestruje akceptacji/);
});
