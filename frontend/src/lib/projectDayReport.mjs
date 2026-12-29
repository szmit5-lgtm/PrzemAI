const fields=[
 ["work","Wykonane prace i ilości"],
 ["people","Ludzie, sprzęt i materiały"],
 ["issues","Problemy, usterki i zmiany"],
 ["costs","Koszty dodatkowe / zgłoszone roszczenia"],
 ["tomorrow","Plan na następny dzień i decyzje"]
];
const clean=(value,max=2000)=>typeof value==="string"?value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,"").trim().slice(0,max):"";
const single=value=>clean(value,180).replace(/\s+/g," ");
const idOk=value=>typeof value==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
export function validReportDate(value){
 if(typeof value!=="string"||!/^20\d{2}-\d{2}-\d{2}$/.test(value))return false;
 const d=new Date(value+"T00:00:00Z");
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;
}
export function projectDayReport(panel,organizationId,investmentId,reportDate,input){
 const project=panel?.investment;
 if(!idOk(organizationId)||!idOk(investmentId)||project?.id!==investmentId||project.organizationId!==organizationId||
   typeof project.name!=="string"||!project.name.trim()||!validReportDate(reportDate)||!input||!Array.isArray(panel.tasks))return null;
 const values=fields.map(([key,label])=>({label,value:clean(input[key])}));
 if(!values.some(v=>v.value))return null;
 const counts={TODO:0,IN_PROGRESS:0,DONE:0};
 const tasks=[];const used=new Set();let incomplete=panel.moreTasks===true;
 for(const t of panel.tasks){
  if(!idOk(t?.id)||used.has(t.id)||!Object.hasOwn(counts,t.status)||!single(t.title)||
   (t.organizationId!=null&&t.organizationId!==organizationId)||(t.investmentId!=null&&t.investmentId!==investmentId)){incomplete=true;continue;}
  used.add(t.id);counts[t.status]++;
  if(t.status!=="DONE")tasks.push("- "+single(t.title)+(typeof t.dueDate==="string"&&validReportDate(t.dueDate.slice(0,10))?" (termin "+t.dueDate.slice(0,10)+")":""));
 }
 const output=["SZKIC RAPORTU DZIENNEGO – do sprawdzenia i zatwierdzenia", "Inwestycja: "+single(project.name),"Dzień raportu: "+reportDate,
  "Obserwacje wprowadzone ręcznie (brak odpowiedzi nie oznacza braku zdarzeń).","",
  ...values.flatMap(({label,value})=>[label+":",value||"Nie podano.",""]),
  "Stan rejestru zadań w momencie przygotowania szkicu (nie jest to wykaz prac wykonanych tego dnia):",
  ["Do wykonania: "+counts.TODO,"W trakcie: "+counts.IN_PROGRESS,"Zakończone w rejestrze: "+counts.DONE].join(" | "),
  ...(tasks.length?tasks:["Brak otwartych pozycji w pobranym zakresie."]),
  ...(incomplete?["Uwaga: lista zadań może być niepełna."]:[]),
  "", "Dokumentacja zdjęciowa i potwierdzenia: uzupełnić po zweryfikowaniu źródeł.",
  "Raport nie stanowi akceptacji zmian, odbioru robót ani potwierdzenia kosztów. Nie wysłano go automatycznie."].join("\n");
 return {name:"Szkic-raportu-dziennego-"+reportDate+".txt",text:output};
}
export function investmentTabFromHash(hash){
 const key=typeof hash==="string"?hash.replace(/^#/,""):"";
 if(key.startsWith("task-"))return "zadania";
 return ["podsumowanie","dokumenty","zadania","finanse","sprawozdania","zespol"].includes(key)?key:"podsumowanie";
}
export function assignedProjectTeam(organizationId,investmentId,investments,members){
 if(!idOk(organizationId)||!idOk(investmentId)||investments?.success!==true||
  investments.data?.scope!=="ORGANIZATION_PROJECTS_ONLY"||!Array.isArray(investments.data.items)||
  members?.success!==true||!Array.isArray(members.data))return null;
 const matches=investments.data.items.filter(p=>p?.id===investmentId&&p.organizationId===organizationId);
 if(matches.length!==1||!Array.isArray(matches[0].assignedUserIds))return null;
 const assigned=new Set(matches[0].assignedUserIds.filter(idOk));
 const visible=members.data.filter(m=>m?.status==="ACTIVE"&&assigned.has(m.user?.id)&&typeof m.user?.email==="string"&&m.user.email.trim()&&(m.organizationId==null||m.organizationId===organizationId));
 const seen=new Set(),items=[];
 for(const m of visible)if(!seen.has(m.user.id)){seen.add(m.user.id);items.push({id:m.user.id,email:m.user.email,role:m.role});}
 return {items,incomplete:assigned.size!==items.length||matches[0].assignedUserIds.length!==assigned.size};
}
