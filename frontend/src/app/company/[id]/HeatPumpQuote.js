"use client";
import {useState} from "react";
import {heatPumpQuote,quoteMoney,quotePercent} from "@/lib/heatPumpQuote.mjs";

const fields=[
 ["power","Moc pompy (kW)"],
 ["sale","Cena sprzedaży netto (zł)"],
 ["cost","Pełny koszt realizacji netto (zł)"]
];
export default function HeatPumpQuote(){
 const [values,setValues]=useState({power:"",scope:"",sale:"",cost:""});
 const {financials,draft}=heatPumpQuote(values);
 const set=(key,value)=>setValues(current=>({...current,[key]:value}));
 return <details className="mt-4 rounded-2xl border border-slate-500 bg-[#14223d] p-4 text-slate-100 sm:p-5" id="company-heat-pump-quote">
  <summary className="min-h-11 cursor-pointer py-2 text-base font-bold text-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200">Wycena pompy ciepła</summary>
  <p className="mt-1 text-sm leading-6 text-slate-300">Wpisz własną cenę i pełny koszt. Wynik jest do weryfikacji wspólnika. Formularz niczego nie wysyła ani nie zapisuje po odświeżeniu.</p>
  <div className="mt-4 grid min-w-0 grid-cols-1 gap-3 md:grid-cols-3">
   {fields.map(([id,label])=><label key={id} className="block min-w-0 text-sm font-semibold text-slate-100">
    {label}
    <input type="text" inputMode="decimal" maxLength={16} autoComplete="off" value={values[id]} onChange={event=>set(id,event.target.value)} className="mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-slate-500 bg-[#111e37] px-3 py-2 text-base text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200"/>
   </label>)}
  </div>
  <label className="mt-3 block text-sm font-semibold">Zakres prac
   <textarea rows={3} maxLength={1400} value={values.scope} onChange={event=>set("scope",event.target.value)} className="mt-1 block w-full min-w-0 rounded-xl border border-slate-500 bg-[#111e37] px-3 py-2 text-base text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200"/>
  </label>
  <div role="status" aria-live="polite" className="mt-4 rounded-xl border border-slate-500 bg-[#111e37] p-3 text-sm text-slate-100">
   {financials?<><p>Zysk na realizacji: <strong>{quoteMoney(financials.profitCents)}</strong></p><p className="mt-1">Marża od ceny sprzedaży: <strong>{quotePercent(financials.marginPercent)}</strong></p>{financials.profitCents<0&&<p className="mt-1 font-semibold text-amber-100">Cena jest poniżej wpisanego kosztu.</p>}</>:<p>Podaj prawidłową cenę sprzedaży powyżej zera i pełny koszt netto, aby obliczyć wynik.</p>}
  </div>
  {draft?<a download="Dekonica-projekt-oferty.txt" href={"data:text/plain;charset=utf-8,"+encodeURIComponent(draft)} className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-blue-700 px-4 font-bold text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200">Pobierz lokalny szkic dla klienta</a>:<p className="mt-3 text-sm text-slate-300">Uzupełnij moc, zakres i obie kwoty, aby pobrać szkic. W pliku nie ma kosztu ani marży.</p>}
 </details>;
}
