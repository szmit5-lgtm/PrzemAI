import test from "node:test";
import assert from "node:assert/strict";
import {filterWhatsAppHistory, normalizeContactNumber} from "../src/lib/whatsappHistory.mjs";
const rows=[{id:"1",contactWaId:"48123456789",text:"Zgłoszenie Mielno: nieszczelność"},
 {id:"2",contactWaId:"49123456789",text:"Odbiór gotowy"},{id:"3",contactWaId:null,text:null}];
test("search works on text, Polish accents and phone; no network call",()=>{
 assert.deepEqual(filterWhatsAppHistory(rows,"zgloszenie"),[rows[0]]);
 assert.deepEqual(filterWhatsAppHistory(rows,"NIESZCZELNOSC"),[rows[0]]);
 assert.deepEqual(filterWhatsAppHistory(rows,"+48 123-456-789"),[rows[0]]);
 assert.deepEqual(filterWhatsAppHistory(rows,"49"),[rows[1]]);
 assert.deepEqual(filterWhatsAppHistory(rows,""),rows);
 assert.deepEqual(filterWhatsAppHistory(rows,"unknown"),[]);
});
test("contact number permits ordinary display formatting only",()=>{
 assert.equal(normalizeContactNumber("+48 123 456 789"),"48123456789");
 for(const v of ["", "abc", "+48123456789&contact=49123456789","12",{}, "1".repeat(21)])assert.equal(normalizeContactNumber(v),null);
});
