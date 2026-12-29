"use client";
import {useState} from "react";
const input="mt-1 min-h-11 w-full min-w-0 rounded-xl border border-slate-500 bg-[#111e37] px-3 py-2 text-sm text-white";
export default function QuoteTechnicalDetails({storage,appendScope}){
 const [values,setValues]=useState({variant:"",model:"",one:"",two:"",three:"",four:"",source:""});
 const [added,setAdded]=useState(false);
 const set=(key,value)=>{setAdded(false);setValues(current=>({...current,[key]:value}));};
 const fields=storage?
  [["model","Producent i model / konfiguracja"],["one","Pojemność nominalna (kWh) – jeżeli znana"],["two","Przyłącze / istniejąca PV / falownik"],["three","Cel: autokonsumpcja, backup, redukcja mocy"],["four","EMS, zabezpieczenia, warunki instalacji"]]:
  [["model","Producent i model pompy ciepła"],["one","OZC / potwierdzone obciążenie cieplne (kW)"],["two","Temperatura zasilania i rodzaj instalacji"],["three","Istniejące źródło ciepła / CWU / zasobnik"],["four","Lokalizacja, warunki montażu i punkt biwalentny"]];
 function append(){
  const entries=[["Wariant",values.variant],...fields.map(([id,label])=>[label,values[id]])].filter(([,v])=>v.trim()).map(([label,v])=>label+": "+v.trim());
  if(entries.length){appendScope(entries.join("\n"));setAdded(true);}
 }
 return <details className="mt-4 rounded-2xl border border-slate-600 bg-[#101c31] p-4">
  <summary className="min-h-11 cursor-pointer py-2 font-bold text-sky-100">Dane techniczne i wariant oferty (opcjonalne)</summary>
  <p className="mt-2 text-sm text-slate-300">{storage?"Do doboru magazynu potrzebny jest rzeczywisty profil zużycia, wymagany czas pracy i parametry przyłącza. Pojemność i moc muszą być potwierdzone.":"Dobór pompy zacznij od OZC, warunków pracy i temperatury zasilania, nie wyłącznie od metrażu."} Nie wyliczamy fikcyjnego doboru ani cen katalogowych.</p>
  <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
   <label className="text-sm">Wariant<select className={input} value={values.variant} onChange={e=>set("variant",e.target.value)}><option value="">Wybierz wariant</option><option>Standard</option><option>Premium</option><option>Indywidualny</option></select></label>
   {fields.map(([id,label])=><label key={id} className="text-sm">{label}<input className={input} maxLength={160} value={values[id]} onChange={e=>set(id,e.target.value)}/></label>)}
   <label className="text-sm">Źródło ceny / data wyceny dostawcy (wewnętrznie)<input className={input} maxLength={160} value={values.source} onChange={e=>set("source",e.target.value)} placeholder="Nr oferty i data"/></label>
  </div>
  <button type="button" onClick={append} disabled={added||![values.variant,...fields.map(([id])=>values[id])].some(v=>v.trim())} className="mt-3 min-h-11 rounded-lg border border-slate-500 px-3 font-semibold text-sky-100 disabled:opacity-40">{added?"Dodano do zakresu":"Dodaj parametry do zakresu oferty"}</button>
  <p className="mt-2 text-xs text-slate-400">Źródło ceny pozostaje wewnętrzne; parametry można dopisać do opisu dla klienta. Przed zatwierdzeniem zweryfikuj dane z instalatorem.</p>
 </details>;
}
