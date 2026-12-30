"use client";
import {useRef,useState} from "react";
import {emptyCatalogCsv,parseCatalogCsv,parseCatalogRows,checkCatalogXlsx,MAX_CATALOG_BYTES} from "@/lib/quoteCatalog.mjs";
export default function QuoteCatalogImport({catalog,onImport}){
 const [status,setStatus]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 const token=useRef(0);
 async function load(event){
  const file=event.target.files?.[0];event.target.value="";if(!file)return;
  const id=++token.current;
  setBusy(true);setError(false);setStatus("Odczytuję plik…");
  try{
   if(file.size===0||file.size>MAX_CATALOG_BYTES)throw Error("Plik musi mieć od 1 bajtu do 2 MB.");
   let rows;
   if(/\.csv$/i.test(file.name))rows=parseCatalogCsv(new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer()));
   else if(/\.xlsx$/i.test(file.name)){
    checkCatalogXlsx(new Uint8Array(await file.arrayBuffer()));
    const {readSheet}=await import("read-excel-file/browser");
    rows=await readSheet(file,1);
   }else throw Error("Użyj pliku XLSX lub CSV UTF-8.");
   const entries=parseCatalogRows(rows);
   if(id!==token.current)return;
   onImport(entries);setStatus("Wczytano "+entries.length+" pozycji. Wybierz pompę lub magazyn poniżej.");
  }catch(e){if(id===token.current){setError(true);setStatus((e instanceof Error?e.message:"Nie można odczytać pliku.")+" Poprzedni cennik pozostaje bez zmian.");}}
  finally{if(id===token.current)setBusy(false);}
 }
 return <section className="mt-4 rounded-2xl border border-sky-500 bg-[#101c31] p-4" aria-label="Firmowy cennik i koszty">
  <h2 className="font-bold text-sky-100">Własny cennik i koszty</h2>
  <p className="mt-1 text-sm text-slate-300">Wczytaj Excel (.xlsx) lub CSV z pakietami montażowymi. System wyliczy cenę, marżę i zysk z rzeczywistych danych. Dane pozostają w tej karcie do odświeżenia, bez wysyłania na serwer.</p>
  <div className="mt-3 flex flex-wrap items-center gap-3">
   <label className="inline-flex min-h-11 cursor-pointer items-center rounded-xl bg-blue-700 px-3 font-bold focus-within:outline-2 focus-within:outline-sky-200">Wczytaj cennik<input aria-label="Wczytaj cennik" type="file" accept=".xlsx,.csv" disabled={busy} onChange={load} className="sr-only"/></label>
   <a href={"data:text/csv;charset=utf-8,"+encodeURIComponent(emptyCatalogCsv())} download="PrzemAI-szablon-cennika.csv" className="inline-flex min-h-11 items-center rounded-xl border border-slate-500 px-3 font-semibold text-sky-100">Pobierz szablon Excel / CSV</a>
  </div>
  <p className="mt-2 text-xs text-slate-400">Pierwszy arkusz, nagłówki zgodne z szablonem. Typ: PC lub MAGAZYN; koszty netto w PLN, 0 tylko gdy koszt rzeczywiście nie występuje. Ważność RRRR-MM-DD. Zapisz wartości, nie formuły. Do 500 pakietów.</p>
  {status&&<p role={error?"alert":"status"} className={"mt-2 text-sm "+(error?"text-amber-100":"text-sky-100")}>{status}</p>}
  {catalog.entries.length>0&&<p className="mt-2 text-sm text-slate-300">Aktywny cennik w tej karcie: {catalog.entries.filter(x=>x.kind==="pc").length} PC, {catalog.entries.filter(x=>x.kind==="magazyn").length} magazynów.</p>}
 </section>;
}
