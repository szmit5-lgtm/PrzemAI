"use strict";
const crypto=require("node:crypto");
const net=require("node:net");
const tls=require("node:tls");
const dns=require("node:dns/promises");
const {ImapFlow}=require("imapflow");
class MailSetupError extends Error{
 constructor(status,message){super(message);this.status=status;}
}
const invalid=()=>new MailSetupError(400,"Sprawdź adres skrzynki, hasło i adres serwera IMAP z panelu poczty.");
const notReady=()=>new MailSetupError(503,"Konfigurator nie jest jeszcze aktywny. Nie wpisuj hasła.");
const forbidden=()=>new MailSetupError(403,"Nie masz uprawnień do tej skrzynki.");
const unavailable=()=>new MailSetupError(502,"Nie udało się potwierdzić połączenia z pocztą. Sprawdź dane i serwer w panelu HOME.PL.");
const validKey=value=>typeof value==="string"&&/^[A-Za-z0-9+/]{43}=$/.test(value)&&Buffer.from(value,"base64").length===32&&Buffer.from(value,"base64").toString("base64")===value;
function credentialKey(env){
 if(env.PRZEMAI_MAIL_SETUP_ENABLED!=="true"||!validKey(env.PRZEMAI_MAIL_CREDENTIAL_KEY))throw notReady();
 return Buffer.from(env.PRZEMAI_MAIL_CREDENTIAL_KEY,"base64");
}
const domainPattern=/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
function allowedDomains(env,organizationId){
 let map;
 try{map=JSON.parse(env.PRZEMAI_MAIL_DOMAINS_JSON||"{}");}catch{throw notReady();}
 if(!map||typeof map!=="object"||Array.isArray(map))throw notReady();
 const values=Object.prototype.hasOwnProperty.call(map,organizationId)?map[organizationId]:null;
 if(!Array.isArray(values)||values.length===0||values.length>20||
  values.some(v=>typeof v!=="string"||v.length>253||!domainPattern.test(v)))throw notReady();
 return [...new Set(values)];
}
const validHost=host=>typeof host==="string"&&/^serwer[1-9][0-9]{0,11}\.home\.pl$/.test(host);
function validateInput(input,domains){
 if(!input||typeof input!=="object"||Array.isArray(input))throw invalid();
 const email=typeof input.email==="string"?input.email.trim().toLowerCase():"";
 const host=typeof input.imapHost==="string"?input.imapHost.trim().toLowerCase():"";
 const password=input.password;
 if(email.length>254||!/^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[a-z0-9.-]+$/.test(email)||
  !domains.includes(email.split("@")[1])||!validHost(host)||
  typeof password!=="string"||password.length<1||password.length>1024||/[\x00\r\n]/.test(password))throw invalid();
 return {email,imapHost:host,password};
}
const aad=(scope)=>Buffer.from(JSON.stringify(["company-mail-v1",scope.organizationId,scope.ownerUserId,scope.email,scope.imapHost,scope.revision]),"utf8");
function seal(password,key,scope){
 const iv=crypto.randomBytes(12);
 const cipher=crypto.createCipheriv("aes-256-gcm",key,iv);
 cipher.setAAD(aad(scope));
 const bytes=Buffer.concat([cipher.update(password,"utf8"),cipher.final()]);
 return ["v1",iv.toString("base64url"),cipher.getAuthTag().toString("base64url"),bytes.toString("base64url")].join(".");
}
function unseal(value,key,scope){
 try{
  if(typeof value!=="string"||value.length>6000)throw Error();
  const [v,rawIv,rawTag,rawBody,...rest]=value.split(".");
  if(v!=="v1"||rest.length||![rawIv,rawTag,rawBody].every(x=>typeof x==="string"&&/^[A-Za-z0-9_-]+$/.test(x)))throw Error();
  const iv=Buffer.from(rawIv,"base64url"),tag=Buffer.from(rawTag,"base64url"),body=Buffer.from(rawBody,"base64url");
  if(iv.length!==12||tag.length!==16||!body.length)throw Error();
  const decipher=crypto.createDecipheriv("aes-256-gcm",key,iv);
  decipher.setAAD(aad(scope));decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body),decipher.final()]).toString("utf8");
 }catch{throw new MailSetupError(503,"Nie można odblokować poświadczeń skrzynki. Skontaktuj się z administratorem.");}
}
function isPublicV4(ip){
 if(net.isIP(ip)!==4)return false;
 const [a,b,c]=ip.split(".").map(Number);
 return !(
  a===0||a===10||a===127||a>=224||a===169&&b===254||
  a===100&&b>=64&&b<=127||a===172&&b>=16&&b<=31||
  a===192&&(b===168||b===0||b===2||b===88&&c===99)||
  a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113
 );
}
async function resolveProvider(host,resolve=dns.resolve4){
 if(!validHost(host))throw invalid();
 let rows;
 try{rows=await resolve(host);}catch{throw unavailable();}
 if(!Array.isArray(rows)||!rows.length||rows.length>32||rows.some(ip=>!isPublicV4(ip)))throw unavailable();
 return rows[0]; // pin validated address; no second DNS resolution
}
class HomePlScopedMail{
 constructor({resolve=dns.resolve4,Client=ImapFlow}={}){this.resolve=resolve;this.Client=Client;}
 async run(config,action){
  let client,lock,timer;
  try{
   const host=await withTimeout(resolveProvider(config.imapHost,this.resolve),6000);
   client=new this.Client({host,servername:config.imapHost,port:993,secure:true,
    auth:{user:config.email,pass:config.password},
    tls:{servername:config.imapHost,rejectUnauthorized:true,minVersion:"TLSv1.2",
      checkServerIdentity:(_host,cert)=>tls.checkServerIdentity(config.imapHost,cert)},
    logger:false,logRaw:false,emitLogs:false,disableAutoIdle:true,disableCompression:true,
    connectionTimeout:10000,greetingTimeout:8000,socketTimeout:15000});
   // Event emitter errors must not leak provider response/credentials.
   client.on?.("error",()=>{});
   const operation=async()=>{
    await client.connect();
    lock=await client.getMailboxLock("INBOX",{readOnly:true,acquireTimeout:5000});
    return await action(client);
   };
   return await Promise.race([operation(),new Promise((_,reject)=>{timer=setTimeout(()=>{try{client.close();}catch{}reject(unavailable());},25000);})]);
  }catch{throw unavailable();}
  finally{
   clearTimeout(timer);
   try{lock?.release();}catch{}
   // Close without LOGOUT network wait; no STORE, MOVE, DELETE or SMTP.
   try{client?.close();}catch{}
  }
 }
 async test(config){await this.run(config,async()=>true);return true;}
 async headers(config){
  return this.run(config,async client=>{
   const total=client.mailbox?.exists;
   if(!Number.isSafeInteger(total)||total<0)throw unavailable();
   if(total===0)return [];
   const start=Math.max(1,total-49),rows=[];
   const trim=(v,max)=>typeof v==="string"?v.replace(/[\x00-\x1f\x7f]/g," ").slice(0,max):"";
   for await(const row of client.fetch(`${start}:${total}`,{uid:true,envelope:true,internalDate:true})){
    if(rows.length>=50||!Number.isSafeInteger(row?.uid)||row.uid<1)throw unavailable();
    const date=row.internalDate instanceof Date&&Number.isFinite(row.internalDate.getTime())?row.internalDate.toISOString():null;
    const from=row.envelope?.from?.[0];
    rows.push({uid:row.uid,subject:trim(row.envelope?.subject,300),from:trim(from?.address||from?.name,254),receivedAt:date});
   }
   if(new Set(rows.map(r=>r.uid)).size!==rows.length)throw unavailable();
   return rows.reverse();
  });
 }
}
function withTimeout(promise,ms){
 let timer;
 return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(unavailable()),ms)})]).finally(()=>clearTimeout(timer));
}
module.exports={MailSetupError,invalid,notReady,forbidden,unavailable,credentialKey,allowedDomains,validateInput,validHost,seal,unseal,isPublicV4,resolveProvider,HomePlScopedMail};
