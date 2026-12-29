"use client";
import {useState} from "react";
import {heatPumpQuote,quoteMoney,quotePercent,quoteTax,printableHeatPumpQuote,energyStorageQuote,printableEnergyStorageQuote,parseQuoteCents} from "@/lib/heatPumpQuote.mjs";

import HeatLoadEstimator from "./HeatLoadEstimator";
import QuoteCostEditor from "./QuoteCostEditor";
import QuoteTechnicalDetails from "./QuoteTechnicalDetails";
import {freshQuoteCosts,detailedCost,centsInput} from "@/lib/quoteCostBreakdown.mjs";

const priceFields=[
 ["sale","Cena sprzedaży netto (zł)"],
 ["cost","Pełny koszt realizacji netto (zł)"],
 ["vat","Stawka VAT (%) – potwierdź przed ofertą"]
];
export default function HeatPumpQuote({kind="pc",inline=false}={}){
 const storage=kind==="magazyn";
 const fields=[...(storage?[["capacity","Pojemność magazynu (kWh)"],["power","Moc magazynu (kW)"]]:[["power","Moc pompy (kW)"]]),...priceFields];
 const [values,setValues]=useState({power:"",capacity:"",scope:"",sale:"",cost:"",vat:""});
 const [detailed,setDetailed]=useState(false);
 const [heatLoadNote,setHeatLoadNote]=useState("");
 const [rows,setRows]=useState(freshQuoteCosts);
 const costCents=detailed?detailedCost(rows).total:parseQuoteCents(values.cost);
 const effective={...values,scope:[heatLoadNote,values.scope].filter(Boolean).join("\n"),cost:detailed?centsInput(costCents):values.cost};
 const {financials,draft}=storage?energyStorageQuote(effective):heatPumpQuote(effective);
 const tax=quoteTax(effective);
 const printDraft=storage?printableEnergyStorageQuote(effective):printableHeatPumpQuote(effective);
 const title=storage?"Wycena magazynu energii":"Wycena pompy ciepła";
 const target=storage?"company-energy-storage-quote":"company-heat-pump-quote";
 const set=(key,value)=>setValues(current=>({...current,[key]:value}));
 const contents=<>
  {inline&&<h2 className="text-xl font-bold text-sky-100">{title}</h2>}
  <p className="mt-1 text-sm leading-6 text-slate-300">{storage?"1. Wpisz pojemność i moc":"Oszacuj obciążenie budynku, następnie wpisz potwierdzoną moc pompy"}, zakres, cenę i pełny koszt. 2. Potwierdź stawkę VAT. 3. Zweryfikuj wynik ze wspólnikiem. Formularz nie zapisuje danych po odświeżeniu, nie wysyła ofert ani nie rejestruje akceptacji.</p>
  {!storage&&<HeatLoadEstimator applyNote={setHeatLoadNote}/>}
  <div className="mt-4 grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
   {fields.map(([id,label])=><label key={id} className="block min-w-0 text-sm font-semibold text-slate-100">
    {label}
    <input type="text" inputMode="decimal" maxLength={16} autoComplete="off" value={id==="cost"&&detailed?effective.cost:values[id]} readOnly={id==="cost"&&detailed} onChange={event=>set(id,event.target.value)} className="mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-slate-500 bg-[#111e37] px-3 py-2 text-base text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200"/>
   </label>)}
  </div>
  <p className="mt-2 text-xs text-slate-300">Pełny koszt: urządzenie, osprzęt, montaż, transport, uruchomienie i inne koszty, które poniesiesz.</p>
  <QuoteCostEditor detailed={detailed} changeDetailed={setDetailed} rows={rows} setRows={setRows} costCents={costCents} applySale={sale=>set("sale",sale)}/>
  <QuoteTechnicalDetails storage={storage} appendScope={description=>setValues(current=>({...current, scope:(current.scope?current.scope+"\n":"")+description}))}/>
  <label className="mt-3 block text-sm font-semibold">Zakres prac
   <textarea rows={4} maxLength={1400} value={values.scope} onChange={event=>set("scope",event.target.value)} className="mt-1 block w-full min-w-0 rounded-xl border border-slate-500 bg-[#111e37] px-3 py-2 text-base text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200"/>
  </label>
  {effective.scope.length>1400&&<p role="alert" className="mt-2 text-sm text-amber-100">Zakres przekracza 1400 znaków. Skróć opis przed pobraniem oferty.</p>}
  {heatLoadNote&&<p className="mt-2 text-sm text-sky-100">Do wydruku dołączono aktualne oszacowanie obciążenia. Zakres dostawy i montażu wpisz osobno.</p>}
  <p className="mt-3 text-xs text-slate-300">W zakresie prac wpisz tylko informacje dla klienta, bez kosztów i marży. Kalkulator nie potwierdza jeszcze konkretnego modelu ani cen rynkowych.</p>
  <p className="mt-3 text-sm text-slate-300">Stawka VAT nie jest dobierana automatycznie. Sprawdź ją dla tej realizacji.</p>
  <div role="status" aria-live="polite" className="mt-4 rounded-xl border border-slate-500 bg-[#111e37] p-3 text-sm text-slate-100">
   <p className="font-bold text-sky-100">Tylko wewnętrznie – dla wspólników</p>
   {financials?<><p>Wynik na realizacji (przed podatkiem i pominiętymi kosztami): <strong>{quoteMoney(financials.profitCents)}</strong></p><p className="mt-1">Marża od ceny sprzedaży: <strong>{quotePercent(financials.marginPercent)}</strong></p>{financials.profitCents<0&&<p className="mt-1 font-semibold text-amber-100">Cena jest poniżej wpisanego kosztu.</p>}</>:<p>Podaj prawidłową cenę sprzedaży powyżej zera i pełny koszt netto, aby obliczyć wynik.</p>}
  </div>
  <section className="mt-4 rounded-xl border border-sky-500 bg-[#111e37] p-3 text-sm" aria-label="Cena dla klienta">
   <h3 className="font-bold text-sky-100">Cena dla klienta</h3>
   {tax?<dl className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
    <div><dt>Netto</dt><dd className="font-bold">{quoteMoney(tax.saleCents)}</dd></div>
    <div><dt>VAT ({quotePercent(tax.rateBasisPoints/100)})</dt><dd className="font-bold">{quoteMoney(tax.vatCents)}</dd></div>
    <div><dt>Brutto</dt><dd className="font-bold">{quoteMoney(tax.grossCents)}</dd></div>
   </dl>:<p className="mt-2 text-slate-300">Wpisz cenę netto i potwierdzoną stawkę VAT, aby obliczyć brutto.</p>}
   {values.scope.trim()&&draft&&printDraft?<><a download={storage?"Dekonica-Magazyn-energii-PROJEKT.html":"Dekonica-PROJEKT-oferty.html"} href={"data:text/html;charset=utf-8,"+encodeURIComponent(printDraft)} className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-blue-700 px-4 font-bold text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200">Pobierz projekt do druku / PDF</a><p className="mt-2 text-slate-300">Otwórz pobrany dokument i wybierz Drukuj → Zapisz jako PDF. Plik nie zawiera pól kosztu ani marży. Wymaga ręcznej akceptacji wspólnika; wysyłka nie jest automatyczna.</p></>:<p className="mt-3 text-slate-300">Uzupełnij {storage?"pojemność, moc":"moc"}, zakres, cenę, koszt i stawkę VAT, aby pobrać projekt.</p>}
  </section>
 </>;
 const box="mt-4 rounded-2xl border border-slate-500 bg-[#14223d] p-4 text-slate-100 sm:p-5";
 return inline?<section className={box} id={target}>{contents}</section>:<details className={box} id={target}>
  <summary className="min-h-11 cursor-pointer py-2 text-base font-bold text-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200">{title}</summary>{contents}
 </details>;
}
