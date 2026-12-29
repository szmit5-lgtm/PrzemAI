// Configuration guidance is always read-only. The company inbox may only be
// mounted after the current server response confirms active OWNER membership.
export function communicationAccess(company) {
 return {whatsappInbox:Boolean(company?.id && company.status==="ACTIVE" && company.role==="OWNER")};
}
