// Navigation never grants access; existing backend mailbox owner check remains required.
export function communicationAccess(company) {
 const owner=Boolean(typeof company?.id==="string" && /^[a-zA-Z0-9_-]+$/.test(company.id) && company.status==="ACTIVE" && company.role==="OWNER");
 return {whatsappInbox:owner,mailSetup:owner&&typeof company.slug==="string"&&company.slug.toLowerCase()==="dekonica"};
}
export function companyMailHref(company) {
 return communicationAccess(company).mailSetup?"/company/"+encodeURIComponent(company.id)+"/communication/mail":null;
}
