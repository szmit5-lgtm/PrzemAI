"use client";
import Link from "next/link";
import {MessageCircle,Send,ShieldCheck,CheckCircle2,Clock3,Mail,ArrowRight} from "lucide-react";
import CompanyTodayWhatsApp from "../company/[id]/CompanyTodayWhatsApp";
import WhatsAppRoutineReplies from "../company/[id]/WhatsAppRoutineReplies";
import {communicationAccess,companyMailHref} from "@/lib/communicationAccess.mjs";

const stepClass="flex gap-3 min-w-0";
function Step({number,children}){
 return <li className={stepClass}><span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 font-bold">{number}</span><div className="min-w-0 pt-1 text-sm leading-6 text-slate-100">{children}</div></li>;
}
function Notice({children}){
 return <div className="mt-4 flex gap-2 rounded-xl border border-amber-300/30 bg-amber-400/10 p-3 text-sm leading-6 text-amber-100"><Clock3 size={19} className="mt-1 shrink-0" aria-hidden="true"/><span>{children}</span></div>;
}
export default function CommunicationHub({company=null}){
 const access=communicationAccess(company);
 const mailHref=companyMailHref(company);
 const companyName=company?.displayName||company?.name;
 const setupHref=company?"/company/setup?firma="+encodeURIComponent(company.id):"/company/setup";
 return <section className="mt-5">
  <div className="rounded-3xl border border-slate-600 bg-[#14223d] p-5 sm:p-7">
   <p className="text-xs font-bold uppercase tracking-widest text-sky-200">Centrum komunikacji · {companyName||"Konto osobiste"}</p>
   <h1 className="mt-2 text-3xl font-bold text-white sm:text-4xl">Telegram i WhatsApp</h1>
   <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-200">Tutaj sprawdzisz konfigurację komunikatorów i dostępnej poczty firmowej. Samo otwarcie tego ekranu nie łączy kont ani nie wysyła wiadomości.</p>
   <div className="mt-4 flex flex-wrap gap-2">
    <a href="#telegram" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-sky-400/40 bg-[#123255] px-4 font-bold text-sky-100"><Send size={18} aria-hidden="true"/> Telegram</a>
    <a href="#whatsapp" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-emerald-400/40 bg-[#143e3b] px-4 font-bold text-emerald-100"><MessageCircle size={18} aria-hidden="true"/> WhatsApp</a>
    {mailHref&&<Link href={mailHref} prefetch={false} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-amber-300/50 bg-[#3b3020] px-4 font-bold text-amber-100 hover:brightness-125 focus-visible:outline-2 focus-visible:outline-white"><Mail size={18} aria-hidden="true"/> Poczta <ArrowRight size={16} aria-hidden="true"/></Link>}
   </div>
  </div>
  {mailHref&&<div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/35 bg-[#302b22] p-4 text-amber-100">
   <div><p className="font-bold">Poczta firmowa · office@dekonica.com</p><p className="mt-1 text-sm">Dostęp do skrzynki i stan monitoringu zostaną sprawdzone po otwarciu ustawień. Samo otwarcie niczego nie wysyła.</p></div>
  </div>}
  {company?.slug?.toLowerCase?.()==="dekonica"&&!mailHref&&<p className="mt-4 rounded-xl border border-slate-500 p-3 text-sm text-slate-300">Poczta firmowa: konfiguracja jest dostępna dla uprawnionego właściciela Dekoniki.</p>}
  <div className="mt-4 grid min-w-0 gap-4 xl:grid-cols-2">
   <section id="telegram" aria-labelledby="telegram-heading" className="scroll-mt-4 min-w-0 rounded-3xl border border-sky-400/40 bg-[#112a49] p-5 sm:p-6">
    <div className="flex items-center gap-3">
      <span className="rounded-2xl bg-sky-400/15 p-3 text-sky-100"><Send size={29} aria-hidden="true"/></span>
      <div><h2 id="telegram-heading" className="text-2xl font-bold">Telegram</h2><p className="text-sm text-sky-100">Rozmowa z asystentem PrzemAI</p></div>
    </div>
    <Notice><strong>Połączenie niepotwierdzone.</strong> Generowanie nowych kodów w panelu jest czasowo wstrzymane do aktualizacji zabezpieczenia parowania. Nie oznacza to rozłączenia istniejących kont.</Notice>
    <p className="mt-3 text-sm leading-6 text-slate-200">Jeśli już wcześniej połączyłeś konto, w prywatnym czacie z właściwym botem możesz sam wpisać <code>/status</code>, aby sprawdzić jego odpowiedź.</p>
    <h3 className="mt-5 font-bold">Jak połączysz Telegram po odblokowaniu</h3>
    <ol className="mt-3 space-y-3">
     <Step number={1}>Otwórz aplikację Telegram na telefonie lub komputerze.</Step>
     <Step number={2}>Użyj prywatnego czatu ze swoim dotychczasowym, zweryfikowanym botem PrzemAI. Jeśli nie znasz nazwy bota, poczekaj na potwierdzenie administratora.</Step>
     <Step number={3}>Po odblokowaniu w PrzemAI wygenerujesz jednorazowy kod (ważny 10 minut). Wyślesz polecenie <code>/start KOD</code> tylko do właściwego bota.</Step>
     <Step number={4}>Wybierzesz spółkę w bocie poleceniem <code>/spolka</code>. Nie wysyłaj poleceń dotyczących firmy, dopóki bot nie potwierdzi Twojego konta i zakresu.</Step>
    </ol>
    <p className="mt-5 flex items-start gap-2 text-sm text-sky-100"><ShieldCheck size={19} className="mt-0.5 shrink-0" aria-hidden="true"/> Powiązanie dotyczy Twojego użytkownika, nie wszystkich pracowników spółki. Nie podawaj hasła, tokenu bota ani kodów SMS.</p>
   </section>
   <section id="whatsapp" aria-labelledby="whatsapp-heading" className="scroll-mt-4 min-w-0 rounded-3xl border border-emerald-400/40 bg-[#123332] p-5 sm:p-6">
    <div className="flex items-center gap-3">
     <span className="rounded-2xl bg-emerald-400/15 p-3 text-emerald-100"><MessageCircle size={29} aria-hidden="true"/></span>
     <div><h2 id="whatsapp-heading" className="text-2xl font-bold">WhatsApp</h2><p className="text-sm text-emerald-100">{companyName?"Skrzynka firmowa · "+companyName:"Odrębne połączenie firmowe"}</p></div>
    </div>
    <Notice><strong>Połączenie z numerem niepotwierdzone.</strong> Podgląd zapisanych wiadomości nie potwierdza aktywnego połączenia z Meta ani pełnej historii.</Notice>
    <h3 className="mt-5 font-bold">Jak przygotować połączenie firmowe</h3>
    <ol className="mt-3 space-y-3">
     <Step number={1}>Upewnij się, że wybrana jest właściwa spółka, nie konto osobiste.</Step>
     <Step number={2}>Właściciel potwierdza istniejący numer WhatsApp Business w panelu Meta. Nie usuwaj konta i nie zmieniaj numeru.</Step>
     <Step number={3}>Administrator sprawdza przypisanie numeru do tej spółki oraz działanie oficjalnego połączenia z Meta. Nie wklejaj tokenów ani haseł w czacie.</Step>
     <Step number={4}>Kiedy połączenie jest potwierdzone, właściciel może sprawdzić zapisane wiadomości poniżej. Osobne parowanie i wysyłka wymagają potwierdzenia.</Step>
    </ol>
    {access.whatsappInbox?<div className="mt-5">
     <p className="flex gap-2 text-sm font-semibold text-emerald-100"><CheckCircle2 size={19} className="shrink-0" aria-hidden="true"/> Dostępny podgląd skrzynki tej spółki (tylko odczyt)</p>
     <CompanyTodayWhatsApp key={company.id} organizationId={company.id} heading="Zapisane wiadomości" />
    </div>:<div className="mt-5 rounded-xl border border-slate-500 bg-black/10 p-3 text-sm leading-6 text-slate-200">
     {company?"Podgląd jest dostępny wyłącznie dla właściciela tej spółki.":"Prywatna historia WhatsApp i grupy nie są dostępne przez ten ekran. Wybierz spółkę, aby przejść do jej konfiguracji."}
     {!company&&<Link href={setupHref} prefetch={false} className="mt-2 block font-bold text-emerald-100 underline">Wybierz spółkę</Link>}
    </div>}
    {company&&<WhatsAppRoutineReplies key={company.id} organizationId={company.id}/>}
   </section>
  </div>
  <p className="mt-4 rounded-xl border border-slate-600 bg-[#14223d] p-4 text-sm leading-6 text-slate-300">Nie aktywujemy automatycznej wysyłki, płatnych wywołań ani synchronizacji prywatnych rozmów. Pełne połączenie będzie pokazywane jako aktywne dopiero po osobnej weryfikacji.</p>
 </section>;
}
