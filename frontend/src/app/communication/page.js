"use client";
import Link from "next/link";
import {ArrowLeft} from "lucide-react";
import UserMenu from "../components/UserMenu";
import Navbar from "../components/Navbar";
import CommunicationHub from "../components/CommunicationHub";
export default function PersonalCommunicationPage(){
 return <main className="min-h-screen min-w-0 overflow-x-clip bg-[#080e20] px-3 py-5 pb-28 text-slate-100 sm:px-6 lg:px-8">
  <div className="mx-auto max-w-7xl">
   <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#111c35] p-4">
    <Link href="/" className="inline-flex items-center gap-2 font-semibold text-sky-100"><ArrowLeft size={17}/> Pulpit</Link><UserMenu selectedCompany="" showTasks={false}/>
   </header>
   <Navbar/>
   <CommunicationHub/>
  </div>
 </main>;
}
