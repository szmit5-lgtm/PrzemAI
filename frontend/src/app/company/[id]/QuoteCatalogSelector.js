"use client";
import {useState} from "react";
import {quoteMoney} from "@/lib/heatPumpQuote.mjs";
import {catalogExpired} from "@/lib/quoteCatalog.mjs";
export default function QuoteCatalogSelector({entries,applyPackage}){
 const [selected,setSelected]=useState("");
 const entry=entries.find(x=>x.id===selected);
 if(!entries.length)return null;
 const expired=catalogExpired(entry);
 return <section className="mt-4 rounded-2xl border border-sky-500 bg-[#101c31] p-4" aria-label="Wybór z firmowego cennika">
  <h3 className="font-bold text-sky-100">Pakiet z firmowego cennika</h3>
  <label className="mt-2 block text-sm font-semibold">Wybierz model lub wariant
   <select className="mt-1 min-h-11 w-full min-w-0 rounded-xl border border-slate-500 bg-[#111e37] px-3 text-white" value={selected} onChange={e=>setSelected(e.target.value)}>
    <option value="">Wybierz z cennika</option>{entries.map(x=><option key={x.id} value={x.id}>{x.model} · {x.power} kW{x.capacity?" · "+x.capacity+" kWh":""}</option>)}
   </select>
  </label>
  {entry&&<div className="mt-3 rounded-xl bg-[#14223d] p-3 text-sm text-slate-300">
   <p className="font-semibold text-sky-100">Koszt netto: {quoteMoney(entry.costCents)} · sprzedaż netto: {quoteMoney(entry.saleCents)}</p>
   <p>Marża {entry.margin}% · VAT {entry.vat}%</p>
   <p>Źródło: {entry.source} · ważne do {entry.validUntil}</p>
   <p className="mt-1 whitespace-pre-wrap break-words">Zakres: {entry.scope}</p>
   {expired&&<p role="alert" className="mt-2 text-amber-100">Cena nieważna. Wczytaj aktualny cennik.</p>}
   <button type="button" disabled={expired} onClick={()=>{if(!catalogExpired(entry))applyPackage(entry);}} className="mt-3 min-h-12 rounded-xl bg-blue-700 px-4 font-bold text-white disabled:opacity-40">Zastosuj pakiet i potwierdź VAT</button>
   <p className="mt-2 text-xs">Zastąpi bieżące dane wyceny tego typu. Zweryfikuj zakres i stawkę VAT dla inwestycji oraz parametry urządzenia, w tym moc dostępną przy mrozie. Nie jest to automatyczny dobór techniczny.</p>
  </div>}
 </section>;
}
