"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {useParams} from "next/navigation";
import {ArrowLeft,Building2,CheckCircle2,Clock3,ExternalLink,
 Globe2,Plus,RefreshCw,ShieldCheck,Users,Wallet,Copy,Check,
 AlertTriangle,Palette,BriefcaseBusiness,FileText} from "lucide-react";
import Navbar from "../../components/Navbar";
import UserMenu from "../../components/UserMenu";
import WhatsAppRoutineReplies from "./WhatsAppRoutineReplies";
import CompanyTodayWhatsApp from "./CompanyTodayWhatsApp";
import HeatPumpQuote from "./HeatPumpQuote";
import CompanyDocuments from "./CompanyDocuments";
import {rememberCompanySelection} from "@/lib/companyNavigation.mjs";
import DocumentScopeSwitcher from "../../components/DocumentScopeSwitcher";
import {
 getOrganizationWorkspace,createOrganizationTask,changeOrganizationTaskStatus,
 getOrganizationMembers,inviteOrganizationMember,revokeOrganizationMember,activateOrganizationMember,
 updateOrganizationBrand,requestOrganizationDomain,getOrganizationDomainInstructions,
 verifyOrganizationDomain
} from "@/lib/api";
const statuses={TODO:"Do zrobienia",IN_PROGRESS:"W trakcie",DONE:"Zakończone"};
const roles={OWNER:"Właściciel",ADMIN:"Administrator",MEMBER:"Pracownik"};
const tabs=[["tasks","Zadania firmowe"],["documents","Dokumenty"],["team","Zespół"],["brand","Wygląd i logo"],["domain","Domena"]];
const date=value=>{
 if(!value)return "—";
 const d=new Date(value);
 return Number.isNaN(d.getTime())?"—":d.toLocaleDateString("pl-PL");
};
export default function CompanyWorkspace(){
 const {id}=useParams();
 return <CompanyWorkspaceScope key={id} id={id}/>;
}
function CompanyWorkspaceScope({id}){
 const [data,setData]=useState(null);
 const [members,setMembers]=useState([]);
 const [tab,setTab]=useState("tasks");
 const [taskFilter,setTaskFilter]=useState("ALL");
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [refresh,setRefresh]=useState(0);
 const [title,setTitle]=useState("");
 const [description,setDescription]=useState("");
 const [dueDate,setDueDate]=useState("");
 const [priority,setPriority]=useState("MEDIUM");
 const [displayName,setDisplayName]=useState("");
 const [logoUrl,setLogoUrl]=useState("");
 const [logoUploadError,setLogoUploadError]=useState("");
 const [logoReading,setLogoReading]=useState(false);
 const [accentColor,setAccentColor]=useState("#8b5cf6");
 const [memberEmail,setMemberEmail]=useState("");
 const [memberRole,setMemberRole]=useState("MEMBER");
 const [hostname,setHostname]=useState("");
 const [dnsRecord,setDnsRecord]=useState(null);
 const [dnsBusy,setDnsBusy]=useState("");
 const scopedData=!loading&&data?.revision===refresh&&data.payload?.company?.id===id?data.payload:null;
 const org=scopedData?.company;
 const tasks=scopedData?.tasks||[];
 const openTasks=tasks.filter(t=>t.status!=="DONE");
 const urgentTasks=openTasks.filter(t=>["HIGH","URGENT"].includes(t.priority));
 const visibleTasks=taskFilter==="OPEN"?openTasks:taskFilter==="ALL"?tasks:tasks.filter(t=>t.status===taskFilter);
 const isAdmin=["OWNER","ADMIN"].includes(org?.role);
 const isOwner=org?.role==="OWNER";
 useEffect(()=>{
  if(!id)return;
  let active=true;setLoading(true);setData(null);setMembers([]);setError("");
  getOrganizationWorkspace(id).then(async r=>{
   if(!active)return;
   if(r?.data?.company?.id!==id)throw Error("Brak danych wybranej firmy.");
   setData({revision:refresh,payload:r.data});
   const company=r.data.company;
   setDisplayName(company.displayName||company.name);
   setLogoUrl(company.logoUrl||"");
   setAccentColor(company.accentColor||"#8b5cf6");
   rememberCompanySelection(window.localStorage,id);
   if(["OWNER","ADMIN"].includes(company.role)){
    try{
     const result=await getOrganizationMembers(id);
     if(active)setMembers(Array.isArray(result?.data)?result.data:[]);
    }catch{/* Membership visibility is optional for members. */}
   }
  }).catch(e=>{if(active)setError(e.message||"Nie udało się otworzyć firmy.");})
   .finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
 },[id,refresh]);

 async function mutate(fn,message){
  if(busy)return;
  setBusy(true);setError("");setNotice("");
  try{await fn();setNotice(message);setRefresh(n=>n+1);}
  catch(e){setError(e.message||"Nie udało się wykonać operacji.");}
  finally{setBusy(false);}
 }
 function submitTask(e){
  e.preventDefault();
  mutate(async()=>{
   await createOrganizationTask(id,{title,description,priority,dueDate});
   setTitle("");setDescription("");setDueDate("");setPriority("MEDIUM");
  },"Zadanie zostało dodane do tej firmy.");
 }
 function selectLogoFile(event){
  const file=event.target.files?.[0];
  event.target.value="";
  if(!file)return;
  if(!["image/png","image/jpeg","image/webp"].includes(file.type)){
   setLogoUploadError("Wybierz obraz PNG, JPG lub WEBP.");
   return;
  }
  if(file.size<1||file.size>512*1024){
   setLogoUploadError("Logo może mieć maksymalnie 512 KB. Zmniejsz obraz przed przesłaniem.");
   return;
  }
  setLogoReading(true);setLogoUploadError("");
  const reader=new FileReader();
  reader.onload=()=>{
   const value=reader.result;
   if(typeof value==="string" && /^data:image\/(png|jpeg|webp);base64,/.test(value)){
    setLogoUrl(value);
   }else{
    setLogoUploadError("Nie udało się odczytać obrazu.");
   }
   setLogoReading(false);
  };
  reader.onerror=()=>{setLogoReading(false);setLogoUploadError("Nie udało się odczytać pliku.");};
  reader.readAsDataURL(file);
 }
 function saveBrand(e){
  e.preventDefault();
  if(logoReading)return;
  mutate(()=>updateOrganizationBrand(id,{displayName,logoUrl,accentColor}),
    "Wygląd i nazwa firmy zostały zapisane.");
 }
 function invite(e){
  e.preventDefault();
  mutate(async()=>{
   await inviteOrganizationMember(id,{email:memberEmail.trim(),role:memberRole});
   setMemberEmail("");
  },"Dostęp do firmy został nadany bez konieczności akceptacji przez pracownika.");
 }
 function requestDomain(e){
  e.preventDefault();
  mutate(async()=>{
   const result=await requestOrganizationDomain(id,hostname.trim());
   setDnsRecord(result.data);
   setHostname("");
  },"Domena została zgłoszona. Dodaj rekord TXT i wykonaj weryfikację.");
 }
 async function showDNS(domain){
  setDnsBusy(domain.id);setError("");
  try{
   const r=await getOrganizationDomainInstructions(id,domain.id);
   setDnsRecord(r.data);
  }catch(e){setError(e.message||"Nie można pobrać instrukcji DNS.");}
  finally{setDnsBusy("");}
 }
 async function verifyDNS(domain){
  setDnsBusy(domain.id);setError("");setNotice("");
  try{
   await verifyOrganizationDomain(id,domain.id);
   setNotice("Potwierdzono własność domeny. Pozostaje konfiguracja domeny na hostingu i certyfikatu SSL.");
   setRefresh(n=>n+1);
  }catch(e){setError(e.message||"Rekord TXT nie został znaleziony.");}
  finally{setDnsBusy("");}
 }

 return <main className="min-h-screen min-w-0 overflow-x-clip bg-[#080e20] px-3 py-5 text-slate-50 sm:px-6 lg:px-8">
  <div className="mx-auto w-full max-w-7xl min-w-0">
   <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-600 bg-[#14223d] p-4">
    <Link href={"/company/setup?firma="+encodeURIComponent(id)} className="inline-flex items-center gap-2 text-sm font-bold text-violet-100"><ArrowLeft size={18}/> Wszystkie firmy</Link><UserMenu/>
   </header>
   <Navbar/>
   {loading&&<p className="mt-7 text-sm text-slate-300">Otwieram przestrzeń firmy…</p>}
   {error&&<p role="alert" className="mt-5 rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-100">{error}</p>}
   {notice&&<p role="status" className="mt-5 rounded-xl border border-emerald-400/20 bg-emerald-400/10 p-4 text-sm text-emerald-200">{notice}</p>}
   {org&&<>
    <section aria-labelledby="company-welcome-title" className="mt-6 rounded-3xl border border-slate-600 bg-[#14223d] px-5 py-7 shadow-sm sm:px-8 sm:py-10">
     <p className="text-sm font-bold text-sky-200">Dzień dobry</p>
     <h1 id="company-welcome-title" className="mt-2 text-3xl font-bold tracking-tight text-slate-50 sm:text-4xl">Co chcesz dziś załatwić?</h1>
     <p className="mt-3 max-w-xl text-sm leading-6 text-slate-200">Sprawdź zadania i sprawy firmy albo przejdź do asystenta.</p>
     <Link href={"/chat?firma="+encodeURIComponent(id)} prefetch={false} aria-describedby="company-chat-handoff" className="mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-blue-700 px-5 text-sm font-bold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200 sm:w-auto">Zapytaj PrzemAI</Link>
     <p id="company-chat-handoff" className="mt-2 text-xs leading-5 text-slate-300">Otworzysz rozmowę w zakresie <strong>{org.displayName||org.name}</strong>. Nic nie zostanie wysłane automatycznie.</p>
    </section>
    <section className="mt-4 min-w-0 overflow-hidden rounded-3xl border border-slate-600 bg-gradient-to-br from-[#1a2c4c] to-[#101c33] p-4 sm:p-7">
     <div className="flex min-w-0 flex-wrap items-center gap-4">
      {org.logoUrl?<img src={org.logoUrl} alt={"Logo "+(org.displayName||org.name)}
       className="h-16 w-16 shrink-0 rounded-2xl bg-white object-contain p-1"/>:
       <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-slate-500 bg-violet-500/20">
        <Building2 size={29} className="text-violet-100"/></span>}
      <div className="min-w-0 flex-1">
       <p className="text-xs font-bold uppercase tracking-widest text-violet-200">Przestrzeń firmowa</p>
       <h2 className="mt-2 break-words text-xl font-bold sm:text-2xl">{org.displayName||org.name}</h2>
       <p className="mt-2 text-xs text-slate-300">{org.slug} · {roles[org.role]||org.role} · Twoje konto osobiste pozostaje oddzielne</p>
      </div>
      <button type="button" onClick={()=>setRefresh(x=>x+1)}
       className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-500 px-3 text-sm"><RefreshCw size={16}/> Odśwież</button>
     </div>
     <div className="mt-5 flex min-w-0 items-start gap-3 rounded-xl border border-amber-300/20 bg-amber-300/[.065] p-3 text-xs leading-6 text-amber-100">
      <AlertTriangle size={18} className="mt-1 shrink-0"/>
      <span>Ta przestrzeń posiada własne zadania i dostęp zespołu. Istniejące faktury KSeF, historia, agent finansowy i rozmowy ze starego konta nie są tu jeszcze przeniesione ani współdzielone. Nie traktuj widoku osobistego jako finansów tej firmy.</span>
     </div>
    </section>
    <nav aria-label="Szybkie działania firmy" className="mt-4 rounded-3xl border border-slate-600 bg-[#14223d] p-5 shadow-sm sm:p-7">
     <h2 className="text-lg font-bold text-slate-50">Na dziś <span className="text-sky-200">· {org.displayName||org.name}</span></h2>
     <p className="mt-1 text-sm text-slate-300">Zadania, projekty i finanse tej firmy w jednym miejscu.</p>
     <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <button type="button" onClick={()=>{setTaskFilter("OPEN");setTab("tasks");document.getElementById("company-workspace-tabs")?.scrollIntoView({block:"start"});}}
       className="flex min-h-12 min-w-0 items-center gap-2 rounded-xl border border-sky-300/25 bg-sky-300/10 px-3 text-left text-sm font-semibold text-sky-100 hover:bg-sky-300/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200">
       <CheckCircle2 size={18} aria-hidden="true"/> Otwarte zadania ({openTasks.length})
      </button>
      <Link href={"/company/"+encodeURIComponent(id)+"/investments"} className="flex min-h-12 min-w-0 items-center gap-2 rounded-xl border border-cyan-300/25 bg-cyan-300/10 px-3 text-sm font-semibold text-cyan-100 hover:bg-cyan-300/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200">
       <BriefcaseBusiness size={18} aria-hidden="true"/> Inwestycje
      </Link>
      <Link href={"/company/"+encodeURIComponent(id)+"/finance"} className="flex min-h-12 min-w-0 items-center gap-2 rounded-xl border border-violet-300/25 bg-violet-300/10 px-3 text-sm font-semibold text-violet-100 hover:bg-violet-300/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-200">
       <Wallet size={18} aria-hidden="true"/> Finanse i KSeF · sprawdź dostęp
      </Link>
     </div>
     <details className="mt-3 rounded-xl border border-slate-500 p-3">
      <summary className="min-h-11 cursor-pointer rounded-lg py-2 text-sm font-bold text-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-200">Komunikacja</summary>
      <p className="text-xs leading-5 text-slate-300">Poniższe skróty nie potwierdzają połączenia. Odczyt i konfiguracja pozostają oddzielne.</p>
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
       {isOwner?<a href="#company-today-whatsapp"
        className="min-h-11 rounded-xl border border-slate-500 px-3 py-2 text-sm font-semibold text-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-200">WhatsApp firmowy · sprawdź podgląd</a>:
        <p className="rounded-xl border border-slate-500 px-3 py-2 text-sm text-slate-300">WhatsApp firmowy: dostęp tylko właściciela.</p>}
       <Link href="/agents/telegram" prefetch={false}
        className="min-h-11 rounded-xl border border-slate-500 px-3 py-2 text-sm font-semibold text-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-200">Telegram · ustawienia konta (połączenie niepotwierdzone)</Link>
       {isOwner&&org.slug?.toLowerCase()==="dekonica"?<div className="rounded-xl border border-slate-500 p-3">
        <p className="text-sm font-bold text-slate-50">HOME.PL · dostęp niepotwierdzony</p>
        <p className="mt-1 text-xs leading-5 text-slate-300">Panel sprawdza uprawnienie do poczty Dekoniki i może przygotować domyślne ustawienia. Samo otwarcie nie włącza monitoringu ani wysyłki.</p>
        <Link href="/agents/mail/alerts" prefetch={false} className="mt-2 inline-flex min-h-11 items-center rounded-lg border border-slate-500 px-3 text-sm font-semibold text-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-200">Otwórz ustawienia poczty</Link>
       </div>:<p className="rounded-xl border border-slate-500 px-3 py-2 text-sm text-slate-300">HOME.PL: brak potwierdzonego skrótu poczty dla tej roli lub spółki.</p>}
      </div>
     </details>
     {isOwner&&<Link href={"/company/"+encodeURIComponent(id)+"/bank"} prefetch={false}
      className="mt-3 flex min-h-12 min-w-0 items-center gap-2 rounded-xl border border-slate-500 bg-[#1b365a] px-3 text-sm font-semibold text-slate-50 hover:bg-[#24466e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200">
      <Wallet size={18} aria-hidden="true"/> Rachunki bankowe · dodaj wyciąg (nie podłącza banku)
     </Link>}
    </nav>
    {isAdmin&&org.slug?.toLowerCase()==="dekonica"&&<HeatPumpQuote key={id}/>}
    {isOwner&&<div id="company-today-whatsapp" tabIndex={-1} className="scroll-mt-4"><CompanyTodayWhatsApp key={"today-"+id} organizationId={id}/></div>}
    <WhatsAppRoutineReplies key={id} organizationId={id}/>
    <section aria-label="Pulpit firmy" className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
     {[
      {label:"Otwarte zadania",value:openTasks.length,detail:"Do realizacji",icon:BriefcaseBusiness},
      {label:"Pilne i ważne",value:urgentTasks.length,detail:"Wymagają uwagi",icon:AlertTriangle},
      {label:"Zakończone",value:tasks.filter(t=>t.status==="DONE").length,detail:"Zadania wykonane",icon:CheckCircle2},
      {label:"Członkowie zespołu",value:isAdmin?members.length:"—",detail:isAdmin?"Osoby z dostępem":"Widoczne administratorom",icon:Users}
     ].map(item=><div key={item.label} className="min-w-0 rounded-2xl border border-slate-600 bg-[#14223d] p-4">
      <item.icon size={19} className="text-violet-200"/>
      <p className="mt-3 text-2xl font-black sm:text-3xl">{item.value}</p>
      <p className="mt-1 text-sm font-semibold">{item.label}</p>
      <p className="mt-1 text-xs text-slate-300">{item.detail}</p>
     </div>)}
    </section>
    <section aria-label="Wykresy firmy" className="mt-5 grid min-w-0 gap-4 lg:grid-cols-2">
     <div className="min-w-0 rounded-3xl border border-slate-600 bg-[#14223d] p-4 sm:p-6">
      <h2 className="text-lg font-bold">Realizacja zadań</h2>
      <p className="mt-1 text-xs text-slate-300">Podział zadań w tej firmie według statusu</p>
      <div className="mt-6 space-y-5">
       {[["TODO","Do zrobienia","#a78bfa"],["IN_PROGRESS","W trakcie","#38bdf8"],["DONE","Zakończone","#34d399"]].map(([key,label,color])=>{
        const count=tasks.filter(t=>t.status===key).length;
        const percent=tasks.length?Math.round(count/tasks.length*100):0;
        return <div key={key}>
         <div className="mb-2 flex justify-between gap-3 text-sm"><span>{label}</span><span className="font-bold tabular-nums">{count} · {percent}%</span></div>
         <div className="h-3 overflow-hidden rounded-full bg-[#1e3252]" role="progressbar" aria-label={label} aria-valuenow={count} aria-valuemin={0} aria-valuemax={tasks.length||1}>
          <div className="h-full rounded-full transition-all duration-300" style={{width:percent+"%",backgroundColor:color}}/>
         </div>
        </div>;
       })}
      </div>
      {tasks.length===0&&<p className="mt-5 text-xs text-slate-300">Dodaj pierwsze zadanie, aby zobaczyć dane na wykresie.</p>}
     </div>
     <div className="min-w-0 rounded-3xl border border-slate-600 bg-[#14223d] p-4 sm:p-6">
      <h2 className="text-lg font-bold">Priorytety i terminy</h2>
      <p className="mt-1 text-xs text-slate-300">Aktywne zadania wymagające realizacji</p>
      <div className="mt-6 grid grid-cols-3 gap-3">
       {[
        {label:"Pilne",count:openTasks.filter(t=>t.priority==="URGENT").length,color:"#fb7185"},
        {label:"Wysokie",count:openTasks.filter(t=>t.priority==="HIGH").length,color:"#fbbf24"},
        {label:"Pozostałe",count:openTasks.filter(t=>!["URGENT","HIGH"].includes(t.priority)).length,color:"#a78bfa"}
       ].map(item=><div key={item.label} className="min-w-0 text-center">
        <div className="flex h-28 items-end justify-center rounded-xl bg-[#111e37] px-3 pb-2">
         <div className="w-full max-w-16 rounded-t-lg transition-all duration-300" style={{height:(openTasks.length?Math.max(4,Math.round(item.count/openTasks.length*100)):4)+"%",backgroundColor:item.color,opacity:item.count?1:.2}}/>
        </div>
        <p className="mt-2 text-xl font-black tabular-nums">{item.count}</p>
        <p className="text-xs text-slate-300">{item.label}</p>
       </div>)}
      </div>
      <div className="mt-5 flex items-center justify-between rounded-xl border border-slate-600 bg-[#111e37] p-3">
       <span className="text-sm text-slate-300">Po terminie</span>
       <strong className="text-lg tabular-nums text-rose-100">{openTasks.filter(t=>t.dueDate&&new Date(t.dueDate).getTime()<new Date().setHours(0,0,0,0)).length}</strong>
      </div>
     </div>
    </section>
    <section aria-label="Szybkie działania" className="mt-4 flex flex-wrap gap-2">
     <button type="button" onClick={()=>{setTab("tasks");document.getElementById("company-workspace-tabs")?.scrollIntoView({behavior:"smooth",block:"start"});}}
      className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-bold text-white hover:bg-blue-800"><Plus size={17}/> Dodaj zadanie</button>
     {isAdmin&&<Link href={"/company/"+encodeURIComponent(id)+"/documents"}
      className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-violet-400/30 bg-violet-500/10 px-4 text-sm font-semibold text-violet-100"><FileText size={17}/> Dokumenty — {org.displayName||org.name}</Link>}
     {isAdmin&&<button type="button" onClick={()=>{setTab("team");document.getElementById("company-workspace-tabs")?.scrollIntoView({behavior:"smooth",block:"start"});}}
      className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-500 px-4 text-sm font-semibold"><Users size={17}/> Zarządzaj zespołem</button>}
     {isAdmin&&<button type="button" onClick={()=>{setTab("brand");document.getElementById("company-workspace-tabs")?.scrollIntoView({behavior:"smooth",block:"start"});}}
      className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-500 px-4 text-sm font-semibold"><Palette size={17}/> Edytuj profil firmy</button>}
    </section>
    <Link href={"/company/"+encodeURIComponent(id)+"/investments"}
      className="mt-4 flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-cyan-400/30 bg-gradient-to-r from-[#1a2c4c] to-[#0d2538] p-4 transition hover:border-cyan-300/60">
      <span className="flex min-w-0 items-center gap-3">
        <span className="rounded-xl bg-cyan-400/15 p-3 text-cyan-200"><BriefcaseBusiness size={24}/></span>
        <span className="min-w-0"><strong className="block text-base">Inwestycje {org.displayName||org.name}</strong>
          <span className="mt-1 block text-xs text-slate-200">Wspólne projekty zespołu: Mielno, Zgorzelec i kolejne · dostęp również dla pracowników bez finansów</span>
        </span>
      </span>
      <span className="shrink-0 text-xs font-bold text-cyan-200">Otwórz inwestycje</span>
    </Link>
    <Link href={"/company/"+encodeURIComponent(id)+"/finance"}
      className="mt-4 flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-400/25 bg-violet-400/10 p-4 transition hover:bg-violet-400/15">
      <span className="flex min-w-0 items-center gap-3">
       <span className="rounded-xl bg-violet-500/20 p-2.5 text-violet-100"><Wallet size={22}/></span>
       <span className="min-w-0"><strong className="block text-sm sm:text-base">Finanse i KSeF firmy</strong>
        <span className="mt-1 block text-xs text-slate-300">
         Powiązanie faktur, inwestycje i uprawnienia finansowe pracowników
        </span>
       </span>
      </span>
      <span className="text-xs font-bold text-violet-100">Otwórz finanse</span>
    </Link>
    <div id="company-workspace-tabs" className="mt-5 flex min-w-0 flex-wrap gap-2 scroll-mt-4" role="tablist" aria-label="Zarządzanie firmą">
     {tabs.filter(([key])=>key==="tasks"||(key==="documents"||key==="team"||key==="brand")&&isAdmin||key==="domain"&&isOwner)
      .map(([key,label])=><button type="button" key={key} role="tab" aria-selected={tab===key}
       onClick={()=>{setTab(key);setError("");setNotice("");}}
       className={"min-h-11 rounded-xl border px-4 text-sm font-semibold "+(tab===key
        ?"border-violet-300/50 bg-violet-600 text-white"
        :"border-slate-200 bg-white text-slate-600 hover:bg-slate-100")}>{label}</button>)}
    </div>
    {tab==="documents"&&isAdmin&&<><DocumentScopeSwitcher activeOrganizationId={id}/><CompanyDocuments organizationId={id} organizationName={org.displayName||org.name}/></>}
    {tab==="tasks"&&<div className="mt-5 grid min-w-0 gap-5 lg:grid-cols-[minmax(0,.85fr)_minmax(0,1.15fr)]">
      <form onSubmit={submitTask} className="min-w-0 space-y-4 rounded-3xl border border-slate-600 bg-[#14223d] p-4 sm:p-6">
       <h2 className="flex items-center gap-2 text-xl font-bold"><Plus size={18} className="text-violet-200"/> Nowe zadanie firmowe</h2>
       <p className="text-xs leading-5 text-slate-300">Zadanie widzą tylko osoby z aktywnym dostępem do tej firmy.</p>
       <label className="block text-sm">Co trzeba zrobić?
        <input required minLength={3} maxLength={180} value={title} onChange={e=>setTitle(e.target.value)}
         placeholder="np. Przygotować ofertę dla klienta"
         className="mt-2 block w-full min-w-0 rounded-xl border border-slate-500 bg-[#111e37] p-3 text-slate-50 outline-none focus:border-violet-400"/>
       </label>
       <label className="block text-sm">Szczegóły
        <textarea rows={4} maxLength={5000} value={description} onChange={e=>setDescription(e.target.value)}
         className="mt-2 block w-full min-w-0 rounded-xl border border-slate-500 bg-[#111e37] p-3 text-slate-50 outline-none focus:border-violet-400"/>
       </label>
       <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Termin
         <input type="date" value={dueDate} onChange={e=>setDueDate(e.target.value)}
          className="mt-2 block min-h-11 w-full min-w-0 rounded-xl border border-slate-500 bg-[#111e37] p-3 text-slate-50"/>
        </label>
        <label className="text-sm">Priorytet
         <select value={priority} onChange={e=>setPriority(e.target.value)}
          className="mt-2 block min-h-11 w-full min-w-0 rounded-xl border border-slate-500 bg-[#111e37] p-3 text-slate-50">
          <option value="LOW">Niski</option><option value="MEDIUM">Średni</option>
          <option value="HIGH">Wysoki</option><option value="URGENT">Pilny</option>
         </select>
        </label>
       </div>
       <button type="submit" disabled={busy} className="min-h-12 w-full rounded-xl bg-blue-700 font-bold text-white hover:bg-blue-800 disabled:opacity-40">Dodaj zadanie</button>
      </form>
      <section className="min-w-0 overflow-hidden rounded-3xl border border-slate-600 bg-[#14223d] p-4 sm:p-6">
       <h2 className="text-xl font-bold">Zadania {org.displayName||org.name}</h2>
       <p className="mt-1 text-xs text-slate-300">{tasks.length} widocznych zadań tej firmy</p>
       <div className="mt-3 flex flex-wrap gap-2" aria-label="Filtr statusu zadań">{[["ALL","Wszystkie"],["OPEN","Otwarte"],["TODO","Do zrobienia"],["IN_PROGRESS","W trakcie"],["DONE","Zakończone"]].map(([key,label])=><button key={key} type="button" aria-pressed={taskFilter===key} onClick={()=>setTaskFilter(key)} className={"min-h-10 rounded-lg border px-3 text-xs font-semibold "+(taskFilter===key?"border-violet-300 bg-violet-400/20 text-violet-100":"border-slate-600 text-slate-300")}>{label}</button>)}</div>
       <div className="mt-4 max-h-[760px] space-y-3 overflow-y-auto pr-1">
        {visibleTasks.map(t=><article key={t.id} className="min-w-0 rounded-2xl border border-slate-600 bg-[#14223d] p-4">
         <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="min-w-0 break-words text-sm">{t.title}</strong>
          <span className="text-xs text-slate-300">{date(t.dueDate)}</span>
         </div>
         {t.description&&<p className="mt-2 whitespace-pre-wrap break-words text-xs leading-6 text-slate-300">{t.description}</p>}
         <div className="mt-3 flex min-w-0 items-center justify-between gap-2">
          <span className="text-[11px] text-slate-300">{t.priority==="URGENT"?"Pilne":t.priority==="HIGH"?"Wysoki priorytet":t.priority==="LOW"?"Niski priorytet":"Średni priorytet"}</span>
          <select aria-label={"Status zadania "+t.title} value={t.status} disabled={busy}
           onChange={e=>mutate(()=>changeOrganizationTaskStatus(id,t.id,e.target.value),"Zmieniono status zadania.")}
           className="min-h-10 max-w-40 rounded-xl border border-slate-500 bg-[#14223d] px-3 text-xs text-slate-50 disabled:opacity-50">
           {Object.entries(statuses).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </select>
         </div>
        </article>)}
        {visibleTasks.length===0&&<p className="rounded-xl border border-dashed border-slate-600 p-6 text-sm text-slate-300">{tasks.length===0?"Brak firmowych zadań. Dodaj pierwsze z lewej strony.":"Brak zadań z wybranym statusem."}</p>}
       </div>
      </section>
     </div>}
    {tab==="team"&&isAdmin&&<section className="mt-5 grid min-w-0 gap-5 lg:grid-cols-2">
      <form onSubmit={invite} className="min-w-0 space-y-4 rounded-3xl border border-slate-600 bg-[#14223d] p-4 sm:p-6">
       <h2 className="flex items-center gap-2 text-lg font-bold"><Users className="text-violet-200" size={20}/> Dodaj osobę do firmy</h2>
       <p className="text-xs leading-6 text-slate-300">Osoba musi mieć własne konto PrzemAI. Właściciel nadaje dostęp natychmiast; administrator wysyła zaproszenie do akceptacji. Dostęp do finansów nadaje się osobno.</p>
       <label className="block text-sm">E-mail pracownika
        <input required type="email" value={memberEmail} onChange={e=>setMemberEmail(e.target.value)}
         placeholder="pracownik@twojafirma.pl" className="mt-2 w-full min-w-0 rounded-xl border border-slate-500 bg-[#111e37] p-3 text-slate-50"/>
       </label>
       <label className="block text-sm">Rola
        <select value={memberRole} onChange={e=>setMemberRole(e.target.value)}
         className="mt-2 w-full min-w-0 rounded-xl border border-slate-500 bg-[#111e37] p-3 text-slate-50">
         <option value="MEMBER">Pracownik — dostęp do zadań firmowych</option>
         {isOwner&&<option value="ADMIN">Administrator — zaproszenia i branding</option>}
        </select>
       </label>
       <button disabled={busy} className="min-h-12 w-full rounded-xl bg-blue-700 font-bold text-white disabled:opacity-40">{isOwner?"Nadaj dostęp":"Wyślij zaproszenie"}</button>
      </form>
      <div className="min-w-0 rounded-3xl border border-slate-600 bg-[#14223d] p-4 sm:p-6">
       <h2 className="text-lg font-bold">Osoby i uprawnienia</h2>
       <p className="mt-2 text-xs leading-6 text-slate-300">Zaproszenia możesz wysyłać do kolejnych osób bez oczekiwania na akceptację wcześniejszych. Dostęp do KSeF i faktur nadaje się oddzielnie.</p>
       <Link href={"/company/"+encodeURIComponent(id)+"/finance#finance-permissions"}
        className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-violet-400/30 bg-violet-400/10 px-4 text-sm font-semibold text-violet-100 hover:bg-violet-400/20">
        <ShieldCheck size={17}/> Nadaj dostęp do KSeF i finansów
       </Link>
       <div className="mt-4 space-y-3">{members.map(m=><div key={m.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-600 bg-[#14223d] p-4">
        <div className="min-w-0"><strong className="block break-all text-sm">{m.user?.email}</strong>
         <p className="mt-1 text-xs text-slate-300">{roles[m.role]||m.role} · {m.status==="ACTIVE"?"Aktywny":m.status==="PENDING"?"Czeka na akceptację":"Dostęp odebrany"}</p>
        </div>
        {isOwner&&m.status==="PENDING"&&m.role!=="OWNER"&&<button type="button" disabled={busy}
         onClick={()=>mutate(()=>activateOrganizationMember(id,m.id),"Dostęp pracownika został aktywowany.")}
         className="min-h-10 rounded-xl border border-emerald-400/40 px-3 text-xs font-semibold text-emerald-200 disabled:opacity-40">Aktywuj dostęp</button>}
        {isOwner&&m.role!=="OWNER"&&m.status!=="REVOKED"&&<button type="button" disabled={busy}
         onClick={()=>{if(window.confirm("Odebrać dostęp tej osobie do firmy?"))mutate(()=>revokeOrganizationMember(id,m.id),"Dostęp odebrany.");}}
         className="min-h-10 rounded-xl border border-rose-400/30 px-3 text-xs text-rose-100 disabled:opacity-40">Odbierz dostęp</button>}
       </div>)}</div>
      </div>
     </section>}
    {tab==="brand"&&isAdmin&&<form onSubmit={saveBrand}
     className="mt-5 max-w-3xl space-y-4 rounded-3xl border border-slate-600 bg-[#14223d] p-4 sm:p-6">
     <h2 className="flex items-center gap-2 text-xl font-bold"><Palette size={20} className="text-violet-200"/> Wygląd firmy</h2>
     <p className="text-sm leading-6 text-slate-300">Ustaw nazwę handlową, kolor i logo widoczne w przestrzeni firmy. Pełne zastąpienie marki PrzemAI na własnej domenie wymaga aktywacji White Label.</p>
     <label className="block text-sm">Nazwa wyświetlana
      <input required minLength={2} maxLength={120} value={displayName} onChange={e=>setDisplayName(e.target.value)}
       className="mt-2 w-full min-w-0 rounded-xl border border-slate-500 bg-[#111e37] p-3 text-slate-50"/>
     </label>
     <div className="rounded-2xl border border-violet-300/20 bg-[#111e37] p-4">
      <p className="text-sm font-semibold">Logo firmy</p>
      <p className="mt-1 text-xs leading-5 text-slate-300">Wybierz obraz z komputera lub telefonu (PNG, JPG lub WEBP, do 512 KB). Po wybraniu kliknij „Zapisz wygląd firmy”.</p>
      <div className="mt-3 flex flex-wrap items-center gap-4">
       {logoUrl?<img alt="Podgląd logo firmy" src={logoUrl} className="h-20 w-20 rounded-xl bg-white object-contain p-2"/>:
        <span className="flex h-20 w-20 items-center justify-center rounded-xl border border-slate-500"><Building2 className="text-violet-100"/></span>}
       <div className="flex-1 space-y-2">
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={selectLogoFile}
          aria-label="Wybierz logo firmy z urządzenia"
          className="block w-full max-w-sm text-xs text-slate-200 file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-violet-500 file:px-4 file:py-3 file:font-bold file:text-white"/>
        {logoUrl&&<button type="button" onClick={()=>{setLogoUrl("");setLogoUploadError("");}}
          className="min-h-10 rounded-lg border border-slate-500 px-3 text-xs text-slate-200">Usuń logo</button>}
       </div>
      </div>
      {logoUploadError&&<p role="alert" className="mt-3 text-sm text-rose-100">{logoUploadError}</p>}
      {logoReading&&<p role="status" className="mt-3 text-xs text-slate-300">Odczytuję logo…</p>}
     </div>
     <label className="block text-sm">Lub wklej bezpośredni adres HTTPS obrazka
      <input type="url" value={logoUrl.startsWith("data:")?"":logoUrl}
       onChange={e=>{setLogoUrl(e.target.value);setLogoUploadError("");}}
       placeholder="https://twojafirma.pl/logo.png" className="mt-2 w-full min-w-0 rounded-xl border border-slate-500 bg-[#111e37] p-3 text-slate-50"/>
      <span className="mt-1 block text-xs text-slate-300">Link do podglądu pliku w chmurze nie jest bezpośrednim adresem obrazka.</span>
     </label>
     <label className="block text-sm">Kolor identyfikacji
      <div className="mt-2 flex items-center gap-3">
       <input type="color" value={accentColor} onChange={e=>setAccentColor(e.target.value)}
        className="h-12 w-16 shrink-0 cursor-pointer rounded-lg border border-slate-600 bg-[#111e37] p-1"/>
       <span className="text-sm text-slate-300">{accentColor}</span>
      </div>
     </label>
     <button disabled={busy||logoReading||!!logoUploadError} className="min-h-12 rounded-xl bg-violet-500 px-6 font-bold text-white disabled:opacity-40">Zapisz wygląd firmy</button>
    </form>}
    {tab==="domain"&&isOwner&&<div className="mt-5 grid min-w-0 gap-5 lg:grid-cols-2">
     <form onSubmit={requestDomain} className="min-w-0 space-y-4 rounded-3xl border border-slate-600 bg-[#14223d] p-4 sm:p-6">
      <h2 className="flex items-center gap-2 text-xl font-bold"><Globe2 size={20} className="text-violet-200"/> Podłącz własną domenę</h2>
      <p className="text-sm leading-6 text-slate-300">Np. <strong>api.dekonica.com</strong> zamiast przemai.pl. Najpierw potwierdzimy własność domeny rekordem DNS TXT. Weryfikacja nie przekierowuje jeszcze strony — konfiguracja hostingu i SSL jest oddzielnym krokiem.</p>
      <label className="block text-sm">Pełna nazwa domeny
       <input required value={hostname} onChange={e=>setHostname(e.target.value.toLowerCase())}
        placeholder="api.twojafirma.pl" className="mt-2 w-full min-w-0 rounded-xl border border-slate-500 bg-[#111e37] p-3 text-slate-50"/>
      </label>
      <button disabled={busy} className="min-h-12 w-full rounded-xl bg-violet-500 px-4 font-bold text-white disabled:opacity-40">Zgłoś domenę i pobierz DNS TXT</button>
      <div className="space-y-3 border-t border-slate-600 pt-4">
       <h3 className="text-sm font-bold">Twoje domeny</h3>
       {org.domains?.map(domain=><div key={domain.id} className="min-w-0 rounded-xl border border-slate-600 bg-[#14223d] p-4">
        <p className="break-all text-sm font-semibold">{domain.hostname}</p>
        <p className="mt-1 text-xs text-slate-300">{domain.verifiedAt?"Własność potwierdzona — czeka na aktywację hostingu":"Oczekuje na rekord TXT"}</p>
        <div className="mt-3 flex flex-wrap gap-2">
         <button type="button" disabled={!!dnsBusy} onClick={()=>showDNS(domain)}
          className="min-h-10 rounded-xl border border-slate-500 px-3 text-xs font-semibold disabled:opacity-40">Instrukcja TXT</button>
         {!domain.verifiedAt&&<button type="button" disabled={!!dnsBusy} onClick={()=>verifyDNS(domain)}
          className="min-h-10 rounded-xl border border-violet-400/30 bg-violet-400/10 px-3 text-xs font-semibold text-violet-100 disabled:opacity-40">Sprawdź DNS</button>}
        </div>
       </div>)}
       {!org.domains?.length&&<p className="text-xs text-slate-300">Nie zgłoszono jeszcze domen.</p>}
      </div>
     </form>
     <div className="min-w-0 space-y-4">
      {dnsRecord?.dns&&<section className="min-w-0 rounded-3xl border border-violet-400/25 bg-[#14223d] p-4 sm:p-6">
       <h3 className="text-lg font-bold">Rekord DNS do dodania</h3>
       <p className="mt-2 text-xs text-slate-300">Dodaj rekord typu TXT u swojego operatora domeny.</p>
       <p className="mt-4 text-xs text-slate-300">Nazwa rekordu</p>
       <div className="mt-1 flex min-w-0 items-center gap-2"><code className="min-w-0 flex-1 break-all rounded-lg bg-[#111e37] p-3 text-xs">{dnsRecord.dns.record}</code>
        <button type="button" aria-label="Kopiuj nazwę DNS" onClick={()=>navigator.clipboard.writeText(dnsRecord.dns.record)} className="min-h-11 rounded-lg border border-slate-600 px-3"><Copy size={16}/></button></div>
       <p className="mt-3 text-xs text-slate-300">Wartość TXT</p>
       <div className="mt-1 flex min-w-0 items-center gap-2"><code className="min-w-0 flex-1 break-all rounded-lg bg-[#111e37] p-3 text-xs">{dnsRecord.dns.value}</code>
        <button type="button" aria-label="Kopiuj wartość DNS" onClick={()=>navigator.clipboard.writeText(dnsRecord.dns.value)} className="min-h-11 rounded-lg border border-slate-600 px-3"><Copy size={16}/></button></div>
      </section>}
      <section className="rounded-3xl border border-slate-600 bg-[#14223d] p-4 sm:p-6">
       <h3 className="flex items-center gap-2 text-lg font-bold"><ShieldCheck size={20} className="text-violet-200"/> Bezpieczna konfiguracja</h3>
       <p className="mt-3 text-sm leading-6 text-slate-300">Nigdy nie wpisuj tu hasła do rejestratora domeny. PrzemAI weryfikuje tylko publiczny rekord TXT. Przełączenie domeny i certyfikat HTTPS nastąpią dopiero po osobnym wdrożeniu.</p>
      </section>
     </div>
    </div>}
    <div className="mt-6 flex flex-wrap items-center gap-3 rounded-xl border border-slate-600 bg-[#14223d] p-4 text-xs text-slate-300">
     <ShieldCheck size={17} className="shrink-0 text-emerald-200"/>
     Serwer weryfikuje członkostwo przy każdym odczycie i zapisie firmowych zadań.
     <Link href="/" className="ml-auto font-semibold text-violet-200">Powrót do konta osobistego</Link>
    </div>
   </>}
  </div>
 </main>;
}
