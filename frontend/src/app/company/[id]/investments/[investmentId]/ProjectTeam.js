"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {getOrganizationInvestments,getOrganizationMembers} from "@/lib/api";
import {assignedProjectTeam} from "@/lib/projectDayReport.mjs";

export default function ProjectTeam({organizationId,investmentId,canManage}){
 const [state,setState]=useState(null);
 useEffect(()=>{
  if(canManage!==true)return;
  let active=true;
  Promise.all([getOrganizationInvestments(organizationId),getOrganizationMembers(organizationId)]).then(([projects,members])=>{
   if(!active)return;
   const result=assignedProjectTeam(organizationId,investmentId,projects,members);
   setState(result?{result}:{error:true});
  }).catch(()=>{if(active)setState({error:true});});
  return()=>{active=false;};
 },[organizationId,investmentId,canManage]);
 return <div className="space-y-3">
  {canManage!==true?<p className="text-sm text-slate-300">Masz dostęp do tej inwestycji. Zarządzanie przypisaniami zespołu należy do właściciela lub administratora.</p>:<>
   {!state?<p role="status" className="text-sm text-slate-300">Sprawdzam przypisania zespołu…</p>:state.error?<p role="alert" className="text-sm text-amber-100">Nie można potwierdzić przypisań zespołu.</p>:<>
    <p className="text-sm text-slate-300">Aktywnie przypisani pracownicy: {state.result.items.length}.</p>
    {state.result.incomplete&&<p className="text-xs text-amber-100">Nie wszystkie przypisania udało się potwierdzić.</p>}
    <ul className="divide-y divide-slate-600">{state.result.items.map(m=><li key={m.id} className="break-all py-2 text-sm">{m.email}</li>)}</ul>
   </>}
   <Link href={"/company/"+encodeURIComponent(organizationId)+"/investments#projekt-"+encodeURIComponent(investmentId)} prefetch={false}
    className="inline-flex min-h-11 items-center rounded-xl border border-slate-500 px-3 text-sm font-semibold text-sky-100">Zarządzaj przypisaniami projektu</Link>
  </>}
 </div>;
}
