export function canUseDekonicaQuotes(company){
 return Boolean(company?.id&&company.status==="ACTIVE"&&["OWNER","ADMIN"].includes(company.role)&&company.slug?.toLowerCase()==="dekonica");
}
export function normalizeQuoteType(value){
 return value==="magazyn"?"magazyn":"pc";
}
