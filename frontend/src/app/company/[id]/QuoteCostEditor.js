"use client";
import {quoteMoney,quotePercent} from "@/lib/heatPumpQuote.mjs";
import {lineCost,detailedCost,priceForTargetMargin,centsInput} from "@/lib/quoteCostBreakdown.mjs";

const inputClass="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-slate-500 bg-[#111e37] px-3 py-2 text-base text-white focus-visible:outline-2 focus-visible:outline-sky-200";
export default function QuoteCostEditor({detailed,changeDetailed,rows,setRows,costCents,applySale,margin,setMargin,automatic}){
 const breakdown=detailedCost(rows);
 const proposal=priceForTargetMargin(costCents,margin);
 const change=(id,key,value)=>setRows(current=>current.map(row=>row.id===id?{...row,[key]:value}:row));
 return <section className="mt-4 rounded-2xl border border-slate-600 bg-[#101c31] p-4" aria-label="Kalkulacja kosztów i marży">
  <h3 className="text-base font-bold text-sky-100">Koszty i marża</h3>
  <div role="group" aria-label="Tryb kalkulacji kosztu" className="mt-3 flex flex-wrap gap-2">
   <button type="button" aria-pressed={!detailed} onClick={()=>changeDetailed(false)} className={"min-h-11 rounded-lg border border-slate-500 px-3 font-semibold "+(!detailed?"bg-blue-700 text-white":"text-slate-200")}>Szybka wycena</button>
   <button type="button" aria-pressed={detailed} onClick={()=>changeDetailed(true)} className={"min-h-11 rounded-lg border border-slate-500 px-3 font-semibold "+(detailed?"bg-blue-700 text-white":"text-slate-200")}>Szczegółowy kosztorys</button>
  </div>
  {detailed&&<>
   <p className="mt-3 text-sm text-slate-300">Wpisz ilość i cenę jednostkową netto. Zaznacz „Nie dotyczy” tylko dla pozycji niewchodzących w zakres. Puste pole nie jest zerem.</p>
   <div className="mt-3 space-y-3">
    {rows.map(row=><fieldset key={row.id} className="rounded-xl border border-slate-600 p-3">
     <legend className="px-1 text-sm font-bold">{row.label}</legend>
     <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={row.skip} onChange={event=>change(row.id,"skip",event.target.checked)} className="h-5 w-5"/> Nie dotyczy</label>
     {!row.skip&&<div className="grid min-w-0 grid-cols-2 gap-3">
      <label className="text-sm">Ilość<input aria-label={row.label+" – ilość"} className={inputClass} inputMode="decimal" maxLength={16} value={row.quantity} onChange={event=>change(row.id,"quantity",event.target.value)}/></label>
      <label className="text-sm">Cena jednostkowa netto<input aria-label={row.label+" – cena jednostkowa netto"} className={inputClass} inputMode="decimal" maxLength={16} value={row.unit} onChange={event=>change(row.id,"unit",event.target.value)}/></label>
     </div>}
     <p className="mt-2 text-sm text-slate-300">Razem: <strong>{lineCost(row)===null?"brak danych":quoteMoney(lineCost(row))}</strong></p>
    </fieldset>)}
   </div>
   <p role="status" className="mt-3 rounded-xl bg-[#14223d] p-3 font-bold">{breakdown.total!==null?"Pełny koszt netto: "+quoteMoney(breakdown.total):breakdown.missing?"Do uzupełnienia: "+breakdown.missing+" pozycji":"Suma przekracza zakres kalkulatora"}</p>
  </>}
  <div className="mt-4 grid min-w-0 items-end gap-3 sm:grid-cols-2">
   <label className="text-sm font-bold">Docelowa marża (%)<input className={inputClass} inputMode="decimal" maxLength={6} value={margin} onChange={event=>setMargin(event.target.value)} placeholder="np. 20"/></label>
   <button type="button" disabled={proposal===null||automatic} onClick={()=>{if(proposal!==null)applySale(centsInput(proposal));}} className="min-h-11 rounded-xl bg-blue-700 px-3 font-semibold text-white hover:bg-blue-600 disabled:opacity-40">{automatic?"Cena przelicza się automatycznie":"Użyj wyliczonej ceny netto"}</button>
  </div>
  <p className="mt-2 text-sm text-slate-300">{proposal===null?"Podaj pełny koszt większy od zera i marżę od 0 do poniżej 100%.":"Proponowana cena netto: "+quoteMoney(proposal)}. Marża liczona od ceny sprzedaży, nie od kosztu.</p>
 </section>;
}
