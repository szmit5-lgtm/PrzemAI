import {parseQuoteCents} from "./heatPumpQuote.mjs";
const MAX_COST=99999999999n; // parser upper bound in grosze
export const costLabels=["Urządzenie / jednostka główna","Osprzęt i materiały","Robocizna / montaż","Transport i rozładunek","Instalacje i zabezpieczenia","Projekt, pomiary i uruchomienie","Gwarancja, serwis i rezerwa","Inne koszty"];
export function freshQuoteCosts(){
 return costLabels.map((label,id)=>({id,label,quantity:"1",unit:"",skip:false}));
}
export function lineCost(row){
 if(row?.skip===true)return 0;
 const quantity=parseQuoteCents(row?.quantity),unit=parseQuoteCents(row?.unit);
 if(!(quantity>0)||unit===null||quantity>100000000)return null;
 const sum=(BigInt(quantity)*BigInt(unit)+50n)/100n;
 return sum<=MAX_COST?Number(sum):null;
}
export function detailedCost(rows){
 if(!Array.isArray(rows)||rows.length!==costLabels.length||rows.some((row,i)=>row?.id!==i))return {total:null,missing:costLabels.length};
 const values=rows.map(lineCost);
 const missing=values.filter(value=>value===null).length;
 if(missing)return {total:null,missing};
 const sum=values.reduce((total,x)=>total+BigInt(x),0n);
 return {total:sum<=MAX_COST?Number(sum):null,missing:0};
}
// Margin is (sale - cost) / sale, not markup on cost. Use ceiling
// rounding in grosze so the quoted price does not undershoot the target.
export function priceForTargetMargin(costCents,margin){
 const basis=parseQuoteCents(margin);
 if(!Number.isSafeInteger(costCents)||costCents<=0||BigInt(costCents)>MAX_COST||basis===null||basis>=10000)return null;
 const divisor=10000n-BigInt(basis);
 const price=(BigInt(costCents)*10000n+divisor-1n)/divisor;
 return price<=MAX_COST?Number(price):null;
}
export function centsInput(cents){
 if(!Number.isSafeInteger(cents)||cents<0)return "";
 return String(Math.floor(cents/100))+","+String(cents%100).padStart(2,"0");
}
