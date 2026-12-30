import {parseQuoteCents} from "./heatPumpQuote.mjs";

// Screening ranges in W/m² from De Dietrich's public sizing guidance,
// https://dedietrich.pl/kalkulator/ (checked 2026-12-29).
// Ranges describe heat load, not pump nameplate ratings. Age alone is
// insufficient: choose the actual insulation standard or obtain an OZC.
export const BUILDING_STANDARDS = Object.freeze([
 {id:"efficient",label:"Bardzo dobrze ocieplony / energooszczędny",min:20,max:30},
 {id:"good",label:"Nowy, dobrze ocieplony (np. po 2016 r.)",min:40,max:50},
 {id:"moderate",label:"Ocieplony, standard ok. 2010–2016",min:50,max:60},
 {id:"older",label:"Starszy, częściowo ocieplony",min:60,max:80},
 {id:"poor",label:"Starszy, słaba izolacja",min:80,max:110},
 {id:"uninsulated",label:"Stary, nieocieplony",min:110,max:200},
].map(Object.freeze));

export function estimateHeatLoad({mode,area,standard,ozc}={}){
 if(mode==="ozc"){
  const cents=parseQuoteCents(ozc);
  if(cents===null||cents===0||cents>1000000)return null;
  return {kind:"ozc",low:cents/100,high:cents/100};
 }
 if(mode!=="estimate")return null;
 const sqm=parseQuoteCents(area),profile=BUILDING_STANDARDS.find(item=>item.id===standard);
 // Deliberately limit this heuristic to ordinary single-family buildings.
 if(sqm===null||sqm<2000||sqm>30000||!profile)return null;
 // Round the bounds OUTWARD to 0.1 kW, never shrink the interval.
 return {kind:"estimate",low:Math.floor(sqm*profile.min/10000)/10,high:Math.ceil(sqm*profile.max/10000)/10,minWatts:profile.min,maxWatts:profile.max};
}

const fmt=new Intl.NumberFormat("pl-PL",{maximumFractionDigits:2});
export function describeHeatLoad(value) {
 if(!value)return "";
 if(value.kind==="ozc")return "Obciążenie cieplne z podanego OZC: "+fmt.format(value.low)+" kW; do weryfikacji projektu.";
 return "Orientacyjne obciążenie cieplne: "+fmt.format(value.low)+"–"+fmt.format(value.high)+" kW, "+value.minWatts+"–"+value.maxWatts+" W/m². Wymaga potwierdzenia obliczeniem OZC; nie jest to moc znamionowa pompy.";
}
