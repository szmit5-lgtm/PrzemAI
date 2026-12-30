"use client";
import {useEffect,useId,useRef,useState} from "react";
import Link from "next/link";
import {Search,X,ChevronRight,FileText,FolderKanban,Receipt} from "lucide-react";
import {findDashboardProjects} from "@/lib/dashboardDay.mjs";
import {authorizedSearchContext,documentResults,scanInvoiceBatch,validSearchQuery} from "@/lib/dashboardSearch.mjs";
import {getOrganizationDocuments,getOrganizationFinanceDocuments,getOrganizationFinanceStatus} from "@/lib/api";

function ResultList({items,icon:Icon,invoice=false,expanded,onExpand}){
 const visible=items.slice(0,expanded||8);
 return <><ul className="mt-1 divide-y divide-slate-600">{visible.map(p=><li key={p.id}><Link href={p.href} prefetch={false}
  className="flex min-h-11 min-w-0 items-center gap-2 rounded-lg px-2 py-2 font-semibold text-slate-50 hover:bg-[#24466e] focus-visible:outline-2 focus-visible:outline-sky-200">
  <Icon size={16} aria-hidden="true" className="shrink-0 text-sky-200"/>
  <span className="min-w-0 flex-1 break-words">{p.name}{invoice&&<span className="block text-xs font-normal text-slate-300">{[p.counterparty,p.direction,p.date].filter(Boolean).join(" · ")}</span>}</span><ChevronRight size={16} aria-hidden="true" className="shrink-0"/></Link></li>)}</ul>
  {items.length>visible.length&&<button type="button" className="mt-1 min-h-11 px-2 font-semibold text-sky-200 underline" onClick={onExpand}>Pokaż więcej ({visible.length} z {items.length})</button>}</>;
}
export default function DashboardProjectSearch({organization,scopedId,projects}){
 const [query,setQuery]=useState("");
 const [submitted,setSubmitted]=useState("");
 const [invoice,setInvoice]=useState(null);
 const [docs,setDocs]=useState(null);
 const [invoiceBusy,setInvoiceBusy]=useState(false);
 const [docsBusy,setDocsBusy]=useState(false);
 const [expandInvoice,setExpandInvoice]=useState(8);
 const [expandDocs,setExpandDocs]=useState(8);
 const pending=useRef(null);
 const inputId=useId(), resultsId=useId();
 const allowed=authorizedSearchContext(organization,scopedId);
 const canReadDocs=allowed&&["OWNER","ADMIN"].includes(organization.role);
 const results=findDashboardProjects(organization,scopedId,projects,query);
 const searching=query.trim().length>0;
 const submittedCurrent=allowed&&submitted===query.trim()&&validSearchQuery(query);
 useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
 function reset(value){
  pending.current?.abort();pending.current=null;setQuery(value);setSubmitted("");setInvoice(null);setDocs(null);
  setInvoiceBusy(false);setDocsBusy(false);setExpandInvoice(8);setExpandDocs(8);
 }
 function launch(event,more=false){
  event.preventDefault();
  const text=query.trim();
  if(!allowed||!validSearchQuery(text)||invoiceBusy||docsBusy||(more&&(!submittedCurrent||invoice?.next==null)))return;
  pending.current?.abort();const controller=new AbortController();pending.current=controller;
  const isCurrent=()=>pending.current===controller&&!controller.signal.aborted;
  const start=more?invoice.next:0,previous=more?invoice.items:[];
  setSubmitted(text);setInvoiceBusy(true);
  if(!more){setInvoice(null);setDocs(null);setExpandInvoice(8);setExpandDocs(8);}
  scanInvoiceBatch({org:organization,id:scopedId,query:text,start,previous,signal:controller.signal,
    checkStatus:getOrganizationFinanceStatus,loadPage:getOrganizationFinanceDocuments})
   .then(value=>{if(isCurrent())setInvoice({...value,incomplete:value.incomplete||(more&&invoice.incomplete)});})
   .catch(()=>{if(isCurrent())setInvoice({status:"error",items:[],next:null});})
   .finally(()=>{if(isCurrent())setInvoiceBusy(false);});
  if(!more&&canReadDocs){
   setDocsBusy(true);
   getOrganizationDocuments(scopedId,controller.signal).then(response=>{
    if(!isCurrent())return;
    const value=documentResults(organization,scopedId,response,text);
    setDocs(value?{status:"ok",...value}:{status:"error",items:[]});
   }).catch(()=>{if(isCurrent())setDocs({status:"error",items:[]});})
    .finally(()=>{if(isCurrent())setDocsBusy(false);});
  }
 }
 if(!allowed)return null;
 return <div role="search" aria-label="Wyszukiwanie w wybranej spółce" className="relative w-full min-w-0" onKeyDown={e=>{if(e.key==="Escape"&&query){e.stopPropagation();reset("");}}}>
  <form onSubmit={launch} className="flex min-w-0 items-center gap-2 rounded-xl border border-slate-500 bg-[#0f1b31] px-3 focus-within:border-sky-300">
   <Search aria-hidden="true" size={18} className="shrink-0 text-sky-200"/>
   <label htmlFor={inputId} className="sr-only">Szukaj w tej spółce</label>
   <input id={inputId} type="search" maxLength={120} autoComplete="off" value={query} onChange={e=>reset(e.target.value)}
    placeholder="Szukaj faktur, projektów, dokumentów…" aria-controls={searching?resultsId:undefined}
    className="min-h-11 min-w-0 flex-1 bg-transparent text-sm text-slate-50 outline-none placeholder:text-slate-300 [&::-webkit-search-cancel-button]:appearance-none"/>
   {searching&&<button type="button" aria-label="Wyczyść wyszukiwanie" className="min-h-11 px-1 text-sky-200 focus-visible:outline-2 focus-visible:outline-sky-200" onClick={()=>reset("")}><X size={18}/></button>}
   <button type="submit" disabled={!validSearchQuery(query)||invoiceBusy||docsBusy} className="min-h-10 rounded-lg bg-blue-700 px-3 text-sm font-bold text-white disabled:opacity-40">Szukaj</button>
  </form>
  {searching&&<div id={resultsId} className="mt-1 space-y-3 rounded-xl border border-slate-500 bg-[#14223d] p-3 text-sm shadow-lg">
   <div><h2 className="font-bold text-slate-50">Projekty</h2>
   <p role="status" className="text-xs text-slate-200">{!projects?"Pobieranie projektów…":projects.error?"Nie można potwierdzić listy projektów.":results.length?results.length+" wyników w bieżącej spółce (maks. 8)."+(projects.incomplete?" Lista może być niepełna.":""):projects.incomplete?"Brak dopasowań w dostępnych danych. Lista może być niepełna.":"Brak pasujących projektów w tej spółce."}</p>
   <ResultList items={results} icon={FolderKanban}/></div>
   {!submittedCurrent?<p className="text-xs text-slate-300">Naciśnij Enter lub „Szukaj”, aby znaleźć faktury KSeF (np. po kontrahencie) oraz nazwy dokumentów firmowych.</p>:<>
    <div className="border-t border-slate-600 pt-3"><h2 className="font-bold text-slate-50">Faktury KSeF</h2>
     {invoiceBusy?<p role="status" className="text-xs text-slate-300">Sprawdzam dostęp i przeszukuję faktury…</p>:
      invoice?.status==="denied"?<p className="text-xs text-slate-300">Brak uprawnienia do finansów tej spółki.</p>:
      invoice?.status==="unlinked"?<p className="text-xs text-slate-300">KSeF nie jest połączony z tą spółką.</p>:
      invoice?.status==="error"?<p role="alert" className="text-xs text-amber-100">Nie udało się potwierdzić wyników faktur. Spróbuj ponownie.</p>:
      invoice?.status==="ok"?<><p role="status" className="text-xs text-slate-300">Znalezione: {invoice.items.length} · sprawdzono {invoice.scanned} pozycji.{invoice.next!=null||invoice.incomplete?" Wyniki mogą być niepełne.":""}</p>
      <ResultList items={invoice.items} icon={Receipt} invoice expanded={expandInvoice} onExpand={()=>setExpandInvoice(n=>n+20)}/>
      {invoice.next!=null&&<button type="button" onClick={e=>launch(e,true)} className="mt-1 min-h-11 rounded-lg border border-slate-500 px-3 font-semibold text-sky-100">Przeszukaj kolejne faktury</button>}</>:null}
    </div>
    <div className="border-t border-slate-600 pt-3"><h2 className="font-bold text-slate-50">Dokumenty firmowe</h2>
     {!canReadDocs?<p className="text-xs text-slate-300">Biblioteka dostępna właścicielowi lub administratorowi.</p>:docsBusy?<p role="status" className="text-xs text-slate-300">Sprawdzam nazwy plików…</p>:docs?.status==="error"?<p role="alert" className="text-xs text-amber-100">Nie udało się potwierdzić listy dokumentów.</p>:docs?.status==="ok"?<><p role="status" className="text-xs text-slate-300">Znalezione w nazwach plików: {docs.items.length}.{docs.incomplete?" Lista może być niepełna.":""}</p><ResultList items={docs.items} icon={FileText} expanded={expandDocs} onExpand={()=>setExpandDocs(n=>n+20)}/></>:null}
    </div>
   </>}
   <p className="text-[11px] text-slate-300">Tylko dane wybranej spółki, bez przeszukiwania treści plików, poczty i CRM.</p>
  </div>}
 </div>;
}
