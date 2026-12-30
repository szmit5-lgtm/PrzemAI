// The hosted API currently supports paginated, explicitly authorized KSeF
// lists, not counterparties as a server query. Read a bounded batch only
// after explicit submission. No provider/AI, network outside existing API,
// storage or changes to user data.
export const INVOICE_PAGE_SIZE=100;
export const FINANCE_UI_PAGE_SIZE=50;
export const MAX_SEARCH_PAGES=10;
export const MAX_API_OFFSET=49900; // 50,000 rows, with every result reachable via existing 50-row finance pages.
const idPattern=/^[A-Za-z0-9_-]{1,128}$/;
const roles=new Set(["OWNER","ADMIN","MEMBER"]);
export const validSearchId=id=>typeof id==="string"&&idPattern.test(id);
export function authorizedSearchContext(org,id){
 return validSearchId(id)&&org?.id===id&&org.status==="ACTIVE"&&roles.has(org.role);
}
export function normalizedSearch(text){
 return typeof text==="string"?text.toLocaleLowerCase("pl-PL").normalize("NFD")
  .replace(/\p{M}/gu,"").replace(/ł/g,"l").trim().replace(/\s+/g," "):"";
}
export function validSearchQuery(query){
 return typeof query==="string"&&query.trim().length>=2&&query.trim().length<=120;
}
function matches(query,fields){
 const norm=normalizedSearch(query);
 if(!norm||!validSearchQuery(query))return false;
 const text=fields.map(normalizedSearch).join(" ");
 return norm.split(" ").every(part=>text.includes(part));
}
export function invoiceResult(row,query,id,index){
 if(!validSearchId(id)||!validSearchId(row?.id)||!["INCOMING","OUTGOING"].includes(row.direction)||
  !Number.isInteger(index)||index<0||index>MAX_API_OFFSET+INVOICE_PAGE_SIZE-1||
  (row.organizationId!=null&&row.organizationId!==id))return null;
 const incoming=row.direction==="INCOMING";
 const name=incoming?row.sellerName:row.buyerName;
 const nip=incoming?row.sellerNip:row.buyerNip;
 if(!matches(query,[name,nip,row.invoiceNumber,row.ksefNumber,row.project?.name]))return null;
 const params=new URLSearchParams({strona:String(Math.floor(index/FINANCE_UI_PAGE_SIZE)+1),faktura:row.id});
 return {id:row.id,name:typeof row.invoiceNumber==="string"&&row.invoiceNumber.trim()?row.invoiceNumber:"Faktura KSeF",
   counterparty:typeof name==="string"?name:"",direction:incoming?"Zakup":"Sprzedaż",
   date:typeof row.issueDate==="string"&&/^\d{4}-\d{2}-\d{2}/.test(row.issueDate)?row.issueDate.slice(0,10):null,
   href:"/company/"+encodeURIComponent(id)+"/finance?"+params.toString()+"#faktura-"+row.id};
}
export function documentResults(org,id,response,query){
 if(!authorizedSearchContext(org,id)||!["OWNER","ADMIN"].includes(org.role))return null;
 if(response?.success!==true||!Array.isArray(response.items)||response.items.length>120)return null;
 const counts=new Map();
 for(const row of response.items)if(validSearchId(row?.id))counts.set(row.id,(counts.get(row.id)||0)+1);
 let incomplete=response.items.length>=120;
 const items=[];
 for(const row of response.items){
  if(!validSearchId(row?.id)||typeof row.name!=="string"||!row.name.trim()||counts.get(row.id)!==1||
   (row.organizationId!=null&&row.organizationId!==id)){incomplete=true;continue;}
  if(matches(query,[row.name]))items.push({id:row.id,name:row.name,href:"/company/"+encodeURIComponent(id)+"/documents#plik-"+row.id});
 }
 return {items,incomplete};
}
export function readFinanceSearchTarget(search){
 const params=new URLSearchParams(search);
 const raw=params.get("strona"),id=params.get("faktura");
 if(!validSearchId(id)||!raw||!/^\d{1,4}$/.test(raw))return {page:0,id:null};
 const page=Number(raw)-1;
 if(!Number.isInteger(page)||page<0||page>Math.floor((MAX_API_OFFSET+INVOICE_PAGE_SIZE-1)/FINANCE_UI_PAGE_SIZE))return {page:0,id:null};
 return {page,id};
}
export function validateInvoicePage(response,id,offset){
 const data=response?.data;
 if(response?.success!==true||!data||data.limit!==INVOICE_PAGE_SIZE||data.offset!==offset||
  typeof data.hasMore!=="boolean"||!Array.isArray(data.items)||data.items.length>INVOICE_PAGE_SIZE||
  (data.hasMore&&data.items.length!==INVOICE_PAGE_SIZE))throw Error("Nieprawidłowa odpowiedź listy faktur.");
 const local=new Set();
 for(const row of data.items){
  if(!validSearchId(row?.id)||!["INCOMING","OUTGOING"].includes(row.direction)||local.has(row.id)||
   (row.organizationId!=null&&row.organizationId!==id))throw Error("Nie można potwierdzić danych listy faktur.");
  local.add(row.id);
 }
 return data;
}
// Each invocation rechecks the finance permission, and each individual source
// request is authenticated by the existing NIP-scoped API. No personal fallback.
export async function scanInvoiceBatch({org,id,query,start=0,previous=[],signal,checkStatus,loadPage}){
 if(!authorizedSearchContext(org,id)||!validSearchQuery(query)||!Number.isInteger(start)||start<0||
  start>MAX_API_OFFSET||start%INVOICE_PAGE_SIZE!==0||!Array.isArray(previous))throw Error("Nieprawidłowy zakres wyszukiwania.");
 const abort=()=>{if(signal?.aborted)throw new DOMException("Przerwano","AbortError");};
 abort();
 const status=await checkStatus(id,signal);abort();
 if(status?.success!==true||typeof status.data?.linked!=="boolean"||typeof status.data?.canView!=="boolean")
  throw Error("Nie można potwierdzić uprawnień finansowych.");
 if(!status.data.linked||!status.data.canView)return {status:status.data.linked?"denied":"unlinked",items:[],next:null,scanned:0,incomplete:false};
 const result=new Map(previous.map(x=>[x.id,x]));
 let offset=start,incomplete=false,scanned=start,next=null;
 for(let i=0;i<MAX_SEARCH_PAGES&&offset<=MAX_API_OFFSET;i++){
  abort();
  const data=validateInvoicePage(await loadPage(id,{offset,limit:INVOICE_PAGE_SIZE,signal}),id,offset);abort();
  for(let j=0;j<data.items.length;j++){
   const found=invoiceResult(data.items[j],query,id,offset+j);
   if(found){if(result.has(found.id))incomplete=true;result.set(found.id,found);}
  }
  scanned=offset+data.items.length;
  if(!data.hasMore){next=null;break;}
  offset+=INVOICE_PAGE_SIZE;
  if(offset>MAX_API_OFFSET){incomplete=true;next=null;break;}
  next=offset;
 }
 return {status:"ok",items:[...result.values()],next,scanned,incomplete};
}
