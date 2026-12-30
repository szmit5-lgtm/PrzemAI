"use client";
import {useEffect,useState} from "react";
import {useParams} from "next/navigation";
import Link from "next/link";
import DekonicaMailAlerts from "../../../../components/DekonicaMailAlerts";
import {communicationAccess} from "@/lib/communicationAccess.mjs";
import {getOrganization} from "@/lib/api";
export default function CompanyMailPage(){
 const {id}=useParams();
 return <CompanyMailScope key={id} id={id}/>;
}
function CompanyMailScope({id}){
 const [company,setCompany]=useState(null);
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  let active=true;
  getOrganization(id).then(result=>{
   if(result?.success!==true||result.data?.id!==id||!communicationAccess(result.data).mailSetup)throw Error("Brak potwierdzonego dostępu");
   if(active)setCompany(result.data);
  }).catch(()=>{if(active)setFailed(true);});
  return()=>{active=false;};
 },[id]);
 if(company)return <DekonicaMailAlerts key={id} company={company}/>;
 return <main className="min-h-screen bg-[#080e20] p-6 text-slate-100"><Link href={"/company/"+encodeURIComponent(id)+"/communication"} className="font-bold text-sky-200">Wróć do komunikacji</Link>
  <p role={failed?"alert":"status"} className="mt-4">{failed?"Nie można potwierdzić dostępu do ustawień poczty tej spółki.":"Sprawdzam dostęp do poczty…"}</p>
 </main>;
}
