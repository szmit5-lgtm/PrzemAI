/* Operator-only, additive migration: checks target and reconciled ledger first. */
"use strict";
const path=require("node:path");
const fs=require("node:fs");
const {spawnSync}=require("node:child_process");
const {PrismaClient}=require("@prisma/client");
const {matchingBytes}=require("./p1MigrationChecksum");
const MAIL_MIGRATION="20261230113500_company_mail_setup";
const root=path.join(__dirname,"..");
const MIGRATION_DIR=path.join(root,"prisma","migrations");
function manifest(dir=MIGRATION_DIR){
 const names=fs.readdirSync(dir).filter(name=>/^\d{14}_[a-zA-Z0-9_]{1,100}$/.test(name)).sort();
 if(names.at(-1)!==MAIL_MIGRATION)throw Error("MAIL_MIGRATION_ORDER_UNEXPECTED");
 return new Map(names.map(name=>[name,fs.readFileSync(path.join(dir,name,"migration.sql"))]));
}
function checkLedger(rows,files=manifest()){
 if(!Array.isArray(rows)||rows.length>1000)throw Error("MAIL_LEDGER_INVALID");
 const finished=new Set();
 for(const row of rows){
  if(!files.has(row.migration_name)||!row.finished_at||row.rolled_back_at||finished.has(row.migration_name)||
   !matchingBytes(files.get(row.migration_name),row.checksum))throw Error("MAIL_LEDGER_UNRECONCILED");
  finished.add(row.migration_name);
 }
 const pending=[...files.keys()].filter(name=>!finished.has(name));
 if(pending.length===0)return "ALREADY_APPLIED";
 if(pending.length!==1||pending[0]!==MAIL_MIGRATION)throw Error("MAIL_LEDGER_OTHER_PENDING");
 return "EXACTLY_ONE_ADDITIVE_MIGRATION";
}
function fixtureTarget(){
 const u=new URL(process.env.DATABASE_URL||"");
 return process.env.PRZEMAI_MAIL_INTEGRATION_FIXTURE==="true"&&u.protocol==="postgresql:"&&u.hostname==="127.0.0.1"&&u.pathname==="/przem_mail_fixture";
}
async function run(){
 const fixture=process.argv.includes("--fixture");
 if(fixture){if(!fixtureTarget())throw Error("MAIL_FIXTURE_TARGET_REQUIRED");}
 else{
  // IDs passed by the operator to this one API service's pre-deploy
  // command. An independently verified database cluster ID is required.
  const [project,environment,service]=process.argv.slice(2);
  if(!project||!environment||!service||project!==process.env.RAILWAY_PROJECT_ID||
   environment!==process.env.RAILWAY_ENVIRONMENT_ID||service!==process.env.RAILWAY_SERVICE_ID||
   !/^\d{15,25}$/.test(process.env.PRZEMAI_MAIL_MIGRATION_EXPECTED_DB_ID||""))
    throw Error("MAIL_PRODUCTION_TARGET_UNATTESTED");
 }
 const db=new PrismaClient();
 try{
  if(!fixture){
   const identity=await db.$queryRaw`SELECT system_identifier::text AS system_id FROM pg_control_system()`;
   if(identity?.length!==1||identity[0].system_id!==process.env.PRZEMAI_MAIL_MIGRATION_EXPECTED_DB_ID)
    throw Error("MAIL_PRODUCTION_DB_ID_MISMATCH");
  }
  const ledger=()=>db.$queryRaw`SELECT migration_name,checksum,finished_at,rolled_back_at FROM "_prisma_migrations"`;
  const state=checkLedger(await ledger());
  if(state==="ALREADY_APPLIED"){console.log("MAIL_MIGRATION_ALREADY_APPLIED");return;}
  // Existing migrations must all be completed and checksums match.
  // Never run db push/reset or retry a partially failed migration.
  const r=spawnSync(process.execPath,[require.resolve("prisma/build/index.js"),"migrate","deploy"],{cwd:root,env:process.env,stdio:["ignore","pipe","pipe"],timeout:120000});
  if(r.status!==0)throw Error("MAIL_MIGRATION_FAILED_REQUIRES_OPERATOR");
  if(checkLedger(await ledger())!=="ALREADY_APPLIED")throw Error("MAIL_MIGRATION_UNVERIFIED");
  console.log("MAIL_MIGRATION_ONE_ADDITIVE_STEP_VERIFIED");
 }finally{await db.$disconnect();}
}
if(require.main===module)run().catch(e=>{console.error(/^MAIL_[A-Z_]+$/.test(e?.message||"")?e.message:"MAIL_MIGRATION_PREFLIGHT_FAILED");process.exitCode=1;});
module.exports={manifest,checkLedger,MAIL_MIGRATION};
