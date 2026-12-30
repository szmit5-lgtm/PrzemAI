import Link from "next/link";
import {ArrowRight,MessageCircle,Send} from "lucide-react";

export default function CommunicationOverview({companyId=null}){
 const base=companyId?"/company/"+encodeURIComponent(companyId)+"/communication":"/communication";
 const cards=[
  {name:"Telegram",icon:Send,href:base+"#telegram",description:"Instrukcja połączenia z asystentem",style:"border-sky-400/40 bg-[#123255] text-sky-100"},
  {name:"WhatsApp",icon:MessageCircle,href:base+"#whatsapp",description:companyId?"Konfiguracja firmowa i podgląd wiadomości":"Informacje o WhatsApp Business",style:"border-emerald-400/40 bg-[#143e3b] text-emerald-100"}
 ];
 return <section aria-label="Telegram i WhatsApp" className="mt-4 rounded-2xl border border-slate-600 bg-[#14223d] p-4">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <div><h2 className="text-lg font-bold text-white">Komunikacja</h2><p className="mt-1 text-sm text-slate-300">Wybierz komunikator, aby sprawdzić konfigurację.</p></div>
   <Link href={base} prefetch={false} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-500 px-3 text-sm font-bold text-sky-100 focus-visible:outline-2 focus-visible:outline-sky-200">Otwórz centrum komunikacji <ArrowRight size={17} aria-hidden="true"/></Link>
  </div>
  <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
   {cards.map(({name,icon:Icon,href,description,style})=><Link key={name} href={href} prefetch={false}
    className={"flex min-h-24 min-w-0 items-center gap-3 rounded-2xl border p-4 hover:brightness-125 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white "+style}>
    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/10"><Icon size={28} aria-hidden="true"/></span>
    <span className="min-w-0 flex-1"><strong className="block text-lg">{name}</strong><span className="mt-1 block text-sm leading-5">{description}</span></span>
    <ArrowRight size={19} className="shrink-0" aria-hidden="true"/>
   </Link>)}
  </div>
 </section>;
}
