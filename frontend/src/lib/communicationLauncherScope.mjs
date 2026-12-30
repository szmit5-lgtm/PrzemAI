import {companyIdFromPath,readCompanySelection,readSetupSelection} from "./companyNavigation.mjs";

const validId = id => typeof id === "string" && /^[a-zA-Z0-9_-]+$/.test(id);

// A remembered company is relevant only on the multi-company dashboard and
// setup. Legacy account-wide screens must not masquerade as company screens.
export function communicationLauncherScope(pathname,search,storage){
 const params=new URLSearchParams(search);
 let requested="";
 const routeId=companyIdFromPath(pathname);
 if(routeId)requested=routeId;
 else if(pathname==="/company/setup")requested=readSetupSelection(search,storage);
 else if(pathname==="/")requested=readCompanySelection(storage);
 else if(pathname==="/chat"&&params.get("zakres")!=="osobisty"){
  if(params.has("firma")){
   requested=params.get("firma");
   if(!validId(requested))return {kind:"unavailable"};
  }else if(params.has("organizationId")&&params.has("investmentId")){
   requested=params.get("organizationId");
   if(!validId(requested))return {kind:"unavailable"};
  }else return {kind:"account"};
 }else if(pathname?.startsWith("/company/")&&pathname!=="/company/bank/compare"){
  return {kind:"unavailable"};
 }
 if(!requested)return {kind:"account"};
 return validId(requested)?{kind:"company",id:requested}:{kind:"unavailable"};
}
