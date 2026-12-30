"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import DashboardCalendar from "./DashboardCalendar";
import {getOrganizationWorkspace} from "@/lib/api";
import {canReadCompanyToday,companyToday} from "@/lib/companyToday.mjs";

export default function CompanyToday({organization}){
 const [state,setState]=useState(null);
 const [now,setNow]=useState(()=>new Date());
 useEffect(()=>{const update=()=>setNow(new Date());const timer=setInterval(update,30000);window.addEventListener("focus",update);return()=>{clearInterval(timer);window.removeEventListener("focus",update);};},[]);
 const allowed=canReadCompanyToday(organization);
 const organizationId=organization?.id, role=organization?.role;
 useEffect(()=>{
  if(!allowed)return;
  let active=true;
  const scope={id:organizationId,role,status:"ACTIVE"};
  getOrganizationWorkspace(organizationId).then(response=>{
   if(!active)return;
   const result=companyToday(scope,response?.data);
   setState({organizationId,role,payload:result?response.data:null,error:result?null:"Nie można potwierdzić zakresu lub uprawnień."});
  }).catch(error=>{
   if(active)setState({organizationId,role,result:null,error:[401,403,404].includes(error?.status)?"Brak potwierdzonego dostępu do zadań.":"Nie udało się pobrać zadań. Odśwież dane."});
  });
  return()=>{active=false;};
 },[allowed,organizationId,role]);
 const scoped=allowed&&state?.organizationId===organizationId&&state.role===role?state:null;
 const current=scoped?{...scoped,result:scoped.payload?companyToday(organization,scoped.payload,now):null}:null;
 return <section id="dashboard-company-today" tabIndex={-1} aria-labelledby="dashboard-company-today-heading" className="min-w-0 scroll-mt-3 rounded-2xl border border-slate-600 bg-[#101a30] p-3 sm:p-4">
  <DashboardCalendar/>
  <h2 id="dashboard-company-today-heading" className="mt-3 border-t border-slate-600 pt-3 text-sm font-bold text-slate-50">Dzisiaj · ważne zadania spółki</h2>
  {!allowed?<p className="mt-2 text-sm text-slate-300">Podgląd dostępny właścicielowi lub administratorowi aktywnej spółki. Brak podglądu nie oznacza braku zadań.</p>:<>
   <p className="mt-1 text-xs leading-5 text-slate-300">Do 3 ważnych zadań ogólnych. Bez zadań inwestycji i akceptacji.</p>
   {!current?<p role="status" className="mt-2 text-sm text-slate-300">Pobieranie zadań…</p>:
    current.error?<p role="alert" className="mt-2 text-sm text-amber-100">{current.error}</p>:<>
     {current.result.items.length?<ul className="mt-2 divide-y divide-slate-600">
      {current.result.items.map(task=><li key={task.id} className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm">
       <strong className="min-w-0 flex-1 break-words text-slate-100">{task.title}</strong>
       <span className="shrink-0 rounded-lg bg-amber-400/10 px-2 py-1 text-xs text-amber-100">{task.label}{task.due?" · "+task.due.split("-").reverse().join("."):" · bez terminu"}</span>
      </li>)}
     </ul>:<p className="mt-2 text-sm text-slate-300">{current.result.incomplete?"Brak potwierdzonych ważnych zadań w dostępnych danych.":"Brak ważnych zadań ogólnych według pobranej listy."}</p>}
     {current.result.incomplete&&<p className="mt-2 text-xs text-amber-100">Lista może być niepełna (limit danych lub nieprawidłowe rekordy).</p>}
    </>}
   <Link href={"/company/"+encodeURIComponent(organizationId)+"#company-workspace-tabs"} prefetch={false} className="mt-3 inline-flex min-h-11 items-center rounded-xl border border-slate-500 px-3 text-sm font-semibold text-sky-100 hover:bg-[#24466e]">Otwórz zadania spółki</Link>
  </>}
  <p className="mt-2 text-xs text-slate-300">Kalendarz spotkań: brak potwierdzonego połączenia.</p>
 </section>;
}
