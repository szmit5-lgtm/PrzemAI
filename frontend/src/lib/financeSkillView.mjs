const validId=id=>typeof id==="string"&&id!=="personal"&&/^[A-Za-z0-9_-]{1,128}$/.test(id);
export const validYear=year=>Number.isInteger(year)&&year>=2020&&year<=2100;
export const validSkillScope=(scope,id)=>validId(id)&&scope?.id===id&&scope.canView===true;
const currency=value=>typeof value==="string"&&/^[A-Z]{3}$/.test(value)?value:null;
const money=value=>typeof value==="string"&&/^-?\d+(?:\.\d{1,2})?$/.test(value)?value:null;
const count=value=>Number.isSafeInteger(value)&&value>=0?value:null;
const date=value=>typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value?value:null;
export function skillView(response,id,year){
 const data=response?.data;
 if(response?.success!==true||!validId(id)||!validYear(year)||data?.key!=="finance-summary"||data.version!==1||data.mode!=="read-only"||data.organizationId!==id||data.invoiceYear!==year)throw Error("Niepotwierdzony zakres raportu.");
 const inv=data.invoiceReport,bank=data.bankReport;
 if(!["unavailable","stored-data","no-data"].includes(inv?.status)||!["stored-data","unavailable-or-no-data"].includes(bank?.status)||!Array.isArray(inv.rows)||inv.rows.length>300||!Array.isArray(bank.balances)||bank.balances.length>100)throw Error("Nieprawidłowa odpowiedź raportu.");
 const rows=inv.status==="stored-data"?inv.rows.map(r=>{
  if(!new RegExp("^"+year+"-(?:0[1-9]|1[0-2])$").test(r?.month)||!currency(r.currency)||!["INCOMING","OUTGOING"].includes(r.direction))throw Error("Nieprawidłowy zakres faktur.");
  return {month:r.month,currency:r.currency,direction:r.direction,count:count(r.count),gross:money(r.grossKnownSubtotal),net:money(r.netKnownSubtotal),vat:money(r.vatKnownSubtotal),missingGross:count(r.missingGross),missingNet:count(r.missingNet),missingVat:count(r.missingVat)};
 }):[];
 const balances=bank.status==="stored-data"?bank.balances.map(r=>({account:count(r?.account),currency:currency(r?.currency),balance:money(r?.balance),date:date(r?.balanceDate)})):[];
 return {rows,balances,invoiceStatus:inv.status,bankStatus:bank.status,limited:inv.limited===true||bank.limited===true};
}
export function skillError(error){
 return error?.status===401?"Sesja wygasła. Zaloguj się ponownie.":error?.status===403?"Brak potwierdzonego dostępu do raportu.":error?.status===404?"Raport nie jest dostępny (funkcja może nie być wdrożona).":"Nie udało się potwierdzić raportu. Dane nie są wyświetlane.";
}
