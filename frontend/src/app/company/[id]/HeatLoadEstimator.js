"use client";
import {useState} from "react";
import {BUILDING_STANDARDS,estimateHeatLoad,describeHeatLoad} from "@/lib/heatLoadEstimate.mjs";

const control="mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-slate-500 bg-[#111e37] px-3 py-2 text-base text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200";
const number=new Intl.NumberFormat("pl-PL",{maximumFractionDigits:2});

export default function HeatLoadEstimator({applyNote}){
 const [mode,setMode]=useState("estimate");
 const [data,setData]=useState({area:"",standard:"",ozc:"",location:"",system:"",water:"",people:""});
 const [added,setAdded]=useState(false);
 const set=(key,value)=>{setAdded(false);applyNote("");setData(current=>({...current,[key]:value}));};
 const result=estimateHeatLoad({mode,...data});
 const selection=BUILDING_STANDARDS.find(item=>item.id===data.standard);
 const description=result?[
  describeHeatLoad(result),
  mode==="estimate"?"Ogrzewana powierzchnia: "+data.area+" m²; standard: "+selection.label+".":"",
  data.location.trim()?"Lokalizacja: "+data.location.trim()+".":"",
  data.system?"Instalacja: "+data.system+".":"",
  data.water?"Ciepła woda: "+data.water+(data.water==="Tak"&&data.people.trim()?" (liczba osób: "+data.people.trim()+")":"")+".":"",
 ].filter(Boolean).join("\n"):"";
 return <section className="mt-4 rounded-2xl border border-sky-500 bg-[#101c31] p-4" aria-label="Dobór mocy z danych budynku">
  <h3 className="text-lg font-bold text-sky-100">1. Ile ciepła potrzebuje budynek?</h3>
  <p className="mt-1 text-sm text-slate-300">Podaj metraż i rzeczywisty stan izolacji. Otrzymasz orientacyjny przedział mocy grzewczej, a nie gotowy dobór modelu pompy.</p>
  <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Metoda oszacowania">
   {[["estimate","Szybkie oszacowanie"],["ozc","Mam wynik OZC"]].map(([id,label])=><button type="button" key={id} aria-pressed={mode===id} onClick={()=>{setMode(id);setAdded(false);applyNote("");}} className={"min-h-11 rounded-xl border px-3 font-semibold "+(mode===id?"border-sky-300 bg-blue-700 text-white":"border-slate-500 text-sky-100")}>{label}</button>)}
  </div>
  <div className="mt-3 grid min-w-0 gap-3 md:grid-cols-2">
   {mode==="estimate"?<>
    <label className="text-sm font-semibold">Powierzchnia ogrzewana (m²)<input className={control} inputMode="decimal" maxLength={8} placeholder="np. 150" value={data.area} onChange={e=>set("area",e.target.value)}/></label>
    <label className="text-sm font-semibold">Stan ocieplenia budynku<select className={control} value={data.standard} onChange={e=>set("standard",e.target.value)}><option value="">Wybierz standard</option>{BUILDING_STANDARDS.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
   </>:<label className="text-sm font-semibold">Projektowe obciążenie cieplne z OZC (kW)<input className={control} inputMode="decimal" maxLength={10} value={data.ozc} onChange={e=>set("ozc",e.target.value)}/></label>}
   <label className="text-sm font-semibold">Miejscowość (opcjonalnie)<input className={control} maxLength={100} value={data.location} onChange={e=>set("location",e.target.value)}/></label>
   <label className="text-sm font-semibold">Rodzaj ogrzewania<select className={control} value={data.system} onChange={e=>set("system",e.target.value)}><option value="">Nie ustalono</option><option>Podłogowe</option><option>Grzejniki</option><option>Mieszane</option></select></label>
   <label className="text-sm font-semibold">Czy pompa ma podgrzewać wodę?<select className={control} value={data.water} onChange={e=>set("water",e.target.value)}><option value="">Nie ustalono</option><option>Tak</option><option>Nie</option></select></label>
   {data.water==="Tak"&&<label className="text-sm font-semibold">Liczba domowników (opcjonalnie)<input className={control} inputMode="numeric" maxLength={3} value={data.people} onChange={e=>set("people",e.target.value.replace(/[^0-9]/g,""))}/></label>}
  </div>
  <div aria-live="polite" className="mt-4 rounded-xl border border-slate-600 bg-[#14223d] p-3">
   {result?<><p className="text-sm text-slate-300">{result.kind==="estimate"?"Szacunkowe obciążenie grzewcze":"Wprowadzone obciążenie z OZC"}</p><p className="mt-1 text-2xl font-bold text-sky-100">{number.format(result.low)}{result.kind==="estimate"?"–"+number.format(result.high):""} kW</p>
   {result.kind==="estimate"&&<p className="mt-1 text-xs text-slate-300">Przelicznik {result.minWatts}–{result.maxWatts} W/m² × powierzchnia. Bez korekty lokalnej i CWU. <a className="underline" href="https://dedietrich.pl/kalkulator/" target="_blank" rel="noopener noreferrer">Źródło danych orientacyjnych</a>.</p>}
   <p className="mt-2 text-sm text-amber-100">Nie wpisujemy tego wyniku jako mocy znamionowej urządzenia. Potwierdź OZC, rzeczywistą moc pompy w mrozie przy wymaganej temperaturze zasilania oraz przygotowanie CWU.</p>
   <button type="button" disabled={added} onClick={()=>{applyNote(description);setAdded(true);}} className="mt-3 min-h-11 rounded-xl bg-blue-700 px-4 font-semibold text-white disabled:opacity-50">{added?"Dodano do zakresu":"Dodaj oszacowanie do projektu oferty"}</button>{added&&<button type="button" className="ml-2 min-h-11 rounded-xl border border-slate-500 px-3 text-sm text-sky-100" onClick={()=>{applyNote("");setAdded(false);}}>Usuń z projektu</button>}</>:<p className="text-sm text-slate-300">{mode==="estimate"?"Wybierz rzeczywisty standard i podaj 20–300 m². Budynki większe, nietypowe, pasywne oraz o nieznanym stanie wymagają OZC.":"Wpisz dodatnią wartość z obliczeń projektowych."}</p>}
  </div>
  <p className="mt-2 text-xs text-slate-400">Miejscowość, instalacja oraz liczba osób są informacją do weryfikacji doboru, nie zmieniają tego przybliżonego obliczenia. Ceny i parametry konkretnego modelu trzeba potwierdzić.</p>
 </section>;
}
