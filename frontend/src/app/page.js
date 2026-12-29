"use client";

import {useEffect,useMemo,useState} from "react";
import Link from "next/link";
import {Activity,ArrowUpRight,BarChart3,Bot,BriefcaseBusiness,
 Building2,CalendarDays,CheckCircle2,ChevronRight,Clock3,FileText,
 FolderKanban,Handshake,Landmark,MessageSquareText,Mic,Plus,
 RefreshCw,ShieldCheck,Wallet,Workflow,AlertCircle,Mail,TrendingUp,Calculator,ShoppingCart,MessageCircle,Search} from "lucide-react";
import Navbar from "./components/Navbar";
import {selectQuickProjects} from "@/lib/quickProjects.mjs";
import {readCompanySelection,rememberCompanySelection,activeCompanyForId} from "@/lib/companyNavigation.mjs";
import UserMenu from "./components/UserMenu";
import CompanyBankSnapshot from "./components/CompanyBankSnapshot";
import CompanyToday from "./components/CompanyToday";
import DashboardCalendar from "./components/DashboardCalendar";
import DashboardProjectSearch from "./components/DashboardProjectSearch";
import {verifiedDashboardProjects} from "@/lib/dashboardDay.mjs";
import {
 getOrganizations,getOrganizationInvestments,getOrganizationFinanceSummary,getOrganizationFinanceAnnualReport
} from "@/lib/api";

const EMPTY_ORGANIZATIONS=[];
const months=["Sty","Lut","Mar","Kwi","Maj","Cze","Lip","Sie","Wrz","Paź","Lis","Gru"];
const money=(value,currency="PLN")=>{
 if(value==null||value==="")return "—";
 const n=Number(value);
 return Number.isFinite(n)?new Intl.NumberFormat("pl-PL",
  {style:"currency",currency,maximumFractionDigits:0}).format(n):"—";
};
function Panel({children,className=""}) {
 return <section className={"min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-[#101a30] shadow-[0_12px_35px_rgba(0,0,0,.16)] "+className}>{children}</section>;
}
function SectionTitle({children,href,link="Pokaż wszystkie"}) {
 return <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
  <h2 className="break-words text-base font-bold sm:text-lg">{children}</h2>
  {href&&<Link href={href} className="inline-flex items-center gap-1 text-xs font-semibold text-violet-300 hover:text-violet-200">{link}<ArrowUpRight size={13}/></Link>}
 </div>;
}
function Metric({label,value,icon:Icon,foot,accent="blue"}) {
 const theme={
  blue:"bg-blue-500/20 text-blue-200",green:"bg-emerald-500/20 text-emerald-200",
  purple:"bg-violet-500/20 text-violet-200",orange:"bg-amber-500/20 text-amber-200"
 }[accent];
 return <Panel className={"p-3 "+({blue:"border-blue-400/30 bg-gradient-to-br from-blue-950 to-[#101b31]",green:"border-emerald-400/30 bg-gradient-to-br from-emerald-950 to-[#101b31]",purple:"border-violet-400/30 bg-gradient-to-br from-violet-950 to-[#101b31]",orange:"border-amber-400/30 bg-gradient-to-br from-amber-950/80 to-[#101b31]"}[accent])}>
  <div className="flex min-w-0 items-center gap-3">
   <span className={"shrink-0 rounded-xl p-2.5 "+theme}><Icon size={23}/></span>
   <div className="min-w-0"><p className="text-xs font-medium text-slate-200">{label}</p><p className="mt-1 break-words text-xl font-extrabold tracking-tight tabular-nums text-white xl:text-2xl">{value}</p></div>
  </div>
  <p className="mt-2 text-[11px] leading-4 text-slate-300">{foot}<span className="ml-1 text-[10px] text-slate-400">· DANE Z SYSTEMU</span></p>
 </Panel>;
}
function SmallLink({href,title,icon:Icon}) {
 return <Link href={href} className="flex min-h-12 min-w-0 items-center gap-2 rounded-xl border border-white/10 bg-[#1b2745] px-3 text-xs font-semibold text-slate-200 hover:border-violet-400/40 hover:bg-[#26375d]">
  <Icon size={17} className="shrink-0 text-violet-300"/>
  <span className="min-w-0 break-words">{title}</span>
  <ChevronRight size={14} className="ml-auto shrink-0 text-slate-500"/>
 </Link>;
}
function DashboardModeSwitch({simpleMode,switchMode}) {
 return <div role="group" aria-label="Tryb pulpitu" className="flex max-w-full flex-wrap rounded-xl border border-slate-500 p-1 text-sm">
  <button type="button" aria-pressed={simpleMode} onClick={()=>switchMode(true)} className={"min-h-11 rounded-lg px-3 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-200 "+(simpleMode?"bg-blue-700 text-white":"text-slate-200 hover:bg-white/10")}>Uproszczony</button>
  <button type="button" aria-pressed={!simpleMode} onClick={()=>switchMode(false)} className={"min-h-11 rounded-lg px-3 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-200 "+(!simpleMode?"bg-blue-700 text-white":"text-slate-200 hover:bg-white/10")}>Pełny</button>
 </div>;
}
function SimpleCompanyNavigation({organization}) {
 const base="/company/"+encodeURIComponent(organization.id);
 const financeAllowed=["OWNER","ADMIN"].includes(organization.role);
 const item="flex min-h-12 min-w-0 items-center gap-2 rounded-xl border border-slate-600 bg-[#14223d] px-3 py-2 text-sm font-semibold text-slate-100 hover:bg-[#24466e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-200";
 const submenu="mt-2 grid gap-2";
 return <nav aria-label="Nawigacja uproszczona" className="mt-3 grid grid-cols-2 items-start gap-2 sm:grid-cols-3 lg:grid-cols-6">
  <a href="#dashboard-company-today" className={item}><CalendarDays size={18} aria-hidden="true"/>Dzisiaj</a>
  <Link href={"/chat?firma="+encodeURIComponent(organization.id)} prefetch={false} className={item}><MessageSquareText size={18} aria-hidden="true"/>Asystent</Link>
  <Link href={base+"/investments"} prefetch={false} className={item}><FolderKanban size={18} aria-hidden="true"/>Projekty</Link>
  {financeAllowed&&<Link href={base+"/finance"} prefetch={false} className={item}><Wallet size={18} aria-hidden="true"/>Finanse</Link>}
  <Link href={base+"/sales"} prefetch={false} className={item}><Handshake size={18} aria-hidden="true"/>Sprzedaż</Link>
  <details className="min-w-0">
   <summary className={item+" cursor-pointer list-none"}><Plus size={18} aria-hidden="true"/>Więcej</summary>
   <div className={submenu}>
    <Link href={base} prefetch={false} className={item}>Panel firmy i zespół</Link>
    {financeAllowed&&<Link href={base+"/bank"} prefetch={false} className={item}>Bank firmy</Link>}
    <Link href={base+"/documents"} prefetch={false} className={item}>Dokumenty spółki</Link>
    <Link href={"/company/setup?firma="+encodeURIComponent(organization.id)} prefetch={false} className={item}>Zarządzaj spółkami</Link>
    <Link href="/settings" prefetch={false} className={item}>Ustawienia konta</Link>
   </div>
  </details>
 </nav>;
}

export default function HomePage() {
 const [organizationRows,setOrganizations]=useState(null);
 const [organizationsError,setOrganizationsError]=useState(false);
 const organizations=organizationRows||EMPTY_ORGANIZATIONS;
 const [orgProjects,setOrgProjects]=useState(null);
 const [refresh,setRefresh]=useState(0);
 const [simpleMode,setSimpleMode]=useState(true);
 const [primaryCompany,setPrimaryCompany]=useState("");
 const [scopeReady,setScopeReady]=useState(false);
 const selectedOrg=organizations.find(o=>o.id===primaryCompany);
 const scopedId=selectedOrg?.id||"";
 const [companyFinanceState,setCompanyFinance]=useState(null);
 const [companyReportState,setCompanyReport]=useState(null);
 useEffect(()=>{try{setPrimaryCompany(readCompanySelection(window.localStorage));}catch{}finally{setScopeReady(true);}},[]);
 useEffect(()=>{try{setSimpleMode(window.localStorage.getItem("przemai-dashboard-mode")!=="full");}catch{}},[]);
 const switchMode=mode=>{setSimpleMode(mode);try{window.localStorage.setItem("przemai-dashboard-mode",mode?"simple":"full");}catch{}};
 useEffect(()=>{
  let active=true;
  setOrganizationsError(false);
  getOrganizations().then(result=>{
   if(!Array.isArray(result?.data))throw Error("Nieprawidłowa lista firm");
   if(active)setOrganizations(result.data.filter(o=>o.status==="ACTIVE"));
  }).catch(()=>{if(active){setOrganizations([]);setOrganizationsError(true);}});
  return()=>{active=false;};
 },[refresh]);
 useEffect(()=>{
  if(!scopedId){setCompanyFinance(null);setCompanyReport(null);return;}
  let active=true;setCompanyFinance(null);setCompanyReport(null);
  const scope={organizationId:scopedId,revision:refresh};
  getOrganizationFinanceAnnualReport(scopedId,new Date().getFullYear()).then(result=>{
   if(active)setCompanyReport({...scope,data:result?.data||null});
  }).catch(()=>{if(active)setCompanyReport({...scope,data:null});});
  getOrganizationFinanceSummary(scopedId).then(result=>{
   if(active)setCompanyFinance({...scope,data:result?.data||null});
  }).catch(()=>{if(active)setCompanyFinance({...scope,data:null,error:"Nie można pobrać KSeF."});});
  return()=>{active=false;};
 },[scopedId,refresh]);
 const selectPrimaryCompany=id=>{
  if(id&&!activeCompanyForId(organizations,id))return;
  setOrgProjects(null);
  setPrimaryCompany(id);
  rememberCompanySelection(window.localStorage,id);
 };
 const currentFinance=selectedOrg&&companyFinanceState?.organizationId===scopedId&&companyFinanceState.revision===refresh?companyFinanceState:null;
 const currentReport=selectedOrg&&companyReportState?.organizationId===scopedId&&companyReportState.revision===refresh?companyReportState:null;
 const companyFinance=currentFinance?.data||null;
 const companyFinanceError=currentFinance?.error||"";
 const companyReport=currentReport?.data||null;
 const projectScope=scopedId;
 const projectRole=selectedOrg?.role;
 useEffect(()=>{
  if(!scopedId){setOrgProjects(null);return;}
  let active=true;
  const orgs=organizationRows.filter(o=>o.id===scopedId);
  Promise.allSettled(orgs.map(async o=>{
   const r=await getOrganizationInvestments(o.id);
   const result=verifiedDashboardProjects(o,r?.data);
   if(!result)throw Error("Nieprawidłowa lista inwestycji");
   return result;
  })).then(results=>{if(active)setOrgProjects({scope:projectScope,role:projectRole,revision:refresh,items:results.flatMap(r=>r.status==="fulfilled"?r.value.items:[]),incomplete:results.some(r=>r.status==="fulfilled"&&r.value.incomplete),error:results.some(r=>r.status==="rejected")});});
  return()=>{active=false;};
 },[projectScope,projectRole,organizationRows,refresh]);
 const currentProjects=orgProjects?.scope===projectScope&&orgProjects.role===projectRole&&orgProjects.revision===refresh?orgProjects:null;
 const projects=primaryCompany&&!selectedOrg?[]:currentProjects?.items||[];
 const quickProjects=selectQuickProjects(selectedOrg,scopedId,projects);
 const remainingProjects=projects.filter(p=>!quickProjects.some(q=>q.id===p.id&&q.organizationId===p.organizationId));

 const reportRows=Array.isArray(companyReport?.rows)?companyReport.rows:[];
 const chart=useMemo(()=>months.map((label,index)=>{
   const rows=reportRows.filter(r=>r.currency==="PLN"&&r.month===index+1);
   const total=group=>rows.filter(r=>r.direction===group).reduce((s,r)=>s+Number(r.gross||0),0);
   return {label,sales:total("OUTGOING"),purchase:total("INCOMING")};
 }),[reportRows]);
 const chartMax=Math.max(1,...chart.flatMap(r=>[r.sales,r.purchase]));
 const nowMonth=new Date().getMonth();
 const shownMonths=chart.slice(0,Math.max(3,nowMonth+1));
 const loading=organizationRows===null||Boolean(scopedId&&(!currentFinance||!currentReport));
 const companyHref="/company/"+encodeURIComponent(scopedId);
 if(!scopeReady||primaryCompany&&organizationRows===null)return <main className="min-h-screen bg-[#080e20] p-6 text-slate-100"><p role="status">Ustalanie zakresu pulpitu…</p></main>;
 if(!scopedId)return <main className="min-h-screen bg-[#080e20] p-4 text-slate-100 sm:p-8">
  <div className="mx-auto max-w-4xl space-y-4">
   <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-600 bg-[#14223d] p-4">
    <strong>PrzemAI · Konto osobiste</strong>
    <div className="flex min-w-0 flex-wrap items-center gap-3">
     <DashboardModeSwitch simpleMode={simpleMode} switchMode={switchMode}/>
     <UserMenu showTasks={false} selectedCompany="" onSelectCompany={selectPrimaryCompany}/>
    </div>
   </header>
   <section aria-labelledby="personal-title" className="grid gap-4 rounded-3xl border border-slate-600 bg-[#14223d] p-6 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
    <div>
    <h1 id="personal-title" className="text-2xl font-bold sm:text-3xl">Co chcesz dziś załatwić?</h1>
    <p className="mt-2 text-sm text-slate-200">Jesteś w przestrzeni osobistej. Inwestycje, rachunki i faktury znajdziesz po wybraniu spółki.</p>
    <Link href="/chat?zakres=osobisty" prefetch={false} className="mt-4 inline-flex min-h-12 items-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-bold text-white"><MessageSquareText size={18}/> Otwórz rozmowę osobistą</Link>
    </div><div className="min-w-0 rounded-2xl border border-slate-600 bg-[#101a30] p-3"><DashboardCalendar/><p className="mt-2 text-xs text-slate-300">Kalendarz osobisty: brak potwierdzonego połączenia ze spotkaniami.</p></div>
   </section>
   {!simpleMode&&<section aria-label="Funkcje osobiste" className="rounded-2xl border border-slate-600 bg-[#14223d] p-4">
    <h2 className="text-base font-bold">Funkcje osobiste</h2>
    <p className="mt-1 text-sm text-slate-300">Pełny widok osobisty nie wyświetla danych spółek. Wybierz firmę, aby otworzyć jej projekty i finanse.</p>
    <div className="mt-3 grid gap-2 sm:grid-cols-2">
     <SmallLink href="/document" title="Dokumenty osobiste" icon={FileText}/>
     <SmallLink href="/settings" title="Ustawienia konta" icon={ShieldCheck}/>
    </div>
   </section>}
   <section aria-label="Wybór przestrzeni" className="rounded-2xl border border-slate-600 bg-[#14223d] p-4">
    <h2 className="text-base font-bold">Twoje spółki</h2>
    <p className="mt-2 text-sm text-slate-300">Aby pracować w firmie, użyj przełącznika „Przełącz firmę” u góry. Dane osobiste pozostają osobno.</p>
    <Link href="/company/setup" prefetch={false} className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-500 px-3 text-sm font-semibold">Zarządzaj spółkami</Link>
    {organizationRows===null&&<p role="status" className="text-sm text-slate-300">Pobieranie listy spółek…</p>}
    {organizationsError&&<button type="button" onClick={()=>setRefresh(v=>v+1)} className="min-h-11 text-sm text-sky-200 underline">Nie udało się pobrać spółek. Spróbuj ponownie.</button>}
    {organizationRows&&!organizationsError&&!organizations.length&&<p className="text-sm text-slate-300">Brak dostępnych spółek.</p>}
   </section>
  </div>
 </main>;
 return <main className="min-h-screen min-w-0 overflow-x-clip bg-[#080e20] text-slate-100">
  <div className={"mx-auto grid min-h-screen min-w-0 "+(simpleMode?"max-w-[1500px]":"max-w-[2200px] lg:grid-cols-[205px_minmax(0,1fr)]")}>
   {!simpleMode&&<aside className="hidden min-w-0 border-r border-violet-300/10 bg-gradient-to-b from-[#11152e] to-[#080e20] px-3 py-5 lg:flex lg:flex-col">
    <Link href="/" className="flex items-center gap-3 px-3 py-2 text-xl font-black tracking-tight">
     <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-fuchsia-500 to-violet-700"><svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true"><path d="M9 9h16a10 10 0 0 1 0 20h-8v7H9V21h16a3 3 0 0 0 0-6H9Z" fill="white"/><path d="M9 9l8 6v6H9Z" fill="#c4b5fd"/></svg></span>
     <span>Przem<span className="text-violet-300">AI</span><span className="ml-1 text-sm text-violet-400">2.0</span><span className="block text-[10px] font-medium text-slate-400">Asystent biznesowy AI</span></span>
    </Link>
    <div className="mt-4 border-t border-white/10 pt-5">
     <Navbar vertical organizationId={selectedOrg.id}/>
    </div>
    <div className="mt-auto rounded-2xl border border-violet-400/20 bg-[#1a2545] p-4">
     <div className="flex items-center gap-2 text-sm font-bold"><ShieldCheck size={17} className="text-emerald-300"/> PrzemAI</div>
     <p className="mt-2 text-xs leading-5 text-slate-300">Dane i uprawnienia są przypisane do konta. Bank wymaga osobnej integracji.</p>
    </div>
   </aside>}
   <div className="min-w-0 px-3 pb-9 pt-4 sm:px-6 lg:px-7 2xl:px-5">
    <header className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-600 bg-[#14223d] px-4 py-3 text-slate-50 shadow-sm sm:px-5">
     <div className="flex min-w-0 items-center gap-3">
      <span className="rounded-xl bg-violet-500/15 p-2 text-violet-300 lg:hidden"><Bot size={21}/></span>
      <div className="min-w-0">
       <p className="truncate text-sm font-bold sm:text-base">PrzemAI <span className="ml-2 font-normal text-slate-400">Panel operacyjny</span></p>
       <p className="truncate text-[11px] text-slate-400">Agenci · Finanse · Inwestycje</p>
      </div>
     </div>
     <div className="flex flex-wrap items-center gap-3">
      <DashboardModeSwitch simpleMode={simpleMode} switchMode={switchMode}/>
      <UserMenu showTasks={false} selectedCompany={scopedId} onSelectCompany={selectPrimaryCompany}/>
     </div>
     <DashboardProjectSearch key={JSON.stringify([scopedId,selectedOrg.role,selectedOrg.status,refresh])} organization={selectedOrg} scopedId={scopedId} projects={currentProjects}/>
    </header>
    {simpleMode?<SimpleCompanyNavigation organization={selectedOrg}/>:<div className="lg:hidden"><Navbar organizationId={selectedOrg.id}/></div>}
    {quickProjects.length>0&&<section aria-labelledby="quick-projects-heading"
     className="mt-3 rounded-2xl border border-slate-600 bg-[#14223d] p-3 sm:px-4">
     <h2 id="quick-projects-heading" className="text-sm font-bold text-slate-50">Moje projekty</h2>
     <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3 sm:max-w-3xl">
      {quickProjects.map(p=><li key={p.organizationId+":"+p.id} className="min-w-0">
       <Link href={"/company/"+encodeURIComponent(p.organizationId)+"/investments/"+encodeURIComponent(p.id)}
        prefetch={false}
        className="flex min-h-11 items-center justify-between gap-1 rounded-xl border border-slate-500 bg-[#1b365a] px-2 py-2 text-sm font-bold text-slate-50 hover:bg-[#24466e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200 sm:px-3">
        <span className="min-w-0 break-words">{p.name}<span className="block text-xs font-normal text-slate-200">{p.company}</span></span>
        <ChevronRight aria-hidden="true" size={16} className="shrink-0 text-sky-200"/>
       </Link>
      </li>)}
     </ul>
    </section>}
    <section aria-labelledby="dashboard-assistant-heading"
     className="relative isolate mt-3 grid min-w-0 gap-5 overflow-hidden rounded-3xl border border-slate-600 bg-[#14223d] px-5 py-7 text-slate-50 shadow-sm sm:px-8 sm:py-10 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
     <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-32 -z-10 h-80 w-80 rounded-full bg-sky-500/15 blur-3xl"/>
     <div className="min-w-0">
      <p className="text-xs font-bold uppercase tracking-[.17em] text-sky-200">Dzień dobry · Pulpit PrzemAI</p>
      <h1 id="dashboard-assistant-heading" className="mt-2 break-words text-3xl font-bold tracking-tight text-slate-50 sm:text-4xl">Co chcesz dziś załatwić?</h1>
      <p className="mt-2 max-w-md text-sm leading-6 text-slate-200">Zacznij od pytania o sprawę, która jest dziś dla Ciebie ważna. Nie musisz wybierać agenta.</p>
      <div className="mt-5 flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
       <Link href={"/chat?firma="+encodeURIComponent(scopedId)} prefetch={false}
        className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-bold text-white transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-200 sm:w-auto">
        <MessageSquareText aria-hidden="true" size={18}/> {selectedOrg?"Zapytaj o "+(selectedOrg.displayName||selectedOrg.name):"Otwórz rozmowę"} <ArrowUpRight aria-hidden="true" size={16}/>
       </Link>
       <button type="button" onClick={()=>setRefresh(v=>v+1)} disabled={loading}
        className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-slate-500 bg-[#14223d] px-4 text-sm font-semibold text-slate-100 hover:bg-[#1e3252] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-200 disabled:opacity-60 sm:w-auto">
        <RefreshCw aria-hidden="true" size={16} className={loading?"motion-safe:animate-spin":""}/>{loading?"Ładowanie…":"Odśwież dane"}
       </button>
      </div>
     </div>
     <CompanyToday key={JSON.stringify([scopedId,selectedOrg.role,selectedOrg.status,refresh])} organization={selectedOrg}/>
    </section>
    <div className="mt-4 min-w-0">
    <div className="min-w-0">
    <p className="mt-2 text-xs text-slate-400">Zakres: {selectedOrg.displayName||selectedOrg.name}. Widok nie sumuje danych osobistych ani nie ujawnia danych innych kont.</p>
    {companyFinanceError&&<p role="status" className="mt-2 text-sm text-amber-100">{companyFinanceError} Sprawdź integrację KSeF w Finansach.</p>}
    <CompanyBankSnapshot key={selectedOrg?.id||"unselected"} company={selectedOrg||null} refreshKey={refresh}/>

    <section className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
     <Metric label="Faktury z KSeF" value={companyFinance?.count??"—"} icon={FileText} accent="blue" foot="Dokumenty pobrane dla bieżącego konta"/>
     <Metric label="Faktury zakupowe PLN" value={money(companyFinance?.amounts?.find(a=>a.currency==="PLN"&&a.direction==="INCOMING")?.gross)} icon={Wallet} accent="orange" foot="Łączna wartość brutto faktur, nie płatności"/>
     <Metric label="Faktury sprzedażowe PLN" value={money(companyFinance?.amounts?.find(a=>a.currency==="PLN"&&a.direction==="OUTGOING")?.gross)} icon={BarChart3} accent="green" foot="Łączna wartość brutto faktur, nie wpływy bankowe"/>
    </section>
    <div className={"mt-3 grid min-w-0 gap-3 "+(simpleMode||(!remainingProjects.length&&quickProjects.length)?"":"xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]")}>
     {(remainingProjects.length>0||quickProjects.length===0)&&<Panel className="p-4 sm:p-5">
      <SectionTitle>{quickProjects.length?"Pozostałe inwestycje":"Kluczowe inwestycje"}</SectionTitle>
      <p className="mt-1 text-xs text-slate-400">Projekty dostępne na koncie</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
       {remainingProjects.map(p=><Link key={p.organizationId+":"+p.id}
        href={"/company/"+encodeURIComponent(p.organizationId)+"/investments/"+encodeURIComponent(p.id)}
        prefetch={false}
        className="flex min-h-24 min-w-0 items-center gap-3 rounded-xl border border-blue-400/20 bg-[#121b32] p-3 hover:border-violet-400/70 focus-visible:outline-2 focus-visible:outline-violet-300">
        <Building2 aria-hidden="true" size={24} className="shrink-0 text-blue-200"/>
        <div className="min-w-0 flex-1"><strong className="block break-words text-sm">{p.name}</strong><p className="break-words text-xs text-slate-400">{p.company}</p>
         {p.progress!=null&&<p className="mt-1 text-xs text-slate-300">Postęp {p.progress}%</p>}
        </div>
        <ChevronRight aria-hidden="true" size={16} className="shrink-0 text-violet-300"/>
       </Link>)}
       {projects.length===0&&<p className="py-3 text-sm text-slate-400">{organizationsError||currentProjects?.error?"Nie udało się pobrać inwestycji.":!currentProjects?"Pobieranie projektów…":currentProjects.incomplete?"Brak potwierdzonych projektów w dostępnych danych.":"Brak dostępnych inwestycji."}</p>}
       {projects.length>0&&currentProjects?.incomplete&&<p role="status" className="text-sm text-amber-200">Lista projektów może być niepełna.</p>}
      </div>
     </Panel>}
     {!simpleMode&&<Panel className="p-4 sm:p-5">
      <SectionTitle href={companyHref+"/finance/reports"} link="Pełne raporty">Sprzedaż i zakupy z faktur · PLN</SectionTitle>
      <p className="mt-1 text-xs text-slate-400">{new Date().getFullYear()} · miesiące · brutto · nie są to przepływy pieniężne</p>
      {reportRows.length===0?<div className="mt-3 flex min-h-[150px] items-center justify-center rounded-xl border border-dashed border-white/10 text-sm text-slate-400">{loading?"Pobieranie zestawienia…":(primaryCompany&&!companyReport?"Nie udało się pobrać zestawienia KSeF wybranej firmy lub brak uprawnień.":"Brak danych faktur do wykresu.")}</div>:
      <div className="mt-3 min-w-0 overflow-x-auto">
       <div className="flex h-36 min-w-[250px] items-end gap-1.5 border-b border-white/15 pb-3 sm:gap-2">
        {shownMonths.map(v=><div key={v.label} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-2">
         <div className="flex h-28 w-full items-end justify-center gap-1">
          <div title={v.label+" sprzedaż "+money(v.sales)} style={{height:Math.max(0,v.sales/chartMax*100)+"%"}}
           className="w-3 max-w-[22px] min-w-[5px] rounded-t bg-violet-500 sm:w-5"/>
          <div title={v.label+" zakupy "+money(v.purchase)} style={{height:Math.max(0,v.purchase/chartMax*100)+"%"}}
           className="w-3 max-w-[22px] min-w-[5px] rounded-t bg-emerald-400 sm:w-5"/>
         </div><span className="text-[10px] font-semibold text-slate-400">{v.label}</span>
        </div>)}
       </div>
       <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-300">
        <span><i className="mr-2 inline-block h-2.5 w-2.5 rounded-sm bg-violet-500"/>Faktury sprzedażowe</span>
        <span><i className="mr-2 inline-block h-2.5 w-2.5 rounded-sm bg-emerald-400"/>Faktury zakupowe</span>
       </div>
      </div>}
     </Panel>}
    </div>
    {!simpleMode&&<p className="mt-3 text-xs text-slate-400">Agenci · brak danych spółki. Liczniki konta nie dotyczą tej spółki; potwierdzone salda z zaimportowanych wyciągów znajdują się w Finansach.</p>}
    </div>
    </div>
    <footer className="mt-7 border-t border-white/10 pt-4 text-xs text-slate-500">
     PrzemAI · Dane rzeczywiste dostępne dla zalogowanego użytkownika · Połączenia bankowe i konsolidacja grupy wymagają integracji.
    </footer>
   </div>
  </div>
 </main>;
}
