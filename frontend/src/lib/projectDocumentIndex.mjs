// The investment panel only exposes id, name, size, createdAt, isInvestmentReport.
// Search existing names; never infer discipline, revision, or approval from a filename/date.
export function projectDocumentIndex(panel,organizationId,investmentId,query=""){
 if(!organizationId||!investmentId||panel?.investment?.organizationId!==organizationId||
    panel?.investment?.id!==investmentId||!Array.isArray(panel.documents))return null;
 const needle=String(query).trim().normalize("NFC").toLocaleLowerCase("pl-PL");
 const seen=new Set(), files=[];
 for(const file of panel.documents){
  if(typeof file?.id!=="string"||!file.id||typeof file.name!=="string"||!file.name.trim()||
     file.isInvestmentReport!==false||seen.has(file.id))continue;
  // The actual API omits per-row scope. If future responses include it, reject foreign rows.
  if((file.organizationId!=null&&file.organizationId!==organizationId)||
     (file.investmentId!=null&&file.investmentId!==investmentId))continue;
  seen.add(file.id);
  if(!file.name.normalize("NFC").toLocaleLowerCase("pl-PL").includes(needle))continue;
  const uploaded=typeof file.createdAt==="string"&&/^\d{4}-\d{2}-\d{2}T/.test(file.createdAt)&&Number.isFinite(Date.parse(file.createdAt))?file.createdAt:null;
  files.push({id:file.id,name:file.name,uploaded});
 }
 return files;
}
