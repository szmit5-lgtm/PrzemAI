import test from "node:test";
import assert from "node:assert/strict";
import {BUILDING_STANDARDS,estimateHeatLoad,describeHeatLoad} from "../src/lib/heatLoadEstimate.mjs";
const estimate=(area,standard)=>estimateHeatLoad({mode:"estimate",area,standard});
test("same 150 m²: new well insulated vs old uninsulated",()=>{
 assert.deepEqual(estimate("150","good"),{kind:"estimate",low:6,high:7.5,minWatts:40,maxWatts:50});
 assert.deepEqual(estimate("150","uninsulated"),{kind:"estimate",low:16.5,high:30,minWatts:110,maxWatts:200});
});
test("outward rounding covers full range and decimal comma",()=>{
 const r=estimate("123,45","good");
 assert.equal(r.low,4.9);assert.equal(r.high,6.2);
});
test("bounds and missing/invalid inputs fail closed",()=>{
 for(const a of ["","0","-1","19,99","300,01","Infinity","1e2","abc",null])assert.equal(estimate(a,"good"),null);
 assert.ok(estimate("20","good"));assert.ok(estimate("300","good"));
 assert.equal(estimate("150",""),null);assert.equal(estimate("150","__proto__"),null);
 assert.equal(estimateHeatLoad({mode:"unknown",area:"150",standard:"good"}),null);
});
test("OZC is explicitly provided, not derived or rated pump output",()=>{
 const v=estimateHeatLoad({mode:"ozc",ozc:"8,65",area:""});
 assert.deepEqual(v,{kind:"ozc",low:8.65,high:8.65});
 assert.match(describeHeatLoad(v),/8,65 kW/);
 for(const ozc of ["","0","-1","10000,01"])assert.equal(estimateHeatLoad({mode:"ozc",ozc}),null);
});
test("every supported profile has a positive ordered range and disclaimer",()=>{
 for(const {id} of BUILDING_STANDARDS){const r=estimate("150",id);assert.ok(r.high>=r.low&&r.low>0);assert.match(describeHeatLoad(r),/nie jest to moc znamionowa/);}
});
