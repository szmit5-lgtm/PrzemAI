"use strict";
const prisma=require("../../lib/prisma");
const {OrganizationService,OrganizationError}=require("./OrganizationService");
const {
 MailSetupError,notReady,forbidden,invalid,unavailable,
 credentialKey,allowedDomains,validateInput,seal,unseal,HomePlScopedMail,validHost
}=require("../../lib/companyMailSecurity");
const accountMeta={id:true,email:true,imapHost:true,state:true,testedAt:true,createdAt:true,updatedAt:true};
const scoped=(userId,organizationId)=>({ownerUserId:userId,organizationId});
const RATE_MAX=10,RATE_WINDOW_MS=15*60*1000,MAX_ACCOUNTS=10;
const safeId=id=>typeof id==="string"&&/^[a-zA-Z0-9_-]{1,100}$/.test(id);
class OrganizationMailSetupService{
 constructor({db=prisma,env=process.env,mail=new HomePlScopedMail(),now=()=>new Date()}={}){
  this.db=db;this.env=env;this.mail=mail;this.now=now;
  this.orgs=new OrganizationService({db});
 }
 async requireOwner(userId,orgId){
  if(!safeId(userId)||!safeId(orgId))throw forbidden();
  try{return await this.orgs.membership(userId,orgId,["OWNER"]);}
  catch(e){if(e instanceof OrganizationError)throw forbidden();throw e;}
 }
 // Lock both rows in the saving/disconnect transaction so a membership or
 // organization revocation cannot race a successful credential write.
 async ownerLock(tx,userId,orgId){
  const rows=await tx.$queryRaw`
   SELECT m."id" FROM "OrganizationMembership" m
   JOIN "Organization" o ON o."id"=m."organizationId"
   WHERE m."userId"=${userId} AND m."organizationId"=${orgId}
     AND m."role"='OWNER' AND m."status"='ACTIVE' AND o."status"='ACTIVE'
   FOR UPDATE OF m,o`;
  if(!Array.isArray(rows)||rows.length!==1)throw forbidden();
 }
 configuration(orgId){
  const key=credentialKey(this.env);
  const domains=allowedDomains(this.env,orgId);
  return {key,domains};
 }
 async setup(userId,orgId){
  await this.requireOwner(userId,orgId);
  let domains;
  try{({domains}=this.configuration(orgId));}
  catch(e){if(e instanceof MailSetupError&&e.status===503)return {ready:false,domains:[],accounts:[],provider:"HOME_PL",mode:"READ_ONLY"};throw e;}
  const accounts=await this.db.organizationMailAccount.findMany({where:scoped(userId,orgId),select:accountMeta,orderBy:{createdAt:"asc"},take:MAX_ACCOUNTS});
  return {ready:true,domains,accounts,provider:"HOME_PL",mode:"READ_ONLY",headerLimit:50};
 }
 async attempt(userId){
  const bucket=new Date(Math.floor(this.now().getTime()/RATE_WINDOW_MS)*RATE_WINDOW_MS);
  // A single atomic upsert: concurrent requests across replicas cannot
  // consume more than the per-user window. No credentials in SQL.
  const rows=await this.db.$queryRaw`
   INSERT INTO "MailSetupAttemptBucket" ("userId","bucket","count")
   VALUES (${userId},${bucket},1)
   ON CONFLICT ("userId","bucket") DO UPDATE SET "count"=LEAST("MailSetupAttemptBucket"."count"+1,${RATE_MAX+1}::int)
   RETURNING "count"`;
  if(!Array.isArray(rows)||rows.length!==1||!Number.isInteger(rows[0]?.count))throw notReady();
  if(rows[0].count>RATE_MAX)throw new MailSetupError(429,"Za dużo prób połączenia. Spróbuj za kilkanaście minut.");
 }
 async test(userId,orgId,input){
  await this.requireOwner(userId,orgId);
  const {domains}=this.configuration(orgId);
  const config=validateInput(input,domains);
  await this.attempt(userId);
  if(await this.mail.test(config)!==true)throw unavailable();
  await this.requireOwner(userId,orgId);
  return {tested:true,mode:"READ_ONLY"};
 }
 async connect(userId,orgId,input){
  await this.requireOwner(userId,orgId);
  const {key,domains}=this.configuration(orgId);
  const config=validateInput(input,domains);
  if(input.confirmStore!==true)throw new MailSetupError(400,"Potwierdź zapis konta w PrzemAI w trybie odczytu.");
  const match={...scoped(userId,orgId),email:config.email};
  const known=await this.db.organizationMailAccount.findFirst({where:match,select:{id:true,state:true}});
  if(known?.state==="CONNECTED")throw new MailSetupError(409,"Ta skrzynka jest już podłączona w tej spółce.");
  await this.attempt(userId);
  // Re-test the exact submitted credentials at save time, never trust
  // a client flag or a stale success from another tenant.
  if(await this.mail.test(config)!==true)throw unavailable();
  return this.db.$transaction(async tx=>{
   await this.ownerLock(tx,userId,orgId);
   const count=await tx.organizationMailAccount.count({where:scoped(userId,orgId)});
   const current=await tx.organizationMailAccount.findFirst({where:match,select:{id:true,state:true,revision:true}});
   if(current?.state==="CONNECTED")throw new MailSetupError(409,"Ta skrzynka jest już podłączona w tej spółce.");
   if(!current&&count>=MAX_ACCOUNTS)throw new MailSetupError(409,"Limit skrzynek tej spółki został osiągnięty.");
   const revision=current?current.revision+1:1;
   const credential=seal(config.password,key,{...match,imapHost:config.imapHost,revision});
   const data={imapHost:config.imapHost,credential,state:"CONNECTED",testedAt:this.now(),revision};
   if(current){
    const changed=await tx.organizationMailAccount.updateMany({where:{id:current.id,...match,state:"DISCONNECTED",revision:current.revision},data});
    if(changed.count!==1)throw forbidden();
    return tx.organizationMailAccount.findFirstOrThrow({where:{id:current.id,...match},select:accountMeta});
   }
   return tx.organizationMailAccount.create({data:{...match,...data},select:accountMeta});
  });
 }
 async inbox(userId,orgId,accountId){
  await this.requireOwner(userId,orgId);
  if(!safeId(accountId))throw forbidden();
  const {key,domains}=this.configuration(orgId);
  const where={id:accountId,...scoped(userId,orgId),state:"CONNECTED"};
  const account=await this.db.organizationMailAccount.findFirst({where,select:{...accountMeta,credential:true,organizationId:true,ownerUserId:true,revision:true}});
  if(!account||!domains.includes(account.email.split("@")[1])||!validHost(account.imapHost))throw forbidden();
  const password=unseal(account.credential,key,account);
  await this.attempt(userId);
  const rows=await this.mail.headers({email:account.email,imapHost:account.imapHost,password});
  // Recheck both membership and connection after remote I/O; never
  // emit results when a concurrent revoke or disconnect occurred.
  await this.requireOwner(userId,orgId);
  const current=await this.db.organizationMailAccount.findFirst({where:{...where,revision:account.revision,organization:{status:"ACTIVE",memberships:{some:{userId,status:"ACTIVE",role:"OWNER"}}}},select:{id:true}});
  if(!current)throw forbidden();
  if(!Array.isArray(rows)||rows.length>50)throw unavailable();
  return {items:rows,limit:50,mode:"READ_ONLY"};
 }
 async disconnect(userId,orgId,accountId,input){
  await this.requireOwner(userId,orgId);
  if(!safeId(accountId)||input?.confirmDisconnect!==true)throw invalid();
  return this.db.$transaction(async tx=>{
   await this.ownerLock(tx,userId,orgId);
   const where={id:accountId,...scoped(userId,orgId),state:"CONNECTED"};
   const result=await tx.organizationMailAccount.updateMany({where,data:{state:"DISCONNECTED",credential:null,revision:{increment:1}}});
   if(result.count!==1)throw forbidden();
   return {disconnected:true};
  });
 }
}
module.exports={OrganizationMailSetupService,RATE_MAX,RATE_WINDOW_MS,MAX_ACCOUNTS,accountMeta};
