"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const {credentialKey,allowedDomains,validateInput,seal,unseal,validHost,isPublicV4,resolveProvider,HomePlScopedMail}=require("../lib/companyMailSecurity");
const key=crypto.randomBytes(32);
const env={PRZEMAI_MAIL_SETUP_ENABLED:"true",PRZEMAI_MAIL_CREDENTIAL_KEY:key.toString("base64"),PRZEMAI_MAIL_DOMAINS_JSON:'{"A":["firma.example"]}'};
const input={email:"office@firma.example",imapHost:"serwer1234.home.pl",password:"TEST-NOT-A-REAL-SECRET"};
const scope={organizationId:"A",ownerUserId:"owner",revision:1,...input};
test("disabled or invalid key/domain fails before password input",()=>{
 for(const bad of [{},{...env,PRZEMAI_MAIL_SETUP_ENABLED:"false"},{...env,PRZEMAI_MAIL_CREDENTIAL_KEY:"bad"},{...env,PRZEMAI_MAIL_CREDENTIAL_KEY:Buffer.alloc(16).toString("base64")}])assert.throws(()=>credentialKey(bad),{status:503});
 assert.deepEqual(credentialKey(env),key);
 assert.deepEqual(allowedDomains(env,"A"),["firma.example"]);
 for(const org of ["B","__proto__","constructor"])assert.throws(()=>allowedDomains(env,org),{status:503});
});
test("provider address and company email domain exact, no proxy, CRLF or arbitrary destination",()=>{
 assert.deepEqual(validateInput(input,["firma.example"]),input);
 for(const host of ["evil.com","serwer123.home.pl.evil.com","localhost","127.0.0.1","https://serwer123.home.pl","serwer123.home.pl:993","serwer0.home.pl","sub.serwer123.home.pl"])assert.equal(validHost(host),false);
 for(const changed of [{...input,email:"owner@other.example"},{...input,email:"x@firma.example.evil"},{...input,password:"a\n"},{...input,password:""},{...input,imapHost:"127.0.0.1"}])assert.throws(()=>validateInput(changed,["firma.example"]),{status:400});
});
test("AES-GCM random nonce; authenticated org/owner/email/host; wrong key or tampering denied",()=>{
 const a=seal(input.password,key,scope),b=seal(input.password,key,scope);
 assert.notEqual(a,b);assert.ok(!a.includes(input.password));assert.equal(unseal(a,key,scope),input.password);
 for(const changed of [{...scope,organizationId:"B"},{...scope,ownerUserId:"other"},{...scope,email:"x@firma.example"},{...scope,imapHost:"serwer1235.home.pl"},{...scope,revision:2}])assert.throws(()=>unseal(a,key,changed),{status:503});
 assert.throws(()=>unseal(a,crypto.randomBytes(32),scope),{status:503});
 const parts=a.split(".");parts[2]=(parts[2][0]==="A"?"B":"A")+parts[2].slice(1);assert.throws(()=>unseal(parts.join("."),key,scope),{status:503});
});
test("DNS answer is pinned to a public IPv4; mixed, special and mapped addresses fail closed",async()=>{
 for(const ip of ["127.0.0.1","10.0.0.1","192.168.9.9","169.254.169.254","172.16.0.1","100.64.0.1","198.18.0.1","224.1.1.1","::ffff:127.0.0.1","192.0.2.1"])assert.equal(isPublicV4(ip),false);
 assert.equal(await resolveProvider(input.imapHost,async()=>["8.8.8.8"]),"8.8.8.8");
 await assert.rejects(resolveProvider(input.imapHost,async()=>["8.8.8.8","127.0.0.1"]),{status:502});
 await assert.rejects(resolveProvider("evil.example",async()=>{throw Error("must not resolve")}),{status:400});
});
test("test only opens INBOX read-only; fetch only 50 headers; TLS host pinned, logger off; always closes",async()=>{
 const calls=[];let config;
 class Client{
  constructor(opts){config=opts;this.mailbox={exists:100};}
  on(){}
  async connect(){calls.push("connect");}
  async getMailboxLock(path,opts){calls.push([path,opts.readOnly]);return {release(){calls.push("release");}};}
  async *fetch(range,opts){calls.push([range,opts]);for(let i=51;i<=100;i++)yield{uid:i,envelope:{subject:"hello",from:[{address:"sender@fixture.example"}]},internalDate:new Date("2026-12-30")};}
  close(){calls.push("close");}
 }
 const m=new HomePlScopedMail({Client,resolve:async()=>["8.8.8.8"]});
 assert.equal(await m.test(input),true);assert.deepEqual(calls,["connect",["INBOX",true],"release","close"]);
 assert.equal(config.host,"8.8.8.8");assert.equal(config.servername,input.imapHost);
 assert.equal(config.port,993);assert.equal(config.secure,true);assert.equal(config.tls.rejectUnauthorized,true);assert.equal(config.tls.minVersion,"TLSv1.2");assert.equal(config.logger,false);
 calls.length=0;const rows=await m.headers(input);
 assert.equal(rows.length,50);assert.equal(rows[0].uid,100);assert.equal(rows[49].uid,51);
 assert.deepEqual(calls[2],["51:100",{uid:true,envelope:true,internalDate:true}]);
 assert.ok(!JSON.stringify(rows).includes(input.password));assert.deepEqual(calls.slice(-2),["release","close"]);
});
test("provider error is sanitized, no credentials echo, client closed",async()=>{
 let closed=false;
 class Bad{constructor(){}on(){}async connect(){throw Error("leak "+input.password);}close(){closed=true;}}
 const m=new HomePlScopedMail({Client:Bad,resolve:async()=>["8.8.8.8"]});
 await assert.rejects(m.test(input),e=>e.status===502&&!e.message.includes(input.password));assert.equal(closed,true);
});
test("migration ledger gate accepts only reconciled history plus exactly the mail migration",()=>{
 const {manifest,checkLedger,MAIL_MIGRATION}=require("../scripts/guardedCompanyMailMigration.cjs");
 const files=manifest();
 const rows=[...files.entries()].map(([migration_name,bytes])=>({migration_name,checksum:crypto.createHash("sha256").update(bytes).digest("hex"),finished_at:new Date(),rolled_back_at:null}));
 assert.equal(checkLedger(rows),"ALREADY_APPLIED");
 assert.equal(checkLedger(rows.filter(r=>r.migration_name!==MAIL_MIGRATION)),"EXACTLY_ONE_ADDITIVE_MIGRATION");
 assert.throws(()=>checkLedger(rows.slice(0,-2)),/OTHER_PENDING/);
 assert.throws(()=>checkLedger([{...rows[0],finished_at:null},...rows.slice(1)]),/UNRECONCILED/);
 assert.throws(()=>checkLedger([...rows,{...rows[0]}]),/UNRECONCILED/);
 assert.throws(()=>checkLedger([{...rows[0],checksum:"0".repeat(64)},...rows.slice(1)]),/UNRECONCILED/);
 assert.throws(()=>checkLedger([...rows,{...rows[0],migration_name:"unknown"}]),/UNRECONCILED/);
});
