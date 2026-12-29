const owners=new Set(["OWNER","ADMIN"]), open=new Set(["TODO","IN_PROGRESS"]);
const priorities=["URGENT","HIGH","MEDIUM","LOW"];
const calendar=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"});
export function canReadCompanyToday(org){
 return typeof org?.id==="string"&&org.id.length>0&&org.status==="ACTIVE"&&owners.has(org.role);
}
function day(value){
 const d=value instanceof Date?value:new Date(value);
 if(!Number.isFinite(d.getTime()))return null;
 const f=Object.fromEntries(calendar.formatToParts(d).map(x=>[x.type,x.value]));
 return {key:f.year+"-"+f.month+"-"+f.day,index:Date.UTC(Number(f.year),Number(f.month)-1,Number(f.day))/86400000};
}
function deadline(value){
 if(value===null)return {day:null};
 if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value))return null;
 const parsed=new Date(value);
 if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==value.slice(0,10))return null;
 return {day:day(parsed)};
}
// Scope and active owner/admin must be verified by both directory and workspace response.
export function companyToday(org,payload,now=new Date()){
 if(!canReadCompanyToday(org)||payload?.scope!=="ORGANIZATION_ONLY"||
    payload.company?.id!==org.id||payload.company.status!=="ACTIVE"||
    payload.company.role!==org.role||!Array.isArray(payload.tasks))return null;
 const today=day(now);
 if(!today)return null;
 const ids=new Map();
 for(const t of payload.tasks)if(typeof t?.id==="string"&&t.id)ids.set(t.id,(ids.get(t.id)||0)+1);
 const items=[];let incomplete=payload.tasks.length>=150;
 for(const t of payload.tasks){
  if(typeof t?.id!=="string"||!t.id||ids.get(t.id)!==1||t.metadata?.organizationId!==org.id||
     t.investmentId!=null||t.investmentScoped===true){incomplete=true;continue;}
  if(t.status==="DONE")continue;
  if(!open.has(t.status)||!priorities.includes(t.priority)||typeof t.title!=="string"||!t.title.trim()){incomplete=true;continue;}
  const due=deadline(t.dueDate);
  if(!due){incomplete=true;continue;}
  const days=due.day===null?null:due.day.index-today.index;
  const rank=days!==null&&days<0?0:days===0?1:t.priority==="URGENT"?2:t.priority==="HIGH"?3:days!==null&&days<=7?4:null;
  if(rank===null)continue;
  const label=["Po terminie","Dzisiaj","Pilne","Wysoki priorytet","Najbliższe 7 dni"][rank];
  items.push({id:t.id,title:t.title.trim(),due:due.day?.key||null,label,rank,days,priority:t.priority});
 }
 items.sort((a,b)=>a.rank-b.rank||(a.days??Infinity)-(b.days??Infinity)||priorities.indexOf(a.priority)-priorities.indexOf(b.priority)||(a.id<b.id?-1:a.id>b.id?1:0));
 return {items:items.slice(0,3).map(({id,title,due,label})=>({id,title,due,label})),incomplete};
}
