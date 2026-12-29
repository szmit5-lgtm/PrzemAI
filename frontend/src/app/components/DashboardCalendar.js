"use client";
import {useEffect,useState} from "react";
import {CalendarDays} from "lucide-react";
import {dashboardDay} from "@/lib/dashboardDay.mjs";

export default function DashboardCalendar(){
  const [day,setDay]=useState(null);
  useEffect(()=>{
    const update=()=>setDay(dashboardDay());
    update();
    const interval=setInterval(update,30000);
    window.addEventListener("focus",update);
    return()=>{clearInterval(interval);window.removeEventListener("focus",update);};
  },[]);
  return <div aria-label="Kalendarz bieżącego tygodnia">
    <div className="flex items-center gap-2 text-sm font-bold text-sky-200">
      <CalendarDays size={18} aria-hidden="true"/> {day?.month||"Kalendarz"}
    </div>
    {day?<><p className="mt-1 text-sm font-semibold text-slate-50"><time dateTime={day.today}>{day.label}</time></p>
      <ol aria-label="Bieżący tydzień" className="mt-2 grid grid-cols-7 gap-1">
        {day.week.map(d=><li key={d.key} aria-current={d.today?"date":undefined} aria-label={d.label}
          className={"min-w-0 rounded-lg px-0.5 py-1.5 text-center "+(d.today?"bg-sky-600 font-bold text-white ring-1 ring-sky-300":"bg-[#1a2a46] text-slate-200")}>
          <div className="text-[10px]">{d.name}</div>
          <div className="mt-0.5 text-sm tabular-nums">{d.number}</div>
        </li>)}
      </ol>
    </>:<p role="status" className="mt-2 text-xs text-slate-300">Ustalam datę…</p>}
  </div>;
}
