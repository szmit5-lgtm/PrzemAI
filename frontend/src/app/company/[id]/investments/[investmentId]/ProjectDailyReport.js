"use client";
import {useEffect,useState} from "react";
import {dashboardDay} from "@/lib/dashboardDay.mjs";
import {projectDayReport} from "@/lib/projectDayReport.mjs";

const fields=[["work","Wykonane prace i ilości"],["people","Ludzie, sprzęt i materiały"],["issues","Problemy, usterki i zmiany"],["costs","Koszty dodatkowe / zgłoszone roszczenia"],["tomorrow","Plan na następny dzień i decyzje"]];
export default function ProjectDailyReport({panel,organizationId,investmentId,onSave,busy}){
 const [date,setDate]=useState("");
 const [values,setValues]=useState({});
 const [preview,setPreview]=useState(null);
 useEffect(()=>{setDate(dashboardDay()?.today||"");},[]);
 const draft=projectDayReport(panel,organizationId,investmentId,date,values);
 const current=preview&&draft&&preview.text===draft.text?preview:null;
 function download(){
  if(!current)return;
  const url=URL.createObjectURL(new Blob([current.text],{type:"text/plain;charset=utf-8"}));
  const link=document.createElement("a");link.href=url;link.download=current.name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 return <div className="space-y-3 rounded-xl border border-sky-400/25 bg-[#14223d] p-3 sm:p-4">
  <h3 className="text-base font-bold">Przygotuj raport dzienny</h3>
  <p className="text-xs leading-5 text-slate-300">Uzupełnij fakty z budowy. System dołącza stan otwartych zadań, a brak informacji oznacza „nie podano”. Szkic wymaga zatwierdzenia. Nic nie jest wysyłane.</p>
  <label className="block text-sm font-semibold">Dzień raportu<input type="date" value={date} onChange={e=>{setDate(e.target.value);setPreview(null);}} className="mt-1 block min-h-11 max-w-full rounded-lg border border-slate-500 bg-[#0b1427] px-3 text-white"/></label>
  <div className="grid gap-3 sm:grid-cols-2">{fields.map(([key,label])=><label key={key} className="block text-sm font-semibold">{label}
   <textarea rows={3} maxLength={2000} value={values[key]||""} onChange={e=>{setValues(v=>({...v,[key]:e.target.value}));setPreview(null);}}
    className="mt-1 block w-full min-w-0 rounded-lg border border-slate-500 bg-[#0b1427] p-3 text-sm font-normal text-white" placeholder="Wpisz potwierdzone informacje"/></label>)}</div>
  <button type="button" disabled={!draft||busy} onClick={()=>setPreview(draft)} className="min-h-11 rounded-xl bg-blue-700 px-4 font-bold text-white disabled:opacity-40">Przygotuj szkic</button>
  {!draft&&<p className="text-xs text-slate-300">Podaj datę i przynajmniej jedną informację z budowy.</p>}
  {current&&<div className="space-y-3">
   <h4 className="font-bold text-sky-100">Szkic do akceptacji</h4>
   <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-slate-600 bg-[#0b1427] p-3 text-sm leading-6">{current.text}</pre>
   <div className="flex flex-wrap gap-2">
    <button type="button" disabled={busy} onClick={download} className="min-h-11 rounded-lg border border-slate-500 px-3 text-sm font-semibold">Pobierz szkic TXT</button>
    {panel.canManage===true&&<button type="button" disabled={busy} onClick={()=>onSave(new File([current.text],current.name,{type:"text/plain"}))}
      className="min-h-11 rounded-lg bg-emerald-700 px-3 text-sm font-semibold text-white disabled:opacity-50">Zapisz szkic w projekcie</button>}
   </div>
   {panel.canManage!==true&&<p className="text-xs text-slate-300">Zapis w bibliotece projektu dostępny właścicielowi lub administratorowi.</p>}
  </div>}
 </div>;
}
