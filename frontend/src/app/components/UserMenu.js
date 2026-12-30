"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, UserCircle2, CheckSquare, Building2 } from "lucide-react";
import { getProfile, getTasks, getOrganizations } from "@/lib/api";
import {activeCompanyForId, companyIdFromPath, readSetupSelection, rememberCompanySelection} from "@/lib/companyNavigation.mjs";

const frontendBuild = process.env.NEXT_PUBLIC_PRZEMAI_BUILD || "lokalna";

export default function UserMenu({showTasks=true, selectedCompany, onSelectCompany}={}) {
  const [user, setUser] = useState(null);
  const [taskCount, setTaskCount] = useState(null);
  const [companies,setCompanies]=useState([]);
  const pathname=usePathname();
  const routeId=companyIdFromPath(pathname);
  const sharedSetup=pathname==="/company/setup";
  const [selection,setSelection]=useState(null);
  const selectionKey=routeId||selectedCompany|| (sharedSetup?"setup":"");
  const scopePending=Boolean(selectionKey&&selection?.key!==selectionKey);
  const activeCompany=selectedCompany??(routeId||(sharedSetup&&selection?.key===selectionKey?selection.id:""));
  const canShowPersonalTasks=showTasks&&!routeId&&!sharedSetup&&!selectedCompany;
  const dark=pathname==="/" || ["/finance","/agents","/tasks","/chat","/document","/meeting","/history","/memory","/settings","/company","/communication"].some(prefix=>pathname===prefix||pathname.startsWith(prefix+"/"));

  useEffect(() => {
    let active = true;
    getProfile().then(data => { if (active) setUser(data?.user || null); }).catch(() => {});
    // Task retrieval is optional: an unavailable task endpoint must not log the user out.
    if(canShowPersonalTasks)getTasks().then(data => { if (active) setTaskCount(data?.items?.length ?? null); }).catch(() => {});
    getOrganizations().then(data => {
      if(!active)return;
      const available=Array.isArray(data?.data)?data.data.filter(c=>c.status==="ACTIVE"):[];
      setCompanies(available);
      const requested=routeId||selectedCompany||(sharedSetup?readSetupSelection(window.location.search,window.localStorage):"");
      const verified=activeCompanyForId(available,requested);
      if(verified&&(routeId||sharedSetup||selectedCompany))rememberCompanySelection(window.localStorage,verified.id);
      setSelection({key:selectionKey,id:verified?.id||"",requested});
    }).catch(()=>{if(active)setSelection({key:selectionKey,id:"",requested:routeId||selectedCompany||(sharedSetup?readSetupSelection(window.location.search,window.localStorage):"")});});
    return () => { active = false; };
  }, [canShowPersonalTasks, routeId, sharedSetup, selectionKey, selectedCompany]);

  function logout() {
    localStorage.removeItem("token");
    localStorage.removeItem("przemai-primary-organization");
    localStorage.removeItem("przemai-active-organization");
    window.location.assign("/login");
  }


  function chooseCompany(id){
    if(id&&!activeCompanyForId(companies,id))return;
    if(onSelectCompany){onSelectCompany(id);return;}
    if(id){
      rememberCompanySelection(window.localStorage,id);
      window.location.assign("/company/"+encodeURIComponent(id));
    }else{
      localStorage.removeItem("przemai-active-organization");
      localStorage.removeItem("przemai-primary-organization");
      window.location.assign("/");
    }
  }

  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-2 text-sm ${dark ? "text-slate-200" : "text-slate-700"}`}>
      {user && <span className="inline-flex min-w-0 items-center gap-2" title={user.email}>
        <UserCircle2 size={20} className={dark ? "text-violet-300" : "text-blue-600"} />
        <span className="max-w-40 truncate sm:max-w-56">{user.email}</span>
      </span>}
      {(companies.length>0||scopePending||activeCompany||selection?.requested)&&<label className={"inline-flex min-w-0 max-w-full flex-wrap items-center gap-1 text-sm "+(dark?"text-slate-200":"text-slate-700")}>
        <Building2 size={15} aria-hidden="true" className="shrink-0 text-violet-300"/>
        <span>Przełącz firmę</span>
        <select aria-label="Przełącz firmę" value={scopePending?"__loading":(activeCompany&&!activeCompanyForId(companies,activeCompany)?"__unavailable":activeCompany||(selection?.requested&&!selection.id?"__unavailable":""))}
          onChange={event=>chooseCompany(event.target.value)}
          className={"min-h-11 max-w-[175px] rounded-lg border px-2 text-sm font-semibold sm:max-w-[230px] "+(dark?"border-white/15 bg-[#172642] text-slate-100":"border-slate-200 bg-white text-slate-800")}>
          {scopePending&&<option value="__loading" disabled>Sprawdzam spółkę…</option>}
          {!scopePending&&((activeCompany&&!activeCompanyForId(companies,activeCompany))||(selection?.requested&&!selection.id))&&<option value="__unavailable" disabled>Niepotwierdzony dostęp</option>}
          <option value="">Konto osobiste</option>
          {companies.map(company=><option key={company.id} value={company.id}>{company.displayName||company.name}</option>)}
        </select>
       </label>}
      {canShowPersonalTasks && taskCount !== null && <Link href="/tasks" aria-label={`Zadania: ${taskCount}`} className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg px-2 py-1 ${dark ? "bg-white/10" : "bg-slate-100"}`}><CheckSquare size={15}/>{taskCount}</Link>}
      <span title="Wersja interfejsu, nie backendu" className="text-xs opacity-70">UI {frontendBuild}</span>
      <button type="button" onClick={logout} className={`inline-flex min-h-11 items-center gap-1 rounded-lg border px-3 py-2 transition ${dark ? "border-white/15 hover:bg-white/10" : "border-slate-200 hover:bg-slate-100"}`}><LogOut size={15}/>Wyloguj</button>
    </div>
  );
}
