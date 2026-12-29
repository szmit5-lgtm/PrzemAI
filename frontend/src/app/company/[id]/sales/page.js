"use client";
import {Suspense,useEffect,useState} from "react";
import Link from "next/link";
import {useParams,useSearchParams} from "next/navigation";
import {ArrowLeft,Handshake,FileText} from "lucide-react";
import Navbar from "../../../components/Navbar";
import UserMenu from "../../../components/UserMenu";
import HeatPumpQuote from "../HeatPumpQuote";
import QuoteCatalogImport from "../QuoteCatalogImport";
import {SalesQuoteChoices} from "../../../components/SalesQuoteLinks";
import {canUseDekonicaQuotes,normalizeQuoteType} from "@/lib/salesQuoteAccess.mjs";
import {getOrganization} from "@/lib/api";

export default function CompanySalesPage(){
 const {id}=useParams();
 return <Suspense fallback={<p role="status">Otwieram sprzedaż…</p>}><CompanySalesScope key={id} id={id}/></Suspense>;
}
function CompanySalesScope({id}){
 const [company,setCompany]=useState(null);
 const [catalog,setCatalog]=useState({version:0,entries:[]});
 const requested=useSearchParams().get("wycena");
 const [selected,setSelected]=useState(()=>normalizeQuoteType(requested));
 useEffect(()=>{setSelected(normalizeQuoteType(requested));},[requested]);
 const [error,setError]=useState("");
 const [loading,setLoading]=useState(true);
 useEffect(()=>{
  let active=true;
  getOrganization(id).then(result=>{
   if(result?.success!==true||result?.data?.id!==id||result.data.status!=="ACTIVE")throw Error("Nie można potwierdzić dostępu do tej spółki.");
   if(active)setCompany(result.data);
  }).catch(()=>{if(active)setError("Nie można potwierdzić dostępu do sprzedaży tej spółki.");})
  .finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
 },[id]);
 const base="/company/"+encodeURIComponent(id);
 const canQuote=canUseDekonicaQuotes(company);
 return <main className="min-h-screen min-w-0 overflow-x-clip bg-[#080e20] px-3 py-5 pb-28 text-slate-100 sm:px-6 lg:px-8">
  <div className="mx-auto w-full max-w-7xl">
   <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#111c35] p-4">
    <Link href={base} className="inline-flex items-center gap-2 text-sm font-bold text-violet-200"><ArrowLeft size={17}/> Panel firmy</Link><UserMenu/>
   </header>
   <Navbar/>
   {loading&&<p role="status">Sprawdzam dostęp do spółki…</p>}
   {error&&<p role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4">{error}</p>}
   {company&&<section className="rounded-3xl border border-slate-600 bg-[#14223d] p-5 sm:p-7">
    <p className="flex items-center gap-2 text-sm font-semibold text-sky-200"><Handshake size={18}/> Przestrzeń firmowa</p>
    <h1 className="mt-2 text-3xl font-bold">Sprzedaż — {company.displayName||company.name}</h1>
    <p className="mt-3 text-sm text-slate-300">Oferty i faktury tej spółki. Nie wyświetlamy zadań ogólnego agenta sprzedaży, dopóki nie ma odrębnej historii i uprawnień dla spółek.</p>
    {canQuote?<><QuoteCatalogImport catalog={catalog} onImport={entries=>setCatalog(current=>({version:current.version+1,entries}))}/><SalesQuoteChoices selected={selected} onSelect={setSelected}/>
     <div hidden={selected!=="pc"}><HeatPumpQuote key={id+"-pc"} kind="pc" catalog={catalog} inline/></div>
     <div hidden={selected!=="magazyn"}><HeatPumpQuote key={id+"-magazyn"} kind="magazyn" catalog={catalog} inline/></div>
    </>:<p className="mt-4 text-sm text-slate-300">Brak dostępnego kalkulatora ofert dla tej spółki lub roli.</p>}
    <Link href={base+"/finance"} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-500 px-4 font-semibold text-sky-100"><FileText size={17}/> Faktury sprzedażowe i KSeF</Link>
    <p className="mt-4 text-xs text-slate-400">Nie uruchamiamy automatycznych wysyłek ani nie przenosimy danych innej firmy.</p>
   </section>}
  </div>
 </main>;
}
