const money = new Intl.NumberFormat("pl-PL", {style:"currency",currency:"PLN"});
const percent = new Intl.NumberFormat("pl-PL", {minimumFractionDigits:2,maximumFractionDigits:2});
export function parseQuoteCents(raw){
 if(typeof raw!=="string")return null;
 const value=raw.trim();
 if(!/^(?:\d{1,9}|\d{1,3}(?:[ \u00a0\u202f]\d{3}){1,2})(?:[,.]\d{1,2})?$/.test(value))return null;
 const [whole,fraction=""]=value.replace(/[ \u00a0\u202f]/g,"").split(/[,.]/);
 return Number(whole)*100+Number(fraction.padEnd(2,"0"));
}
export function heatPumpQuote({power,scope,sale,cost}){
 const kw=parseQuoteCents(power), saleCents=parseQuoteCents(sale), costCents=parseQuoteCents(cost);
 const description=typeof scope==="string"?scope.trim():"";
 const financials=saleCents>0&&costCents!==null
  ?{profitCents:saleCents-costCents,marginPercent:(saleCents-costCents)/saleCents*100}:null;
 const draft=financials&&kw>0&&kw<=1000000&&description.length>0&&description.length<=1400
  ?["DEKONICA | Projekt oferty","Pompa ciepła z montażem","Moc: "+percent.format(kw/100)+" kW","Zakres: "+description,"Cena sprzedaży: "+money.format(saleCents/100)+" netto","Projekt do akceptacji. Nie stanowi potwierdzenia zamówienia."].join("\n"):null;
 return {financials,draft};
}
export function quoteMoney(cents){return money.format(cents/100);}
export function quotePercent(value){return percent.format(value)+"%";}
