"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {useParams} from "next/navigation";
import {ArrowLeft} from "lucide-react";
import Navbar from "../../../components/Navbar";
import UserMenu from "../../../components/UserMenu";
import CommunicationHub from "../../../components/CommunicationHub";
import {getOrganization} from "@/lib/api";
export default function CompanyCommunicationPage(){
 const {id}=useParams();
 return <CompanyCommunicationScope key={id} id={id}/>;
}
function CompanyCommunicationScope({id}){
 const [company,setCompany]=useState(null);
 const [error,setError]=useState(false);
 useEffect(()=>{
  let active=true;
  getOrganization(id).then(result=>{
   if(result?.success!==true||result.data?.id!==id||result.data?.status!=="ACTIVE")throw Error("Brak potwierdzonego dostępu");
   if(active)setCompany(result.data);
  }).catch(()=>{if(active)setError(true);});
  return()=>{active=false;};
 },[id]);
 return <main className="min-h-screen min-w-0 overflow-x-clip bg-[#080e20] px-3 py-5 pb-28 text-slate-100 sm:px-6 lg:px-8">
  <div className="mx-auto max-w-7xl">
   <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#111c35] p-4">
    <Link href={"/company/"+encodeURIComponent(id)} className="inline-flex items-center gap-2 font-semibold text-sky-100"><ArrowLeft size={17}/> Panel firmy</Link><UserMenu/>
   </header>
   <Navbar/>
   {company?<CommunicationHub key={id} company={company}/>:error?<p role="alert" className="mt-4 rounded-xl bg-rose-950 p-4">Nie można potwierdzić dostępu do komunikacji tej spółki.</p>:<p role="status" className="mt-4">Sprawdzam dostęp do spółki…</p>}
  </div>
 </main>;
}
