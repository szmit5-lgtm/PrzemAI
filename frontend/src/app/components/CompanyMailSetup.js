"use client";
import {useEffect,useRef,useState} from "react";
import {Mail,Plus,LockKeyhole,CheckCircle2,X,RefreshCw} from "lucide-react";
import {getCompanyMailSetup,testCompanyMail,connectCompanyMail,getCompanyMailInbox,disconnectCompanyMail} from "@/lib/api";
const button="inline-flex min-h-11 items-center gap-2 rounded-xl border border-sky-300/40 bg-sky-500/15 px-4 font-bold text-sky-100 hover:bg-sky-500/25 disabled:opacity-40";
const input="mt-1 block w-full min-w-0 rounded-xl border border-slate-500 bg-[#09172e] p-3 text-white focus:border-sky-300";
function checkedSetup(result){
 const d=result?.data;
 if(result?.success!==true||typeof d?.ready!=="boolean"||d.mode!=="READ_ONLY"||!Array.isArray(d.accounts)||!Array.isArray(d.domains)||d.accounts.length>10)
  throw Error("Nie udało się potwierdzić gotowości konfiguratora.");
 return d;
}
function date(value){try{return value?new Date(value).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"}):"—";}catch{return "—";}}
export default function CompanyMailSetup({company}){
 const [setup,setSetup]=useState(null),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [loading,setLoading]=useState(true),[open,setOpen]=useState(false),[email,setEmail]=useState(""),[host,setHost]=useState("");
 const [tested,setTested]=useState(false),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(""),[inbox,setInbox]=useState(null);
 const password=useRef(null),active=useRef(true),operation=useRef(null),generation=useRef(0);
 useEffect(()=>{
  active.current=true;
  const abort=new AbortController();
  getCompanyMailSetup(company.id,abort.signal).then(result=>{
   if(!abort.signal.aborted)setSetup(checkedSetup(result));
  }).catch(()=>{if(!abort.signal.aborted)setError("Konfigurator wymaga uruchomienia bezpiecznego połączenia po stronie serwera.");})
   .finally(()=>{if(!abort.signal.aborted)setLoading(false);});
  return()=>{active.current=false;abort.abort();operation.current?.abort();generation.current++;if(password.current)password.current.value="";};
 },[company.id]);
 function resetTest(){setTested(false);setConfirmed(false);setNotice("");setError("");}
 function close(){if(busy)return;if(password.current)password.current.value="";setOpen(false);setEmail("");setHost("");resetTest();}
 function start(label){
  if(operation.current||!active.current)return null;
  const controller=new AbortController();operation.current=controller;const id=++generation.current;
  setBusy(label);setError("");setNotice("");
  return {controller,id};
 }
 function current(op){return active.current&&operation.current===op.controller&&!op.controller.signal.aborted&&generation.current===op.id;}
 function finish(op){if(current(op)){operation.current=null;setBusy("");}}
 function draft(){return {email:email.trim(),imapHost:host.trim(),password:password.current?.value||""};}
 function openForm(){
  if(!setup?.ready||busy)return;
  resetTest();setOpen(true);setEmail("");setHost("");
 }
 async function refresh(op){
  const result=await getCompanyMailSetup(company.id,op.controller.signal);
  if(current(op))setSetup(checkedSetup(result));
 }
 async function test(){
  if(!setup?.ready||!open)return;
  const data=draft();
  if(!data.email||!data.imapHost||!data.password){setError("Uzupełnij adres, hasło i serwer poczty.");return;}
  const op=start("test");if(!op)return;
  setTested(false);setConfirmed(false);
  try{
   const r=await testCompanyMail(company.id,data,op.controller.signal);
   if(current(op)){
    if(r?.success!==true||r.data?.tested!==true||r.data?.mode!=="READ_ONLY")throw Error("Nie można potwierdzić testu.");
    setTested(true);setNotice("Test połączenia zakończony pomyślnie. Jeszcze nie zapisano konta.");
   }
  }catch(e){if(current(op))setError(e.message||"Nie udało się połączyć.");}
  finally{finish(op);}
 }
 async function connect(){
  if(!setup?.ready||!tested||!confirmed||!open)return;
  const op=start("connect");if(!op)return;
  const data={...draft(),confirmStore:true};
  try{
   const r=await connectCompanyMail(company.id,data,op.controller.signal);
   if(current(op)){
    if(r?.success!==true||r.data?.state!=="CONNECTED")throw Error("Nie potwierdzono podłączenia skrzynki.");
    if(password.current)password.current.value="";
    setOpen(false);setEmail("");setHost("");setTested(false);setConfirmed(false);
    setNotice("Konto podłączone. Możesz otworzyć najnowsze wiadomości.");
    await refresh(op);
   }
  }catch(e){if(current(op)){setTested(false);setConfirmed(false);setError(e.message||"Nie udało się zapisać konta.");}}
  finally{finish(op);}
 }
 async function fetchInbox(account){
  if(!setup?.ready||account?.state!=="CONNECTED")return;
  const op=start(account.id);if(!op)return;setInbox(null);
  try{
   const r=await getCompanyMailInbox(company.id,account.id,op.controller.signal);
   if(current(op)){
    if(r?.success!==true||r.data?.mode!=="READ_ONLY"||!Array.isArray(r.data.items)||r.data.items.length>50)throw Error("Nieprawidłowa odpowiedź skrzynki.");
    setInbox({accountId:account.id,email:account.email,items:r.data.items});
   }
  }catch(e){if(current(op))setError(e.message||"Nie udało się odczytać wiadomości.");}
  finally{finish(op);}
 }
 async function disconnect(account){
  if(busy||!window.confirm("Odłączyć tę skrzynkę od PrzemAI i usunąć zapisane poświadczenie? Wiadomości na serwerze pocztowym pozostaną bez zmian."))return;
  const op=start("disconnect");if(!op)return;setInbox(null);
  try{
   const r=await disconnectCompanyMail(company.id,account.id,op.controller.signal);
   if(current(op)){
    if(r?.success!==true||r.data?.disconnected!==true)throw Error("Nie potwierdzono odłączenia.");
    setNotice("Skrzynka odłączona.");await refresh(op);
   }
  }catch(e){if(current(op))setError(e.message||"Nie udało się odłączyć skrzynki.");}
  finally{finish(op);}
 }
 return <section className="mt-5 min-w-0 rounded-3xl border border-sky-400/30 bg-[#14223d] p-5 sm:p-7" aria-labelledby="mail-setup-title">
  <div className="flex flex-wrap items-center justify-between gap-3">
   <div><p className="flex items-center gap-2 text-sm font-bold text-sky-200"><Mail size={18}/> {company.displayName||company.name}</p><h1 id="mail-setup-title" className="mt-1 text-3xl font-bold text-white">Poczta</h1></div>
   <button type="button" className={button} disabled={loading||!setup?.ready||!!busy} onClick={openForm}><Plus size={20}/> Dodaj konto</button>
  </div>
  <p className="mt-3 text-sm text-slate-300">Podłącz firmową skrzynkę przez HOME.PL. PrzemAI może odczytywać nagłówki wiadomości, ale nie wysyła, nie usuwa i nie oznacza ich jako przeczytane. Dostęp ma tylko właściciel, który połączył konto.</p>
  {loading?<p role="status" className="mt-4 text-slate-300">Sprawdzam dostępność…</p>:!setup?.ready?<p role="status" className="mt-4 rounded-xl border border-amber-300/30 bg-amber-300/10 p-4 text-sm text-amber-100">Konfigurator wymaga aktywacji zabezpieczonego serwera i przypisania domeny tej spółki. Hasła nie można jeszcze wpisać.</p>:null}
  {error&&<p role="alert" className="mt-3 rounded-xl bg-rose-900/35 p-3 text-sm text-rose-200">{error}</p>}
  {notice&&<p role="status" className="mt-3 rounded-xl bg-emerald-900/40 p-3 text-sm text-emerald-100">{notice}</p>}
  {open&&setup?.ready&&<div className="mt-5 rounded-2xl border border-slate-500 bg-[#101c33] p-4 sm:p-5">
   <div className="flex items-center justify-between gap-2"><h2 className="font-bold text-lg">Dodaj konto e-mail</h2><button type="button" aria-label="Anuluj dodawanie konta" disabled={!!busy} className="rounded-full p-2 hover:bg-white/10" onClick={close}><X size={21}/></button></div>
   <p className="mt-2 text-xs text-slate-300">Dozwolone domeny: {setup.domains.join(", ")} · IMAP 993, SSL/TLS.</p>
   <div className="mt-4 grid gap-3 sm:grid-cols-2">
    <label className="text-sm text-slate-200">Adres e-mail<input className={input} type="email" placeholder={"office@"+(setup.domains[0]||"firma.pl")} value={email} maxLength={254} autoComplete="email" disabled={!!busy} onChange={e=>{setEmail(e.target.value);resetTest();}}/></label>
    <label className="text-sm text-slate-200">Hasło skrzynki<input ref={password} className={input} type="password" maxLength={1024} autoComplete="off" disabled={!!busy} onChange={resetTest}/></label>
    <label className="sm:col-span-2 text-sm text-slate-200">Adres serwera IMAP<input className={input} type="text" placeholder="serwer123456.home.pl" value={host} maxLength={80} autoComplete="off" disabled={!!busy} onChange={e=>{setHost(e.target.value);resetTest();}}/></label>
   </div>
   <a className="mt-2 inline-block text-sm text-sky-200 underline" href="https://pomoc.home.pl/baza-wiedzy/gdzie-znajde-adresy-serwerow-pocztowych-dla-skrzynki-email" target="_blank" rel="noopener noreferrer">Gdzie znaleźć adres serwera?</a>
   <p className="mt-4 flex gap-2 text-xs text-slate-300"><LockKeyhole size={17} className="shrink-0"/> Test wysyła dane tylko do zweryfikowanego serwera HOME.PL przez TLS. Hasło zostanie zapisane w postaci zaszyfrowanej dopiero po kliknięciu Połącz.</p>
   <div className="mt-4 flex flex-wrap items-center gap-3">
    <button type="button" className={button} disabled={!!busy} onClick={test}>{busy==="test"?"Sprawdzam…":"Test połączenia"}</button>
    {tested&&<span className="flex items-center gap-2 text-sm text-emerald-200"><CheckCircle2 size={18}/> Test udany</span>}
   </div>
   {tested&&<label className="mt-4 flex items-start gap-2 text-sm text-slate-100"><input type="checkbox" checked={confirmed} disabled={!!busy} onChange={e=>setConfirmed(e.target.checked)} className="mt-1"/> Zgadzam się na przechowanie zaszyfrowanego hasła i dostęp PrzemAI do tej skrzynki w trybie odczytu.</label>}
   <button type="button" className="mt-4 inline-flex min-h-12 items-center gap-2 rounded-xl bg-blue-700 px-5 font-bold text-white hover:bg-blue-800 disabled:opacity-40" disabled={!!busy||!tested||!confirmed} onClick={connect}>{busy==="connect"?"Łączę…":"Połącz"}</button>
  </div>}
  {setup?.ready&&<div className="mt-5 space-y-3">
   <h2 className="text-lg font-bold">Moje skrzynki tej spółki</h2>
   {!setup.accounts.length&&<p className="text-sm text-slate-300">Nie podłączono jeszcze żadnej skrzynki.</p>}
   {setup.accounts.map(account=><div key={account.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-500 p-3">
    <div className="min-w-0 flex-1"><strong className="break-all">{account.email}</strong><p className="text-xs text-slate-300">{account.state==="CONNECTED"?"Podłączona · tylko odczyt":"Odłączona"} · ostatni test: {date(account.testedAt)}</p></div>
    {account.state==="CONNECTED"&&<div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={!!busy} onClick={()=>fetchInbox(account)}><RefreshCw size={17}/> {busy===account.id?"Odczyt…":"Pokaż wiadomości"}</button><button type="button" className="min-h-11 rounded-xl border border-slate-500 px-3 text-sm text-slate-300 disabled:opacity-40" disabled={!!busy} onClick={()=>disconnect(account)}>Odłącz</button></div>}
   </div>)}
  </div>}
  {inbox&&<div className="mt-5 rounded-xl border border-slate-500 p-4">
   <div className="flex items-center justify-between gap-2"><h3 className="font-bold break-all">Najnowsze wiadomości · {inbox.email}</h3><button type="button" aria-label="Zamknij podgląd wiadomości" onClick={()=>setInbox(null)} className="p-2"><X size={20}/></button></div>
   <p className="mt-1 text-xs text-slate-300">Do 50 ostatnich nagłówków. Nie pobieramy jeszcze treści, załączników ani całej historii.</p>
   {!inbox.items.length?<p className="mt-2 text-sm">Brak wiadomości w skrzynce odbiorczej.</p>:<ul className="mt-3 space-y-2">{inbox.items.map(row=><li key={row.uid} className="rounded-lg bg-[#0c172d] p-3"><strong className="break-words">{row.subject||"Bez tematu"}</strong><p className="mt-1 break-all text-xs text-slate-300">{row.from||"Nieznany nadawca"} · {date(row.receivedAt)}</p></li>)}</ul>}
  </div>}
 </section>;
}
