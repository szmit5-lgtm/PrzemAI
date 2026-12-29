import test from "node:test";
import assert from "node:assert/strict";
import {authorizedSearchContext,documentResults,invoiceResult,scanInvoiceBatch,readFinanceSearchTarget,validateInvoicePage,MAX_SEARCH_PAGES} from "../src/lib/dashboardSearch.mjs";
const A={id:"A",role:"OWNER",status:"ACTIVE"}, B={id:"B",role:"MEMBER",status:"ACTIVE"};
const row=(id,patch={})=>({id,invoiceNumber:"FV/"+id,direction:"INCOMING",sellerName:"TADMAR Sp. z o.o.",sellerNip:"1234567890",buyerName:"Nasza firma",issueDate:"2026-11-02T00:00:00Z",...patch});
const response=(rows,offset=0,hasMore=false)=>({success:true,data:{items:rows,limit:100,offset,hasMore}});
const status=async()=>({success:true,data:{linked:true,canView:true}});
test("Tadmar name, NIP, invoice/KSeF number, authorized accounting project, accents and exact link",()=>{
 const r=invoiceResult(row("abc"),"tadmar","A",110);
 assert.equal(r.counterparty,"TADMAR Sp. z o.o.");assert.equal(r.href,"/company/A/finance?strona=3&faktura=abc#faktura-abc");
 assert.deepEqual(readFinanceSearchTarget("?strona=3&faktura=abc"),{page:2,id:"abc"});
 assert.equal(invoiceResult(row("abc"),"1234567890 FV/abc","A",0).id,"abc");
 assert.equal(invoiceResult(row("abc",{direction:"OUTGOING",buyerName:"ŁÓDŹ"}),"lodz","A",0).id,"abc");
 assert.equal(invoiceResult(row("abc",{project:{name:"Mielno"}}),"mielno","A",0).id,"abc");
 assert.equal(invoiceResult(row("abc",{ksefNumber:"KSEF-TEST"}),"ksef-test","A",0).id,"abc");
 assert.equal(invoiceResult(row("abc",{organizationId:"B"}),"tadmar","A",0),null);
 assert.equal(invoiceResult(row(".."),"tadmar","A",0),null);
 assert.equal(invoiceResult(row("abc"),"niepasuje","A",0),null);
 for(const q of ["?strona=-1&faktura=abc","?strona=5001&faktura=abc","?strona=2&faktura=..","?strona=01.1&faktura=abc"])assert.deepEqual(readFinanceSearchTarget(q),{page:0,id:null});
});
test("company document search only OWNER/ADMIN, names only, scoped endpoint, malformed/foreign/duplicate rows omitted",()=>{
 const r={success:true,items:[{id:"a",name:"Umowa TADMAR.pdf"},{id:"foreign",name:"Tadmar.pdf",organizationId:"B"},{id:"d",name:"Tadmar.pdf"},{id:"d",name:"Tadmar 2.pdf"},{id:"c",name:"Inna.pdf",content:"Tadmar"}]};
 assert.deepEqual(documentResults(A,"A",r,"tadmar"),{items:[{id:"a",name:"Umowa TADMAR.pdf",href:"/company/A/documents#plik-a"}],incomplete:true});
 assert.equal(documentResults(B,"B",r,"tadmar"),null);
 assert.equal(documentResults(A,"B",r,"tadmar"),null);
 assert.equal(documentResults({...A,role:"ADMIN"},"A",{success:true,items:[]},"tadmar").items.length,0);
 assert.equal(documentResults(A,"A",{success:true,data:{items:[]}},"tadmar"),null);
});
test("all pages are verified; match on later page, only scoped GETs, no fallback",async()=>{
 const calls=[];const first=Array.from({length:100},(_,i)=>row("a"+i,{sellerName:"Other"}));
 const result=await scanInvoiceBatch({org:A,id:"A",query:"tadmar",checkStatus:status,loadPage:async(id,o)=>{calls.push([id,o.offset,o.limit]);return o.offset===0?response(first,0,true):response([row("target")],100);}});
 assert.deepEqual(calls,[["A",0,100],["A",100,100]]);
 assert.equal(result.items.length,1);assert.equal(result.items[0].href,"/company/A/finance?strona=3&faktura=target#faktura-target");
 assert.equal(result.next,null);assert.equal(result.scanned,101);
});
test("bounded batches; explicit continuation, recheck authorization; deny/unknown never query list",async()=>{
 let count=0,checks=0;
 const options={org:A,id:"A",query:"tadmar",checkStatus:async()=>{checks++;return status()},loadPage:async(id,o)=>{count++;return response(Array.from({length:100},(_,i)=>row("item-"+(o.offset+i),{sellerName:i===0?"Tadmar":"Other"})),o.offset,true);}};
 const r=await scanInvoiceBatch(options);
 assert.equal(count,MAX_SEARCH_PAGES);assert.equal(r.next,1000);assert.equal(r.items.length,10);
 const r2=await scanInvoiceBatch({...options,start:r.next,previous:r.items});assert.equal(checks,2);assert.equal(r2.items.length,20);
 const denied=await scanInvoiceBatch({...options,start:r.next,previous:r.items,checkStatus:async()=>({success:true,data:{linked:true,canView:false}}),loadPage:()=>assert.fail("no permission")});
 assert.equal(denied.status,"denied");assert.deepEqual(denied.items,[]);
 const unlinked=await scanInvoiceBatch({...options,checkStatus:async()=>({success:true,data:{linked:false,canView:false}}),loadPage:()=>assert.fail("unlinked")});
 assert.equal(unlinked.status,"unlinked");
 await assert.rejects(scanInvoiceBatch({...options,checkStatus:async()=>({data:{canView:true}}),loadPage:()=>assert.fail("invalid status")}));
 await assert.rejects(scanInvoiceBatch({...options,id:"B",loadPage:()=>assert.fail("foreign")}));
 assert.equal(authorizedSearchContext(B,"B"),true);
});
test("page schema fail-closed, abort late result and mid-search access refusal",async()=>{
 for(const r of [response([row("same"),row("same")]),response([row("a",{organizationId:"B"})]),response([],0,true),response([],1),{success:true,data:[]}])assert.throws(()=>validateInvoicePage(r,"A",0));
 const controller=new AbortController();let resolve;
 const request=scanInvoiceBatch({org:A,id:"A",query:"tadmar",signal:controller.signal,checkStatus:status,
  loadPage:()=>new Promise(r=>resolve=r)});
 await new Promise(r=>setImmediate(r));controller.abort();resolve(response([row("ab")]));await assert.rejects(request,{name:"AbortError"});
 const first=Array.from({length:100},(_,i)=>row("a"+i));
 await assert.rejects(scanInvoiceBatch({org:A,id:"A",query:"tadmar",checkStatus:status,loadPage:async(id,o)=>{if(o.offset)throw Object.assign(Error("Denied"),{status:403});return response(first,0,true);}}),{status:403});
});
