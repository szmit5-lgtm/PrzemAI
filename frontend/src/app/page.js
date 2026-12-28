"use client";

import {useEffect,useMemo,useState} from "react";
import Link from "next/link";
import {Activity,ArrowUpRight,BarChart3,Bot,BriefcaseBusiness,
 Building2,CalendarDays,CheckCircle2,ChevronRight,Clock3,FileText,
 FolderKanban,Handshake,Landmark,MessageSquareText,Mic,Plus,
 RefreshCw,ShieldCheck,Wallet,Workflow,AlertCircle,Mail,TrendingUp,Calculator,ShoppingCart,MessageCircle,Search} from "lucide-react";
import Navbar from "./components/Navbar";
import {selectQuickProjects} from "@/lib/quickProjects.mjs";
import UserMenu from "./components/UserMenu";
import CompanyBankSnapshot from "./components/CompanyBankSnapshot";
import {
 getAgents,getExecutiveDashboard,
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
const readValue=(result,key)=>result.status==="fulfilled"?result.value?.[key]:null;
const agentVisuals=[
 [/financ|finans|ksef/i,Wallet,"bg-emerald-500/15 text-emerald-300"],
 [/mail|poczt/i,Mail,"bg-blue-500/15 text-blue-300"],
 [/document|dokument/i,FileText,"bg-teal-500/15 text-teal-300"],
 [/meeting|spotka/i,CalendarDays,"bg-violet-500/15 text-violet-300"],
 [/sales|sprzeda/i,ShoppingCart,"bg-amber-500/15 text-amber-300"],
 [/whatsapp/i,MessageCircle,"bg-green-500/15 text-green-300"],
 [/invest|trading|mt5|inwest/i,TrendingUp,"bg-cyan-500/15 text-cyan-300"],
 [/account|księg/i,Calculator,"bg-slate-500/15 text-slate-300"]
];
function AgentTile({agent:a}){
 const [,Icon,color]=agentVisuals.find(([pattern])=>pattern.test(String(a.key||"")+" "+String(a.name||"")))||[null,Bot,"bg-violet-500/15 text-violet-300"];
 return <Link href={a.key==="financial"?"/finance":"/agents/"+a.key} className="flex min-w-0 flex-col items-center gap-2 rounded-xl border border-white/10 bg-gradient-to-br from-[#192b43] to-[#10192e] p-3 text-center hover:border-violet-400/60">
  <span className={"rounded-xl p-2 "+color}><Icon size={23}/></span><strong className="w-full break-words text-xs">{a.name}</strong>
  <span className={"inline-flex items-center gap-1 text-[11px] "+(a.status==="RUNNING"?"text-amber-300":a.enabled?"text-emerald-300":"text-slate-400")}><i className={"h-2 w-2 rounded-full "+(a.status==="RUNNING"?"bg-amber-400":a.enabled?"bg-emerald-400":"bg-slate-500")}/>{a.status==="RUNNING"?"Pracuje":a.enabled?"Włączony":"Wyłączony"}</span>
 </Link>;
}
function CalendarPanel(){
 const [offset,setOffset]=useState(0);
 const today=new Date(),date=new Date(today.getFullYear(),today.getMonth()+offset,1),year=date.getFullYear(),month=date.getMonth();
 const start=(date.getDay()+6)%7,days=new Date(year,month+1,0).getDate();
 return <Panel className="p-3"><SectionTitle href="/meeting" link="Spotkania">Kalendarz</SectionTitle><div className="mt-3 flex items-center justify-between gap-1 text-xs"><strong className="capitalize">{date.toLocaleDateString("pl-PL",{month:"long",year:"numeric"})}</strong><div className="flex gap-1"><button type="button" aria-label="Poprzedni miesiąc" onClick={()=>setOffset(v=>v-1)} className="min-h-9 min-w-9 rounded-lg bg-white/5">‹</button><button type="button" aria-label="Następny miesiąc" onClick={()=>setOffset(v=>v+1)} className="min-h-9 min-w-9 rounded-lg bg-white/5">›</button></div></div><div className="mt-2 grid grid-cols-7 gap-1 text-center text-[11px]">{["Pn","Wt","Śr","Cz","Pt","So","Nd"].map(d=><span key={d} className="text-slate-400">{d}</span>)}{Array.from({length:start+days},(_,i)=>{const d=i-start+1;const current=offset===0&&d===today.getDate();return <span key={i} aria-current={current?"date":undefined} className={"flex aspect-square items-center justify-center rounded-full "+(current?"bg-violet-600 font-bold text-white":"text-slate-300")}>{d>0?d:""}</span>})}</div></Panel>;
}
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
 return <div role="group" aria-label="Tryb pulpitu" className="flex shrink-0 rounded-xl border border-slate-500 p-1 text-xs">
  <button type="button" aria-pressed={simpleMode} onClick={()=>switchMode(true)} className={"min-h-10 rounded-lg px-3 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-200 "+(simpleMode?"bg-blue-700 text-white":"text-slate-200 hover:bg-white/10")}>Uproszczony</button>
  <button type="button" aria-pressed={!simpleMode} onClick={()=>switchMode(false)} className={"min-h-10 rounded-lg px-3 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-200 "+(!simpleMode?"bg-blue-700 text-white":"text-slate-200 hover:bg-white/10")}>Pełny</button>
 </div>;
}
function SimpleCompanyNavigation({organization}) {
 const base="/company/"+encodeURIComponent(organization.id);
 const financeAllowed=["OWNER","ADMIN"].includes(organization.role);
 const item="flex min-h-12 min-w-0 items-center gap-2 rounded-xl border border-slate-600 bg-[#14223d] px-3 py-2 text-sm font-semibold text-slate-100 hover:bg-[#24466e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-200";
 const submenu="mt-2 grid gap-2";
 return <nav aria-label="Nawigacja uproszczona" className="mt-3 grid grid-cols-2 items-start gap-2 sm:grid-cols-3 lg:grid-cols-6">
  <a href="#dashboard-assistant-heading" className={item}><CalendarDays size={18} aria-hidden="true"/>Dzisiaj</a>
  <Link href={"/chat?firma="+encodeURIComponent(organization.id)} prefetch={false} className={item}><MessageSquareText size={18} aria-hidden="true"/>Asystent</Link>
  <Link href={base+"/investments"} prefetch={false} className={item}><FolderKanban size={18} aria-hidden="true"/>Projekty</Link>
  {financeAllowed&&<Link href={base+"/finance"} prefetch={false} className={item}><Wallet size={18} aria-hidden="true"/>Finanse</Link>}
  <details className="min-w-0">
   <summary className={item+" cursor-pointer list-none"}><MessageCircle size={18} aria-hidden="true"/><span>Komunikacja</span></summary>
   <div className={submenu}>
    {organization.role==="OWNER"&&<Link href={base+"#company-today-whatsapp"} prefetch={false} className={item}>WhatsApp firmowy · podgląd</Link>}
    <Link href="/agents/telegram" prefetch={false} className={item}>Połącz Telegram z kontem</Link>
   </div>
  </details>
  <details className="min-w-0">
   <summary className={item+" cursor-pointer list-none"}><Plus size={18} aria-hidden="true"/>Więcej</summary>
   <div className={submenu}>
    <Link href={base} prefetch={false} className={item}>Panel firmy i zespół</Link>
    {financeAllowed&&<Link href={base+"/bank"} prefetch={false} className={item}>Bank firmy</Link>}
    <Link href={base+"/documents"} prefetch={false} className={item}>Dokumenty spółki</Link>
    <Link href="/company/setup" prefetch={false} className={item}>Zarządzaj spółkami</Link>
    <Link href="/settings" prefetch={false} className={item}>Ustawienia konta</Link>
   </div>
  </details>
 </nav>;
}

export default function HomePage() {
 const [data,setData]=useState(null);
 const [organizationRows,setOrganizations]=useState(null);
 const [organizationsError,setOrganizationsError]=useState(false);
 const organizations=organizationRows||EMPTY_ORGANIZATIONS;
 const [orgProjects,setOrgProjects]=useState(null);
 const [loading,setLoading]=useState(true);
 const [errors,setErrors]=useState(0);
 const [refresh,setRefresh]=useState(0);
 const [companySearch,setCompanySearch]=useState("");
 const [simpleMode,setSimpleMode]=useState(true);
 const [primaryCompany,setPrimaryCompany]=useState("");
 const [scopeReady,setScopeReady]=useState(false);
 const selectedOrg=organizations.find(o=>o.id===primaryCompany);
 const scopedId=selectedOrg?.id||"";
 const [companyFinanceState,setCompanyFinance]=useState(null);
 const [companyFinanceError,setCompanyFinanceError]=useState("");
 const [companyReportState,setCompanyReport]=useState(null);
 useEffect(()=>{try{setPrimaryCompany(window.localStorage.getItem("przemai-primary-organization")||"");}catch{}finally{setScopeReady(true);}},[]);
 useEffect(()=>{try{setSimpleMode(window.localStorage.getItem("przemai-dashboard-mode")!=="full");}catch{}},[]);
 const switchMode=mode=>{setSimpleMode(mode);try{window.localStorage.setItem("przemai-dashboard-mode",mode?"simple":"full");}catch{}};
 useEffect(()=>{
  let active=true;
  setOrganizationsError(false);
  getOrganizations().then(result=>{
   if(!Array.isArray(result?.data))throw Error("Nieprawidłowa lista firm");
   if(active)setOrganizations(result.data);
  }).catch(()=>{if(active){setOrganizations([]);setOrganizationsError(true);}});
  return()=>{active=false;};
 },[refresh]);
 useEffect(()=>{
  if(!scopedId){setData(null);setErrors(0);setLoading(false);return;}
  if(simpleMode){setData(null);setErrors(0);setLoading(false);return;}
  let alive=true;
  setLoading(true);
  Promise.allSettled([getExecutiveDashboard(),getAgents()]).then(results=>{
   if(!alive)return;
   setErrors(results.filter(r=>r.status==="rejected").length);
   setData({
    executive:readValue(results[0],"dashboard"),
    agents:readValue(results[1],"data")||[]
   });
  }).finally(()=>{if(alive)setLoading(false);});
  return()=>{alive=false;};
 },[scopedId,refresh,simpleMode]);
 useEffect(()=>{
  if(!scopedId){setCompanyFinance(null);setCompanyReport(null);setCompanyFinanceError("");return;}
  let active=true;setCompanyFinance(null);setCompanyReport(null);setCompanyFinanceError("");
  getOrganizationFinanceAnnualReport(scopedId,new Date().getFullYear()).then(result=>{if(active)setCompanyReport({organizationId:scopedId,data:result?.data||null});}).catch(()=>{if(active)setCompanyReport(null);});
  getOrganizationFinanceSummary(scopedId).then(result=>{
   if(active)setCompanyFinance({organizationId:scopedId,data:result?.data||null});
  }).catch(error=>{if(active)setCompanyFinanceError(error?.message||"Nie można pobrać KSeF.");});
  return()=>{active=false;};
 },[scopedId,refresh]);
 const selectPrimaryCompany=id=>{
  setPrimaryCompany(id);
  try{if(id)window.localStorage.setItem("przemai-primary-organization",id);
   else {window.localStorage.removeItem("przemai-primary-organization");window.localStorage.removeItem("przemai-active-organization");}}catch{}
 };
 const agents=Array.isArray(data?.agents)?data.agents:[];
 const companyFinance=selectedOrg&&companyFinanceState?.organizationId===primaryCompany?companyFinanceState.data:null;
 const companyReport=selectedOrg&&companyReportState?.organizationId===primaryCompany?companyReportState.data:null;
 const projectScope=scopedId;
 useEffect(()=>{
  if(!scopedId){setOrgProjects(null);return;}
  let active=true;
  const orgs=organizationRows.filter(o=>o.id===scopedId);
  Promise.allSettled(orgs.map(async o=>{
   const r=await getOrganizationInvestments(o.id);
   if(!Array.isArray(r?.data?.items))throw Error("Nieprawidłowa lista inwestycji");
   return r.data.items.map(p=>({...p,company:o.displayName||o.name,organizationId:o.id}));
  })).then(results=>{if(active)setOrgProjects({scope:projectScope,items:results.flatMap(r=>r.status==="fulfilled"?r.value:[]),error:results.some(r=>r.status==="rejected")});});
  return()=>{active=false;};
 },[projectScope,organizationRows,refresh]);
 const currentProjects=orgProjects?.scope===projectScope?orgProjects:null;
 const projects=primaryCompany&&!selectedOrg?[]:currentProjects?.items||[];
 const quickProjects=selectQuickProjects(selectedOrg,scopedId,projects);
 const investmentHref=selectedOrg?"/company/"+encodeURIComponent(selectedOrg.id)+"/investments":"/company/setup";

 const summary=data?.executive?.summary||{};
 const enabled=agents.filter(a=>a.enabled).length;
 const reportRows=Array.isArray(companyReport?.rows)?companyReport.rows:[];
 const chart=useMemo(()=>months.map((label,index)=>{
   const rows=reportRows.filter(r=>r.currency==="PLN"&&r.month===index+1);
   const total=group=>rows.filter(r=>r.direction===group).reduce((s,r)=>s+Number(r.gross||0),0);
   return {label,sales:total("OUTGOING"),purchase:total("INCOMING")};
 }),[reportRows]);
 const chartMax=Math.max(1,...chart.flatMap(r=>[r.sales,r.purchase]));
 const nowMonth=new Date().getMonth();
 const shownMonths=chart.slice(0,Math.max(3,nowMonth+1));
 const filteredCompanies=organizations.filter(o=>
  (o.displayName||o.name||"").toLocaleLowerCase("pl-PL").includes(companySearch.toLocaleLowerCase("pl-PL")));
 const ready=data!==null;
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
   <section aria-labelledby="personal-title" className="rounded-3xl border border-slate-600 bg-[#14223d] p-6">
    <h1 id="personal-title" className="text-2xl font-bold sm:text-3xl">Co chcesz dziś załatwić?</h1>
    <p className="mt-2 text-sm text-slate-200">Jesteś w przestrzeni osobistej. Inwestycje, rachunki i faktury znajdziesz po wybraniu spółki.</p>
    <Link href="/chat?zakres=osobisty" prefetch={false} className="mt-4 inline-flex min-h-12 items-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-bold text-white"><MessageSquareText size={18}/> Otwórz rozmowę osobistą</Link>
   </section>
   {!simpleMode&&<section aria-label="Funkcje osobiste" className="rounded-2xl border border-slate-600 bg-[#14223d] p-4">
    <h2 className="text-base font-bold">Funkcje osobiste</h2>
    <p className="mt-1 text-sm text-slate-300">Pełny widok osobisty nie wyświetla danych spółek. Wybierz firmę, aby otworzyć jej projekty i finanse.</p>
    <div className="mt-3 grid gap-2 sm:grid-cols-2">
     <SmallLink href="/document" title="Dokumenty osobiste" icon={FileText}/>
     <SmallLink href="/settings" title="Ustawienia konta" icon={ShieldCheck}/>
    </div>
   </section>}
   <section aria-label="Przejdź do spółki" className="rounded-2xl border border-slate-600 bg-[#14223d] p-4">
    <h2 className="text-base font-bold">Przejdź do spółki</h2>
    <div className="mt-3 flex flex-wrap gap-2">
     {organizations.map(o=><button key={o.id} type="button" onClick={()=>selectPrimaryCompany(o.id)} className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-slate-500 px-3 text-left text-sm hover:bg-[#24466e]"><Building2 size={16} className="shrink-0"/><span className="min-w-0 break-words">{o.displayName||o.name}</span></button>)}
    </div>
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
     <Navbar vertical organizationId={["OWNER","ADMIN"].includes(selectedOrg?.role) ? selectedOrg.id : null}/>
    </div>
    <div className="mt-5 border-t border-white/10 pt-5">
     <p className="px-3 text-[11px] font-bold uppercase tracking-widest text-slate-400">Przestrzenie firm</p>
     <div className="mt-3 space-y-1">
      {organizations.slice(0,6).map(o=><Link href={"/company/"+encodeURIComponent(o.id)} key={o.id}
        className="flex min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-xs text-slate-300 hover:bg-white/10">
        <Building2 size={15} className="shrink-0 text-violet-300"/>
        <span className="min-w-0 truncate">{o.displayName||o.name}</span>
      </Link>)}
      {organizations.length===0&&<p className="px-3 text-xs leading-5 text-slate-400">Nie dodano jeszcze przestrzeni firmowej.</p>}
      <Link href="/company/setup" className="flex items-center gap-2 px-3 py-2 text-xs font-semibold text-violet-300"><Plus size={15}/> Zarządzaj spółkami</Link>
     </div>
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
      <UserMenu showTasks={!simpleMode} selectedCompany={scopedId} onSelectCompany={selectPrimaryCompany}/>
     </div>
    </header>
    {simpleMode?<SimpleCompanyNavigation organization={selectedOrg}/>:<div className="lg:hidden"><Navbar organizationId={["OWNER","ADMIN"].includes(selectedOrg?.role) ? selectedOrg.id : null}/></div>}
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
     className="relative isolate mt-3 grid min-w-0 gap-5 overflow-hidden rounded-3xl border border-slate-600 bg-[#14223d] px-5 py-7 text-slate-50 shadow-sm sm:px-8 sm:py-10 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,.7fr)]">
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
     <div aria-hidden="true" className="pointer-events-none relative hidden items-center justify-center lg:flex">
      <span className="absolute h-40 w-40 rounded-full border border-sky-300/15"/>
      <span className="absolute h-32 w-32 rounded-full border border-sky-200/20 shadow-[0_0_30px_rgba(56,189,248,.12)]"/>
      <span className="relative flex h-24 w-24 items-center justify-center rounded-full border border-sky-300/50 bg-gradient-to-br from-[#1d446a] to-[#152844] text-sky-200 shadow-[0_0_32px_rgba(56,189,248,.28)]"><Bot size={42} strokeWidth={1.5}/></span>
     </div>
    </section>
    <div className={"mt-4 grid min-w-0 gap-4 "+(!simpleMode?"xl:grid-cols-[minmax(0,1fr)_minmax(240px,280px)]":"")}>
    <div className="min-w-0">
    {!simpleMode&&<section aria-label="Wybór spółki" className="rounded-3xl border border-slate-600 bg-[#14223d] p-4 text-slate-50 shadow-sm sm:p-5">
     <div className="flex flex-wrap items-center gap-2">
      <span className="mr-1 text-sm font-bold text-sky-100">Spółka:</span>
      <button type="button" aria-pressed={!primaryCompany} onClick={()=>selectPrimaryCompany("")} className={"min-h-11 rounded-xl px-3 text-xs font-semibold "+(!primaryCompany?"bg-violet-600 text-white":"bg-[#1e3252] text-slate-200")}>Konto osobiste</button>
      {organizations.map(o=><div key={o.id} className={"flex items-center min-w-0 max-w-full rounded-xl border "+(o.id===primaryCompany?"border-blue-700 bg-blue-700 text-white":"border-slate-600 bg-[#111e37]")}><button type="button" aria-pressed={o.id===primaryCompany} onClick={()=>selectPrimaryCompany(o.id)} className="flex min-h-11 items-center gap-2 px-3 text-xs font-semibold"><Building2 size={16} className="shrink-0"/><span className="min-w-0 break-words">{o.displayName||o.name}</span></button><Link href={"/company/"+encodeURIComponent(o.id)} aria-label={"Otwórz panel "+(o.displayName||o.name)} className="flex min-h-11 items-center border-l border-current/15 px-2"><ArrowUpRight size={14}/></Link></div>)}
      <Link href="/company/setup" className="ml-auto flex min-h-11 items-center gap-1 text-xs font-semibold text-sky-200"><Plus size={15}/> Spółki</Link>
     </div>
     {selectedOrg&&<nav aria-label="Działania wybranej spółki" className="mt-4 grid grid-cols-1 gap-2 border-t border-slate-600 pt-4 sm:grid-cols-3">
      <Link href={"/company/"+encodeURIComponent(selectedOrg.id)} prefetch={false} className="inline-flex min-h-11 items-center rounded-xl bg-[#1b365a] px-3 text-sm font-bold text-sky-100 hover:bg-[#24466e] focus-visible:outline-2 focus-visible:outline-sky-200">Panel firmy</Link>
      <Link href={investmentHref} prefetch={false} className="inline-flex min-h-11 items-center rounded-xl bg-[#1e3252] px-3 text-sm font-semibold text-slate-100 hover:bg-[#294266] focus-visible:outline-2 focus-visible:outline-sky-200">Inwestycje</Link>
      <Link href={"/company/"+encodeURIComponent(selectedOrg.id)+"/finance"} prefetch={false} className="inline-flex min-h-11 items-center rounded-xl bg-[#1e3252] px-3 text-sm font-semibold text-slate-100 hover:bg-[#294266] focus-visible:outline-2 focus-visible:outline-sky-200">Finanse i KSeF</Link>
     </nav>}
     <p className="mt-2 text-[11px] text-slate-300">Dostępne spółki · bez niezweryfikowanej konsolidacji. Widok nie sumuje danych osobistych ani nie ujawnia danych innych kont.</p>
     {!loading&&organizations.length===0&&<p className="mt-2 text-xs text-amber-100">Nie znaleziono spółek przypisanych do konta.</p>}
     {primaryCompany&&organizations.some(o=>o.id===primaryCompany)&&<details className="mt-3 rounded-xl border border-violet-400/20 bg-[#111e37] p-3"><summary className="cursor-pointer text-sm font-semibold text-sky-100">Szczegóły synchronizacji KSeF</summary>
      <div className="flex flex-wrap items-center justify-between gap-2">
       <h3 className="text-sm font-bold">KSeF — {organizations.find(o=>o.id===primaryCompany)?.displayName||organizations.find(o=>o.id===primaryCompany)?.name}</h3>
       <Link href={"/company/"+encodeURIComponent(primaryCompany)+"/finance"} className="text-xs text-sky-200">Szczegóły finansów →</Link>
      </div>
      {companyFinanceError?<p role="status" className="mt-3 text-sm text-amber-100">{companyFinanceError} Sprawdź połączenie KSeF i uprawnienia finansowe.</p>:
       !companyFinance?<p className="mt-3 text-sm text-slate-300">Pobieranie danych finansowych…</p>:
       <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {[
         {label:"Sprzedaż KSeF (PLN, brutto)",direction:"OUTGOING"},
         {label:"Zakupy KSeF (PLN, brutto)",direction:"INCOMING"}
        ].map(item=><div key={item.direction} className="rounded-lg bg-[#14223d] p-3">
         <p className="text-xs text-slate-300">{item.label}</p>
         <p className="mt-1 text-xl font-bold">{(companyFinance.amounts?.find(a=>a.currency==="PLN"&&a.direction===item.direction)?.gross==null?"—":money(companyFinance.amounts.find(a=>a.currency==="PLN"&&a.direction===item.direction).gross))}</p>
        </div>)}
        <div className="rounded-lg bg-[#14223d] p-3"><p className="text-xs text-slate-300">Faktury KSeF</p><p className="mt-1 text-xl font-bold">{companyFinance.count??"—"}</p></div>
       </div>}
      <p className="mt-3 text-xs text-slate-300">Suma zaimportowanych faktur, nie przychód kasowy. Ostatnia aktywność agenta: {companyFinance?.sync?.lastRunAt?new Date(companyFinance.sync.lastRunAt).toLocaleString("pl-PL"):"brak danych"}.</p>
     </details>}
    </section>}
    <CompanyBankSnapshot key={selectedOrg?.id||"unselected"} company={selectedOrg||null} refreshKey={refresh}/>
    {errors>0&&<div role="status" className="mt-4 flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/5 p-3 text-sm text-amber-200">
      <AlertCircle size={18} className="mt-0.5 shrink-0"/>Nie wszystkie moduły odpowiedziały. Brakujących wartości nie zastępujemy przykładowymi danymi.
     </div>}
    <section className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
     <Metric label="Faktury z KSeF" value={companyFinance?.count??"—"} icon={FileText} accent="blue" foot="Dokumenty pobrane dla bieżącego konta"/>
     <Metric label="Faktury zakupowe PLN" value={money(companyFinance?.amounts?.find(a=>a.currency==="PLN"&&a.direction==="INCOMING")?.gross)} icon={Wallet} accent="orange" foot="Łączna wartość brutto faktur, nie płatności"/>
     <Metric label="Faktury sprzedażowe PLN" value={money(companyFinance?.amounts?.find(a=>a.currency==="PLN"&&a.direction==="OUTGOING")?.gross)} icon={BarChart3} accent="green" foot="Łączna wartość brutto faktur, nie wpływy bankowe"/>
     {!simpleMode&&<Metric label="Włączeni agenci" value={ready?enabled+" / "+agents.length:"…"} icon={Bot} accent="purple" foot="Financial Agent i agenci zleceń"/>}
    </section>
    <div className={"mt-3 grid min-w-0 gap-3 "+(simpleMode?"":"xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]")}>
     <Panel className="p-4 sm:p-5">
      <SectionTitle href={investmentHref} link="Zarządzaj inwestycjami">Kluczowe inwestycje</SectionTitle>
      <p className="mt-1 text-xs text-slate-400">Projekty dostępne na koncie</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
       {projects.map(p=><Link key={p.organizationId+":"+p.id}
        href={"/company/"+encodeURIComponent(p.organizationId)+"/investments/"+encodeURIComponent(p.id)}
        prefetch={false}
        className="flex min-h-24 min-w-0 items-center gap-3 rounded-xl border border-blue-400/20 bg-[#121b32] p-3 hover:border-violet-400/70 focus-visible:outline-2 focus-visible:outline-violet-300">
        <Building2 aria-hidden="true" size={24} className="shrink-0 text-blue-200"/>
        <div className="min-w-0 flex-1"><strong className="block break-words text-sm">{p.name}</strong><p className="break-words text-xs text-slate-400">{p.company}</p>
         {p.progress!=null&&<p className="mt-1 text-xs text-slate-300">Postęp {p.progress}%</p>}
        </div>
        <ChevronRight aria-hidden="true" size={16} className="shrink-0 text-violet-300"/>
       </Link>)}
       {projects.length===0&&<p className="py-3 text-sm text-slate-400">{organizationsError||currentProjects?.error?"Nie udało się pobrać inwestycji.":!currentProjects?"Pobieranie projektów…":"Brak dostępnych inwestycji."}</p>}
       {projects.length>0&&currentProjects?.error&&<p role="status" className="text-sm text-amber-200">Nie udało się pobrać inwestycji ze wszystkich firm.</p>}
      </div>
     </Panel>
     {!simpleMode&&<Panel className="p-4 sm:p-5">
      <SectionTitle href="/finance/reports" link="Pełne raporty">Sprzedaż i zakupy z faktur · PLN</SectionTitle>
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
    {!simpleMode&&<>
     <Panel className="mt-3 p-3"><SectionTitle href="/agents" link="Zarządzaj agentami">Agenci AI · aktywność</SectionTitle><p className="mt-1 text-xs text-slate-400">Status agentów konta · {enabled} / {agents.length} włączonych</p><div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-6">{agents.map(a=><AgentTile key={a.id} agent={a}/>)}{agents.length===0&&<p className="col-span-full py-3 text-sm text-slate-400">{loading?"Pobieranie statusów…":"Brak agentów na koncie."}</p>}</div></Panel>
    </>}
    {!simpleMode&&<section aria-label="Szybki dostęp" className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
     <SmallLink href="/chat" title="Porozmawiaj z asystentem" icon={MessageSquareText}/>
     <SmallLink href="/agents" title="Agenci AI" icon={Bot}/>
     <SmallLink href="/finance" title="Finanse i KSeF" icon={Wallet}/>
     <SmallLink href="/finance/projects" title="Projekty" icon={FolderKanban}/>
     <SmallLink href="/agents/sales" title="Agent sprzedażowy" icon={Handshake}/>
    </section>}
    {!simpleMode&&<div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-[#111c35] px-4 py-3 text-xs leading-5 text-slate-400">
     <Landmark size={17} className="shrink-0 text-slate-300"/>
     <strong className="text-slate-200">Rachunki bankowe:</strong> potwierdzone salda z zaimportowanych wyciągów firmy znajdziesz w panelu bankowym. To nie jest podgląd banku na żywo.
     <Link href="/finance" className="ml-auto font-semibold text-violet-300">Finanse <ArrowUpRight size={12} className="inline"/></Link>
    </div>}
    {!simpleMode&&<div className="mt-3 grid min-w-0 gap-3">
     <Panel className="p-4 sm:p-5">
      <SectionTitle href="/finance" link="Otwórz KSeF">KSeF i działania</SectionTitle>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
       <SmallLink href="/finance" title="Faktury KSeF" icon={FileText}/>
       <SmallLink href="/finance/reports" title="Raport finansowy" icon={BarChart3}/>
       <SmallLink href="/agents/sales" title="Agent Sprzedaży" icon={Handshake}/>
       <SmallLink href="/tasks" title="Zadania" icon={CheckCircle2}/>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3">
       <div className="rounded-xl border border-white/[.06] bg-white/[.025] p-4"><p className="text-2xl font-extrabold">{ready?(summary.openTasks??"—"):"…"}</p><p className="mt-1 text-xs text-slate-400">Otwarte zadania</p></div>
       <div className="rounded-xl border border-white/[.06] bg-white/[.025] p-4"><p className="text-2xl font-extrabold">{ready?(summary.overdueTasks??"—"):"…"}</p><p className="mt-1 text-xs text-slate-400">Po terminie</p></div>
      </div>
     </Panel>
    </div>}
    {!simpleMode&&<div className="mt-4 grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
     <Panel className="p-4 sm:p-5">
      <SectionTitle href="/chat" link="Otwórz asystenta">Asystent PrzemAI</SectionTitle>
      <p className="mt-3 text-sm leading-6 text-slate-300">Rozmawiaj z asystentem, zlecaj przygotowanie dokumentów i sprawdzaj swoje zadania.</p>
      <Link href="/chat" className="mt-4 flex min-h-14 items-center justify-between gap-3 rounded-xl border border-violet-400/25 bg-violet-500/10 px-4 text-sm text-slate-200 hover:bg-violet-500/15">
       <span>W czym mogę dziś pomóc?</span><MessageSquareText className="text-violet-300" size={19}/>
      </Link>
      <p className="mt-3 text-xs text-slate-500">Asystent nie wysyła wiadomości ani nie wykonuje przelewów bez upoważnienia.</p>
     </Panel>
     <Panel className="p-4 sm:p-5">
      <SectionTitle href="/company/setup" link="Panel grupy">Twoje spółki</SectionTitle>
      <label className="mt-3 block text-xs text-slate-400">Filtruj nazwy spółek
       <input value={companySearch} onChange={e=>setCompanySearch(e.target.value)} placeholder="Wpisz nazwę…"
        className="mt-1 block w-full rounded-xl border border-white/15 bg-[#0c1630] p-3 text-sm text-white"/>
      </label>
      <div className="mt-3 space-y-2">
       {filteredCompanies.slice(0,5).map(o=><Link href={"/company/"+encodeURIComponent(o.id)} key={o.id}
        className="flex items-center justify-between gap-3 rounded-lg bg-white/[.035] px-3 py-2 text-sm text-slate-300 hover:bg-white/10">
         <span className="min-w-0 truncate">{o.displayName||o.name}</span><ChevronRight size={16}/>
       </Link>)}
       {filteredCompanies.length===0&&<p className="py-3 text-xs text-slate-400">Brak spółek odpowiadających filtrowi.</p>}
      </div>
      <p className="mt-4 text-xs leading-5 text-slate-500">Firmy mają własne zadania i członków zespołu. Finanse dotyczą wybranego konta lub spółki — nie skonsolidowanej księgowości grupy.</p>
     </Panel>
    </div>}
    {!simpleMode&&<div className="mt-4 flex flex-wrap gap-2">
     <SmallLink href="/document" title="Dodaj dokument" icon={FileText}/>
     <SmallLink href="/meeting" title="Nowe spotkanie" icon={Mic}/>
     <SmallLink href="/agents" title="Wszyscy agenci" icon={Bot}/>
     <SmallLink href="/company/setup" title="Dodaj spółkę" icon={Plus}/>
    </div>
    }
    </div>
    {!simpleMode&&<aside aria-label="Centrum działań" className="min-w-0 space-y-4">
     <Panel className="border-violet-400/30 bg-gradient-to-br from-[#261847] to-[#131b32] p-4">
      <SectionTitle href="/chat" link="Otwórz">Asystent PrzemAI</SectionTitle>
      <Link href="/chat" className="mt-4 flex min-h-12 items-center justify-between gap-2 rounded-xl border border-violet-400/40 bg-violet-500/15 p-3 text-sm">W czym mogę pomóc?<MessageSquareText size={18}/></Link>
      <div className="mt-3 space-y-2"><SmallLink href="/finance/reports" title="Raporty finansowe" icon={BarChart3}/><SmallLink href="/finance/projects" title="Status inwestycji" icon={FolderKanban}/><SmallLink href="/tasks" title="Sprawdź zadania" icon={CheckCircle2}/></div>
     </Panel>
     <Panel className="p-4"><SectionTitle href="/tasks" link="Otwórz">Przypomnienia i zadania</SectionTitle><div className="mt-4 grid grid-cols-2 gap-2"><div className="rounded-xl bg-violet-500/10 p-3"><p className="text-xl font-bold">{ready?(summary.openTasks??"—"):"…"}</p><p className="text-xs text-slate-300">Otwarte</p></div><div className="rounded-xl bg-amber-500/10 p-3"><p className="text-xl font-bold">{ready?(summary.overdueTasks??"—"):"…"}</p><p className="text-xs text-slate-300">Po terminie</p></div></div></Panel>
     <CalendarPanel/>
     <Panel className="p-3"><SectionTitle>Przestrzenie firm</SectionTitle><div className="mt-3 space-y-2">{organizations.map(o=><SmallLink key={o.id} href={"/company/"+encodeURIComponent(o.id)} title={o.displayName||o.name} icon={Building2}/>)}</div></Panel>
    </aside>}
    </div>
    <footer className="mt-7 border-t border-white/10 pt-4 text-xs text-slate-500">
     PrzemAI · Dane rzeczywiste dostępne dla zalogowanego użytkownika · Połączenia bankowe i konsolidacja grupy wymagają integracji.
    </footer>
   </div>
  </div>
 </main>;
}
