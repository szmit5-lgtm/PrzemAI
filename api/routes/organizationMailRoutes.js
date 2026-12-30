"use strict";
const express=require("express");
const {OrganizationMailSetupService}=require("../services/OrganizationMailSetupService");
const {MailSetupError}=require("../../lib/companyMailSecurity");
function createOrganizationMailRouter(service=new OrganizationMailSetupService()){
 const router=express.Router({mergeParams:true});
 router.use((_req,res,next)=>{res.set("Cache-Control","private, no-store");next();});
 const handler=fn=>async(req,res)=>{
  try{
   const data=await fn(req);
   return res.json({success:true,data});
  }catch(e){
   // Never pass provider errors, credential values, request bodies or raw
   // DB errors into API responses/logs.
   const status=e instanceof MailSetupError?e.status:e?.code==="P2002"?409:503;
   const error=e instanceof MailSetupError?e.message:status===409?"Ta skrzynka jest już podłączona.":"Konfigurator nie jest dostępny. Spróbuj później.";
   return res.status(status).json({success:false,error});
  }
 };
 router.get("/setup",handler(req=>service.setup(req.user?.id,req.params.id)));
 router.post("/test",handler(req=>service.test(req.user?.id,req.params.id,req.body)));
 router.post("/connect",handler(req=>service.connect(req.user?.id,req.params.id,req.body)));
 router.get("/:accountId/inbox",handler(req=>service.inbox(req.user?.id,req.params.id,req.params.accountId)));
 router.patch("/:accountId/disconnect",handler(req=>service.disconnect(req.user?.id,req.params.id,req.params.accountId,req.body)));
 return router;
}
module.exports={createOrganizationMailRouter};
