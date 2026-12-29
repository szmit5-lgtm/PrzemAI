"use client";
import {useId,useState} from "react";
import Link from "next/link";
import {Search,X,ChevronRight} from "lucide-react";
import {findDashboardProjects} from "@/lib/dashboardDay.mjs";

export default function DashboardProjectSearch({organization,scopedId,projects}){
  const [query,setQuery]=useState("");
  const inputId=useId(), resultsId=useId();
  const results=findDashboardProjects(organization,scopedId,projects,query);
  const searching=query.trim().length>0;
  return <div role="search" aria-label="Wyszukiwanie w wybranej spółce" className="relative w-full min-w-0" onKeyDown={e=>{if(e.key==="Escape"&&query){e.stopPropagation();setQuery("");}}}>
    <div className="flex min-w-0 items-center gap-2 rounded-xl border border-slate-500 bg-[#0f1b31] px-3 focus-within:border-sky-300">
      <Search aria-hidden="true" size={18} className="shrink-0 text-sky-200"/>
      <label htmlFor={inputId} className="sr-only">Szukaj projektu w tej spółce</label>
      <input id={inputId} type="search" maxLength={120} autoComplete="off" value={query} onChange={e=>setQuery(e.target.value)}
        placeholder="Szukaj projektu…" aria-controls={searching?resultsId:undefined}
        className="min-h-11 min-w-0 flex-1 bg-transparent text-sm text-slate-50 outline-none placeholder:text-slate-300"/>
      {searching&&<button type="button" aria-label="Wyczyść wyszukiwanie" className="min-h-11 px-1 text-sky-200 focus-visible:outline-2 focus-visible:outline-sky-200" onClick={()=>setQuery("")}><X size={18}/></button>}
    </div>
    {searching&&<div id={resultsId} className="mt-1 rounded-xl border border-slate-500 bg-[#14223d] p-3 text-sm shadow-lg">
      <p role="status" className="text-xs text-slate-200">{!projects?"Pobieranie projektów…":projects.error?"Nie można potwierdzić listy projektów.":results.length?results.length+" wyników w bieżącej spółce (maks. 8)."+(projects.incomplete?" Lista może być niepełna.":""):projects.incomplete?"Brak dopasowań w dostępnych danych. Lista może być niepełna.":"Brak pasujących projektów w tej spółce."}</p>
      {results.length>0&&<ul className="mt-1 divide-y divide-slate-600">{results.map(p=><li key={p.id}><Link href={p.href} prefetch={false}
      className="flex min-h-11 min-w-0 items-center justify-between gap-2 rounded-lg px-2 py-2 font-semibold text-slate-50 hover:bg-[#24466e] focus-visible:outline-2 focus-visible:outline-sky-200"><span className="min-w-0 break-words">{p.name}</span><ChevronRight size={16} aria-hidden="true" className="shrink-0"/></Link></li>)}</ul>}
      <p className="mt-1 text-[11px] text-slate-300">Na razie wyszukiwanie obejmuje projekty. Nie przeszukuje faktur, poczty ani klientów.</p>
    </div>}
  </div>;
}
