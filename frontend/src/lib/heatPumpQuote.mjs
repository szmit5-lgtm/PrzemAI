const money = new Intl.NumberFormat("pl-PL", {style:"currency",currency:"PLN"});
const percent = new Intl.NumberFormat("pl-PL", {minimumFractionDigits:2,maximumFractionDigits:2});
export function parseQuoteCents(raw){
 if(typeof raw!=="string")return null;
 const value=raw.trim();
 if(!/^(?:\d{1,9}|\d{1,3}(?:[ \u00a0\u202f]\d{3}){1,2})(?:[,.]\d{1,2})?$/.test(value))return null;
 const [whole,fraction=""]=value.replace(/[ \u00a0\u202f]/g,"").split(/[,.]/);
 return Number(whole)*100+Number(fraction.padEnd(2,"0"));
}
function quoteFinancials(saleCents,costCents){
 return saleCents>0&&costCents!==null
  ?{profitCents:saleCents-costCents,marginPercent:(saleCents-costCents)/saleCents*100}:null;
}
export function heatPumpQuote({power,scope,sale,cost}){
 const kw=parseQuoteCents(power), saleCents=parseQuoteCents(sale), costCents=parseQuoteCents(cost);
 const description=typeof scope==="string"?scope.trim():"";
 const financials=quoteFinancials(saleCents,costCents);
 const draft=financials&&kw>0&&kw<=1000000&&description.length>0&&description.length<=1400
  ?["DEKONICA | Projekt oferty","Pompa ciepła z montażem","Moc: "+percent.format(kw/100)+" kW","Zakres: "+description,"Cena sprzedaży: "+money.format(saleCents/100)+" netto","Projekt do akceptacji. Nie stanowi potwierdzenia zamówienia."].join("\n"):null;
 return {financials,draft};
}
export function quoteMoney(cents){return money.format(cents/100);}
export function quotePercent(value){return percent.format(value)+"%";}

// The tax rate is an explicit, reviewed input, never inferred from the job.
export function quoteTax({sale,vat}){
 const saleCents=parseQuoteCents(sale), rateBasisPoints=parseQuoteCents(vat);
 if(!(saleCents>0)||rateBasisPoints===null||rateBasisPoints>10000)return null;
 // Integer cents and basis points. Bound imposed by parseQuoteCents keeps this product safe.
 const vatCents=Math.floor((saleCents*rateBasisPoints+5000)/10000);
 return {saleCents,rateBasisPoints,vatCents,grossCents:saleCents+vatCents};
}
const escapeHtml=value=>String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
export function printableHeatPumpQuote(values){
 const {draft}=heatPumpQuote(values);
 const tax=quoteTax(values);
 if(!draft||!tax)return null;
 const kw=parseQuoteCents(values.power);
 return printableDekonicaQuote("Pompa ciepła z montażem",[["Moc pompy",percent.format(kw/100)+" kW"]],values.scope,tax);
}

export function energyStorageQuote({capacity,power,scope,sale,cost}){
 const kwh=parseQuoteCents(capacity),kw=parseQuoteCents(power),saleCents=parseQuoteCents(sale),costCents=parseQuoteCents(cost);
 const financials=quoteFinancials(saleCents,costCents);
 const description=typeof scope==="string"?scope.trim():"";
 const draft=financials&&description.length>0&&description.length<=1400&&kwh>0&&kwh<=100000000&&kw>0&&kw<=100000000
  ?["DEKONICA | Projekt oferty","Magazyn energii z montażem","Pojemność: "+percent.format(kwh/100)+" kWh","Moc: "+percent.format(kw/100)+" kW","Zakres: "+description,"Cena sprzedaży: "+money.format(saleCents/100)+" netto","Projekt do akceptacji. Nie stanowi potwierdzenia zamówienia."].join("\n"):null;
 return {financials,draft};
}

export function printableEnergyStorageQuote(values){
 const {draft}=energyStorageQuote(values);
 const tax=quoteTax(values);
 if(!draft||!tax)return null;
 return printableDekonicaQuote("Magazyn energii z montażem",[["Pojemność magazynu",percent.format(parseQuoteCents(values.capacity)/100)+" kWh"],["Moc magazynu",percent.format(parseQuoteCents(values.power)/100)+" kW"]],values.scope,tax);
}

function printableDekonicaQuote(title,technicalRows,scope,tax){
 const rows=[
  ...technicalRows,
  ["Cena netto",quoteMoney(tax.saleCents)],
  ["VAT ("+quotePercent(tax.rateBasisPoints/100)+")",quoteMoney(tax.vatCents)],
  ["Cena brutto",quoteMoney(tax.grossCents)]
 ].map(([label,value])=>'<tr><th scope="row">'+escapeHtml(label)+'</th><td>'+escapeHtml(value)+'</td></tr>').join("");
 // Deliberately omit costs and margin. Standalone document has no remote dependencies or script.
 return '<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>Dekonica — projekt oferty</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:760px;margin:32px auto;padding:24px;color:#162640}h1{font-size:28px}h2{font-size:20px}header{border-bottom:4px solid #185ca8;padding-bottom:18px}.draft{font-weight:bold;border:2px solid #a3691b;padding:12px;margin:18px 0}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:10px;border-bottom:1px solid #aeb8c7}td{text-align:right;font-weight:600}.scope{white-space:pre-wrap;overflow-wrap:anywhere}footer{margin-top:24px;font-size:13px}@media print{body{margin:0;padding:0;max-width:none}tr{break-inside:avoid}@page{margin:18mm}}</style></head><body><header><strong>DEKONICA</strong><h1>'+escapeHtml(title)+'</h1></header><p class="draft">PROJEKT OFERTY — DO AKCEPTACJI</p><table>'+rows+'</table><h2>Zakres prac</h2><p class="scope">'+escapeHtml(scope.trim())+'</p><footer>Projekt do weryfikacji warunków oraz stawki VAT przez osobę upoważnioną. Nie stanowi potwierdzenia zamówienia.</footer></body></html>';
}
