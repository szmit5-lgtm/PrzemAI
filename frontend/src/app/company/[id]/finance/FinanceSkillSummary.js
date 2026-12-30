"use client";
import {useEffect,useRef,useState} from "react";
import {getFinanceSkillSummary} from "@/lib/api";
import {skillView,validYear,validSkillScope,skillError} from "@/lib/financeSkillView.mjs";
const value=(v,c)=>v===null||c===null?"Brak danych":v+" "+c;
const subtotal=(v,c,missing)=>value(v,c)+(missing===null?" · kompletność nieznana":missing>0?" · braki: "+missing:"");
export default function FinanceSkillSummary({scope,organizationId}){
 const [year,setYear]=useState(String(new Date().getFullYear()));
 const [result,setResult]=useState(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const pending=useRef(null);
 useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
 function reset(next){pending.current?.abort();pending.current=null;setYear(next);setResult(null);setBusy(false);setError("");}
 async function load(){
  const y=Number(year);
  if(!validSkillScope(scope,organizationId)||!validYear(y)||busy)return;
  pending.current?.abort();const controller=new AbortController();pending.current=controller;
  setResult(null);setError("");setBusy(true);
  try{
   const response=await getFinanceSkillSummary(organizationId,y,controller.signal);
   if(pending.current===controller&&!controller.signal.aborted)setResult(skillView(response,organizationId,y));
  }catch(failure){if(pending.current===controller&&!controller.signal.aborted)setError(skillError(failure));}
  finally{if(pending.current===controller){pending.current=null;setBusy(false);}}
 }
 if(!validSkillScope(scope,organizationId))return null;
 return <section className="mt-5 rounded-2xl border border-sky-400/30 bg-[#14223d] p-4" aria-label="Podsumowanie finansów">
  <h2 className="text-lg font-bold">Podsumowanie finansów</h2>
  <p className="mt-2 text-sm text-slate-300">Podgląd z zapisanych danych, bez odpowiedzi modelu AI. Dostępność zależy od wdrożenia i uprawnień.</p>
  <div className="mt-3 flex flex-wrap items-end gap-3">
   <label className="text-sm">Rok faktur<input className="mt-1 block min-h-11 w-24 rounded-lg border border-slate-400 bg-[#111c35] px-2" type="number" min="2020" max="2100" value={year} onChange={event=>reset(event.target.value)}/></label>
   <button type="button" disabled={busy||!validYear(Number(year))} onClick={load} className="min-h-11 rounded-xl bg-blue-700 px-4 font-bold disabled:opacity-50">{busy?"Pobieranie…":"Podsumowanie finansów"}</button>
  </div>
  <p role="status" aria-live="polite" className="mt-2 text-sm text-slate-300">{busy?"Pobieranie podsumowania…":result?"Podsumowanie gotowe. Wyniki poniżej.":""}</p>
  {error&&<p role="alert" className="mt-3 text-amber-100">{error}</p>}
  {result&&<div className="mt-4 space-y-4 text-sm">
   <h3 className="font-bold">Faktury · {year} · {result.invoiceStatus==="unavailable"?"Źródło niedostępne":"KSeF spółki (data wystawienia)"}</h3>
   {!result.rows.length&&<p>Brak dostępnych danych faktur. To nie oznacza zera.</p>}
   {result.rows.map((r,i)=><div key={i} className="rounded-lg border border-slate-600 p-3 break-words"><strong>{r.month} · {r.direction==="INCOMING"?"Zakupy":"Sprzedaż"} · {r.currency}</strong><p>Liczba faktur: {r.count??"Brak danych"}</p><p>Netto: {subtotal(r.net,r.currency,r.missingNet)}</p><p>VAT: {subtotal(r.vat,r.currency,r.missingVat)}</p><p>Brutto: {subtotal(r.gross,r.currency,r.missingGross)}</p></div>)}
   <h3 className="font-bold">Bank · {result.bankStatus==="stored-data"?"Ostatni zapisany wyciąg banku spółki":"Źródło niedostępne lub brak danych"}</h3>
   {!result.balances.length&&<p>Brak dostępnych sald. To nie oznacza zera.</p>}
   {result.balances.map((r,i)=><p key={i}>Rachunek {r.account??"—"} · {r.date?value(r.balance,r.currency):"Brak potwierdzonego salda"} · data salda: {r.date??"Brak danych"}</p>)}
   {result.limited&&<p role="status">Lista ograniczona; nie jest kompletnym zestawieniem.</p>}
   <p className="text-slate-300">Kwoty faktur mogą być częściowe; nie oznaczają płatności ani zysku. Salda nie są danymi na żywo ani saldami na wybrany rok. Waluty pozostają rozdzielone.</p>
  </div>}
 </section>;
}
