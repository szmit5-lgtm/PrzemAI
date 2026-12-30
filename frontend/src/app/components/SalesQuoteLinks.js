import {ThermometerSun,BatteryCharging,ArrowRight} from "lucide-react";

export const quoteChoices=[
 {key:"pc",name:"Wyceń pompę ciepła",description:"Moc, montaż, cena i marża",icon:ThermometerSun,style:"border-sky-400/40 bg-[#123255] text-sky-100"},
 {key:"magazyn",name:"Wyceń magazyn energii",description:"Pojemność kWh, moc kW, cena i marża",icon:BatteryCharging,style:"border-emerald-400/40 bg-[#143e3b] text-emerald-100"}
];
const cardClass="flex min-h-20 min-w-0 items-center gap-3 rounded-2xl border p-4 text-left hover:brightness-125 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ";
export function QuoteChoiceContent({choice}){
 const Icon=choice.icon;
 return <><Icon size={28} className="shrink-0" aria-hidden="true"/><span className="min-w-0 flex-1"><strong className="block text-lg">{choice.name}</strong><span className="mt-1 block text-sm leading-5">{choice.description}</span></span><ArrowRight size={19} className="shrink-0" aria-hidden="true"/></>;
}
export function SalesQuoteChoices({selected,onSelect}){
 return <div role="group" aria-label="Wybierz typ wyceny" className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2">
  {quoteChoices.map(choice=><button type="button" key={choice.key} aria-pressed={selected===choice.key} onClick={()=>onSelect(choice.key)} className={cardClass+choice.style+(selected===choice.key?" ring-2 ring-white/80":"")}>
   <QuoteChoiceContent choice={choice}/>
  </button>)}
 </div>;
}
