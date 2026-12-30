import test from "node:test";
import assert from "node:assert/strict";
import {freshQuoteCosts,lineCost,detailedCost,priceForTargetMargin,centsInput} from "../src/lib/quoteCostBreakdown.mjs";
test("detailed cost requires explicit rows, never assumes missing is zero",()=>{
 const rows=freshQuoteCosts();
 assert.deepEqual(detailedCost(rows),{total:null,missing:8});
 rows[0]={...rows[0],quantity:"2",unit:"12 000,50"};
 for(let i=1;i<8;i++)rows[i]={...rows[i],skip:true};
 assert.deepEqual(detailedCost(rows),{total:2400100,missing:0});
 rows[1]={...rows[1],skip:false};
 assert.deepEqual(detailedCost(rows),{total:null,missing:1});
 assert.equal(lineCost({quantity:"1,5",unit:"10,01"}),1502);
 assert.equal(lineCost({quantity:"0",unit:"100"}),null);
 assert.equal(lineCost({quantity:"2",unit:"0"}),0);
 assert.equal(lineCost({quantity:"1",unit:"100",skip:true}),0);
});
test("target margin differs from markup; ceiling rounding, invalid and overflow fail closed",()=>{
 assert.equal(priceForTargetMargin(8000000,"20"),10000000);
 assert.equal(priceForTargetMargin(10001,"20"),12502);
 assert.equal(priceForTargetMargin(10000,"0"),10000);
 for(const margin of ["","100","-2","100,01","20%"])assert.equal(priceForTargetMargin(10000,margin),null);
 assert.equal(priceForTargetMargin(0,"20"),null);
 assert.equal(priceForTargetMargin(99999999999,"20"),null);
 assert.equal(centsInput(12502),"125,02");
 assert.equal(centsInput(null),"");
});
