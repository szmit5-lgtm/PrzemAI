"use client";
import {useEffect,useRef,useState} from "react";
import {usePathname,useSearchParams} from "next/navigation";
import Link from "next/link";
import {MessageCircle,Send,X,ArrowRight,Mail} from "lucide-react";
import {getOrganizations} from "@/lib/api";
import {activeCompanyForId} from "@/lib/companyNavigation.mjs";
import {companyMailHref} from "@/lib/communicationAccess.mjs";
import {communicationLauncherScope} from "@/lib/communicationLauncherScope.mjs";

const panelId="communication-launcher-panel";
export default function CommunicationLauncher(){
 const pathname=usePathname()||"/";
 const search=useSearchParams().toString();
 const routeKey=pathname+"?"+search;
 const [opening,setOpening]=useState(null);
 const [resolved,setResolved]=useState(null);
 const button=useRef(null),panel=useRef(null),container=useRef(null);
 const visible=opening?.routeKey===routeKey;
 useEffect(()=>{setOpening(null);setResolved(null);},[routeKey]);
 const close=(restoreFocus=false)=>{
  setOpening(null);setResolved(null);
  if(restoreFocus)button.current?.focus();
 };
 function toggle(){
  if(visible){close();return;}
  const scope=communicationLauncherScope(pathname,search,window.localStorage);
  setResolved(null);setOpening({routeKey,scope});
 }
 useEffect(()=>{
  if(!visible)return;
  // Close on browser history, company changes (including the same dashboard
  // pathname), or outside clicks. Never leave previous-company links visible.
  const keydown=event=>{if(event.key==="Escape"){setOpening(null);setResolved(null);button.current?.focus();}};
  const outside=event=>{if(container.current&&!container.current.contains(event.target)){setOpening(null);setResolved(null);}};
  const changed=()=>{setOpening(null);setResolved(null);};
  const storageChanged=event=>{if(!event.key||event.key==="przemai-primary-organization"||event.key==="przemai-active-organization")changed();};
  window.addEventListener("keydown",keydown);
  window.addEventListener("pointerdown",outside);
  window.addEventListener("przemai-company-selection",changed);
  window.addEventListener("storage",storageChanged);
  window.addEventListener("popstate",changed);
  panel.current?.focus();
  return()=>{
   window.removeEventListener("keydown",keydown);
   window.removeEventListener("pointerdown",outside);
   window.removeEventListener("przemai-company-selection",changed);
   window.removeEventListener("storage",storageChanged);
   window.removeEventListener("popstate",changed);
  };
 },[visible,opening]);
 useEffect(()=>{
  if(!visible||opening.scope.kind!=="company")return;
  let active=true;
  const requested=opening.scope.id;
  getOrganizations().then(response=>{
   if(!active)return;
   const company=response?.success===true?activeCompanyForId(response.data,requested):null;
   setResolved({opening,company});
  }).catch(()=>{if(active)setResolved({opening,company:null});});
  return()=>{active=false;};
 },[visible,opening]);
 const scope=visible?opening.scope:null;
 const current=visible&&resolved?.opening===opening?resolved:null;
 const pending=scope?.kind==="company"&&!current;
 const unavailable=scope?.kind==="unavailable"||(scope?.kind==="company"&&current&&!current.company);
 const company=current?.company;
 const mailHref=companyMailHref(company);
 const base=company?"/company/"+encodeURIComponent(company.id)+"/communication":"/communication";
 const linksAllowed=visible&&!pending&&!unavailable;
 const bottom=pathname==="/chat"?"bottom-[calc(150px+env(safe-area-inset-bottom))]":"bottom-[calc(88px+env(safe-area-inset-bottom))]";
 return <div ref={container} className={"fixed right-3 z-[60] flex max-w-[calc(100vw-1.5rem)] flex-col items-end gap-3 sm:right-5 lg:bottom-6 "+bottom}>
  {visible&&<section ref={panel} id={panelId} role="dialog" aria-modal="false" aria-labelledby="communication-launcher-title" tabIndex={-1}
   className="w-[calc(100vw-1.5rem)] max-w-[22rem] max-h-[min(60dvh,26rem)] overflow-y-auto rounded-3xl border border-sky-400/40 bg-[#111e37] p-4 text-slate-100 shadow-[0_18px_70px_rgba(0,0,0,.6)] focus-visible:outline-2 focus-visible:outline-sky-300">
   <div className="flex items-start justify-between gap-2">
    <div><p className="text-xs font-semibold uppercase tracking-wide text-sky-200">PrzemAI</p><h2 id="communication-launcher-title" className="mt-1 text-xl font-bold">Komunikacja</h2></div>
    <button type="button" aria-label="Zamknij komunikację" onClick={()=>close(true)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-sky-300"><X size={21}/></button>
   </div>
   {pending?<p role="status" className="mt-3 text-sm text-slate-300">Sprawdzam dostęp do wybranej spółki…</p>:
    unavailable?<div role="alert" className="mt-3 rounded-xl bg-amber-400/10 p-3 text-sm text-amber-100">Nie można potwierdzić dostępu do tej spółki. Wybierz właściwą firmę w menu.</div>:
    linksAllowed&&<>
     <p className="mt-2 break-words text-sm text-slate-300">Zakres: <strong className="text-sky-100">{company?.displayName||company?.name||"Konto osobiste"}</strong></p>
     <div className="mt-4 grid gap-2">
      <Link href={base+"#telegram"} prefetch={false} onClick={()=>close()} className="flex min-h-14 items-center gap-3 rounded-2xl border border-sky-400/40 bg-[#123255] px-3 py-2 text-sky-100 focus-visible:outline-2 focus-visible:outline-white">
       <Send size={23} className="shrink-0" aria-hidden="true"/><span className="min-w-0 flex-1"><strong className="block">Telegram</strong><span className="block text-xs">Instrukcja połączenia</span></span><ArrowRight size={16} aria-hidden="true"/>
      </Link>
      <Link href={base+"#whatsapp"} prefetch={false} onClick={()=>close()} className="flex min-h-14 items-center gap-3 rounded-2xl border border-emerald-400/40 bg-[#143e3b] px-3 py-2 text-emerald-100 focus-visible:outline-2 focus-visible:outline-white">
       <MessageCircle size={23} className="shrink-0" aria-hidden="true"/><span className="min-w-0 flex-1"><strong className="block">WhatsApp</strong><span className="block text-xs">{company?"Konfiguracja i podgląd":"Informacje o połączeniu"}</span></span><ArrowRight size={16} aria-hidden="true"/>
      </Link>
      {mailHref&&<Link href={mailHref} prefetch={false} onClick={()=>close()} className="flex min-h-14 items-center gap-3 rounded-2xl border border-amber-300/50 bg-[#3b3020] px-3 py-2 text-amber-100 focus-visible:outline-2 focus-visible:outline-white">
       <Mail size={23} className="shrink-0" aria-hidden="true"/><span className="min-w-0 flex-1"><strong className="block">Poczta</strong><span className="block text-xs">Konfiguracja i monitoring</span></span><ArrowRight size={16} aria-hidden="true"/>
      </Link>}
     </div>
     <p className="mt-3 text-xs leading-5 text-slate-400">Tu otworzysz właściwe centrum komunikacji. Stan połączeń sprawdzisz w osobnych panelach.</p>
    </>}
  </section>}
  <button ref={button} type="button" title="Komunikacja: Telegram i WhatsApp" aria-label="Komunikacja: Telegram i WhatsApp" aria-haspopup="dialog"
   aria-expanded={visible} aria-controls={visible?panelId:undefined} onClick={toggle}
   className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 border-sky-300/70 bg-blue-700 text-white shadow-[0_9px_30px_rgba(0,0,0,.55)] hover:bg-blue-600 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-200">
   {visible?<X size={27} aria-hidden="true"/>:<MessageCircle size={28} strokeWidth={2.2} aria-hidden="true"/>}
  </button>
 </div>;
}
