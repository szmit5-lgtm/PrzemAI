import {parseQuoteCents} from "./heatPumpQuote.mjs";
import {freshQuoteCosts,detailedCost,centsInput,priceForTargetMargin} from "./quoteCostBreakdown.mjs";

export const catalogHeaders=Object.freeze(["Typ","Model","Moc_kW","Pojemność_kWh","Urządzenie_netto","Osprzęt_netto","Montaż_netto","Transport_netto","Instalacje_netto","Uruchomienie_netto","Serwis_netto","Inne_netto","Marża_pct","VAT_pct","Waluta","Ważne_do","Źródło","Zakres_dla_klienta"]);
export const MAX_CATALOG_BYTES=2*1024*1024;
export const MAX_CATALOG_ROWS=500;
export const emptyCatalogCsv=()=> "\uFEFF"+catalogHeaders.join(";")+"\r\n";
const headerKey=x=>typeof x==="string"?x.replace(/^\uFEFF/,"").trim().normalize("NFC").toLocaleLowerCase("pl-PL"):"";
const error=(message)=>{throw Error(message);};
const stringCell=x=>typeof x==="string"?x.trim():typeof x==="number"&&Number.isFinite(x)?String(x):"";
const dateCell=x=>x instanceof Date&&!Number.isNaN(x.valueOf())?x.toISOString().slice(0,10):stringCell(x);
const safeText=(x,max)=>typeof x==="string"&&x.trim().length>0&&x.trim().length<=max&&!/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(x)&&!/^[=+@]/.test(x.trim());
const numeric=x=>parseQuoteCents(stringCell(x));
const fmtDate=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"});
export function todayWarsaw(now=new Date()){
 const parts=Object.fromEntries(fmtDate.formatToParts(now).map(p=>[p.type,p.value]));
 return parts.year+"-"+parts.month+"-"+parts.day;
}
function validDate(x){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(x))return false;
 const d=new Date(x+"T00:00:00Z");
 return !Number.isNaN(d.valueOf())&&d.toISOString().slice(0,10)===x;
}
export function catalogExpired(entry,today=todayWarsaw()){return !entry||!validDate(entry.validUntil)||entry.validUntil<today;}

// UTF-8 semicolon CSV, compatible with Polish Excel. Quoted cells may
// contain semicolons, escaped quotes and newlines; malformed input fails closed.
export function parseCatalogCsv(input){
 if(typeof input!=="string"||input.length>MAX_CATALOG_BYTES)error("Plik CSV jest za duży lub nieprawidłowy.");
 const text=input.replace(/^\uFEFF/,"");
 const rows=[];let row=[],cell="",quoted=false,closed=false;
 const endCell=()=>{row.push(cell);cell="";closed=false;if(row.length>catalogHeaders.length)error("Za dużo kolumn: użyj szablonu ze średnikami.");};
 const endRow=()=>{endCell();rows.push(row);row=[];if(rows.length>MAX_CATALOG_ROWS+1)error("Maksymalnie 500 pozycji cennika.");};
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;continue;}
  if(c===';' ){endCell();continue;}
  if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;endRow();continue;}
  if(closed)error("Nieprawidłowy cudzysłów w pliku CSV.");
  if(c==='"'){if(cell.length)error("Nieprawidłowy cudzysłów w pliku CSV.");quoted=true;continue;}
  cell+=c;
 }
 if(quoted)error("Niezamknięty cudzysłów w pliku CSV.");
 if(row.length||cell.length||closed)endRow();
 return rows;
}

// Simple ZIP central-directory limits before parsing a local XLSX. Reject
// encrypted, ZIP64, multidisk or unusually large expanded workbooks.
export function checkCatalogXlsx(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length<22||bytes.length>MAX_CATALOG_BYTES)error("Nieprawidłowy lub za duży XLSX.");
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 let e=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--){if(v.getUint32(i,true)===0x06054b50&&i+22+v.getUint16(i+20,true)===bytes.length){e=i;break;}}
 if(e<0||v.getUint16(e+4,true)!==0||v.getUint16(e+6,true)!==0)error("Nieobsługiwany format XLSX.");
 const files=v.getUint16(e+10,true),size=v.getUint32(e+12,true),offset=v.getUint32(e+16,true);
 if(!files||files>100||v.getUint16(e+8,true)!==files||offset+size!==e)error("Nieobsługiwany katalog XLSX.");
 let pos=offset,total=0;
 for(let i=0;i<files;i++){
  if(pos+46>e||v.getUint32(pos,true)!==0x02014b50)error("Uszkodzony XLSX.");
  const flags=v.getUint16(pos+8,true),method=v.getUint16(pos+10,true);
  const compressed=v.getUint32(pos+20,true),expanded=v.getUint32(pos+24,true);
  const local=v.getUint32(pos+42,true);
  total+=expanded;
  if((flags&1)||!(method===0||method===8)||expanded>8*1024*1024||total>12*1024*1024||compressed>bytes.length||local+30>offset||v.getUint32(local,true)!==0x04034b50)error("XLSX jest zaszyfrowany lub zbyt duży po rozpakowaniu.");
  pos+=46+v.getUint16(pos+28,true)+v.getUint16(pos+30,true)+v.getUint16(pos+32,true);
 }
 if(pos!==e)error("Uszkodzony katalog XLSX.");
 return true;
}

export function parseCatalogRows(rows,today=todayWarsaw()){
 if(!Array.isArray(rows)||rows.length<2||rows.length>MAX_CATALOG_ROWS+1)error("Cennik musi mieć nagłówek i 1–500 pozycji.");
 const h=rows[0];if(!Array.isArray(h)||h.length!==catalogHeaders.length)error("Nagłówki nie pasują do naszego szablonu.");
 const key=h.map(headerKey),columns=catalogHeaders.map(x=>key.indexOf(headerKey(x)));
 if(columns.some(x=>x<0)||new Set(key).size!==key.length)error("Brak wymaganych kolumn lub powtórzony nagłówek. Pobierz szablon.");
 const result=[],seen=new Set();
 for(let i=1;i<rows.length;i++){
  const row=rows[i];if(!Array.isArray(row)||row.length>h.length)error("Nieprawidłowy wiersz "+(i+1)+".");
  if(row.every(x=>x===null||x===undefined||(typeof x==="string"&&!x.trim())))continue;
  const [type,model,power,capacity,...rest]=columns.map(j=>row[j]);
  const kind=stringCell(type).toLowerCase(),name=stringCell(model);
  const fail=msg=>error("Wiersz "+(i+1)+": "+msg);
  if(!["pc","magazyn"].includes(kind))fail("Typ musi być PC albo MAGAZYN.");
  if(!safeText(name,120))fail("Podaj nazwę modelu lub pakietu.");
  const p=numeric(power),c=numeric(capacity);
  if(!(p>0)||p>(kind==="pc"?1000000:100000000))fail("Podaj prawidłową moc w kW.");
  if(kind==="magazyn"&&(!(c>0)||c>100000000))fail("Podaj pojemność magazynu w kWh.");
  if(kind==="pc"&&stringCell(capacity)!=="")fail("Pojemność kWh dotyczy wyłącznie magazynu.");
  const costs=rest.slice(0,8).map(numeric);
  if(costs.some(v=>v===null)||!(costs[0]>0))fail("Wszystkie 8 kosztów netto muszą być uzupełnione; koszt urządzenia > 0. Wpisz 0, gdy koszt nie występuje.");
  const margin=numeric(rest[8]),vat=numeric(rest[9]),currency=stringCell(rest[10]).toUpperCase(),validUntil=dateCell(rest[11]),source=stringCell(rest[12]),scope=stringCell(rest[13]);
  if(margin===null||margin>=10000)fail("Marża musi wynosić od 0 do poniżej 100%.");
  if(vat===null||vat>10000)fail("Wpisz stawkę VAT w procentach.");
  if(currency!=="PLN")fail("Przelicz koszt na PLN netto przed importem.");
  if(!validDate(validUntil)||validUntil<today)fail("Podaj aktualny termin ważności (RRRR-MM-DD).");
  if(!safeText(source,160))fail("Podaj identyfikator źródła ceny.");
  if(!safeText(scope,1000))fail("Podaj zakres prac przeznaczony dla klienta.");
  const id=kind+":"+name.toLocaleLowerCase("pl-PL");
  if(seen.has(id))fail("Powtórzony model/pakiet. Nadaj wariantom różne nazwy.");
  seen.add(id);
  const costRows=freshQuoteCosts().map((r,index)=>({...r,unit:centsInput(costs[index])}));
  const total=detailedCost(costRows).total,sale=priceForTargetMargin(total,centsInput(margin));
  if(total===null||sale===null)fail("Suma lub cena przekracza zakres kalkulatora.");
  result.push({id,kind,model:name,power:centsInput(p),capacity:kind==="magazyn"?centsInput(c):"",rows:costRows,costCents:total,saleCents:sale,margin:centsInput(margin),vat:centsInput(vat),validUntil,source,scope});
 }
 if(!result.length)error("Brak pozycji cennika.");
 return result;
}
