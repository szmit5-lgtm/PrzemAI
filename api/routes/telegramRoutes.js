"use strict";
const express = require("express");
const verifyToken = require("../middleware/verifyToken");
const {accountStatus,selectWebThread,createLink,handleCommand,sendTelegramMessage,validWebhookSecret} =
  require("../services/TelegramBridgeService");
const router=express.Router();

// Deliberately not active until TELEGRAM_WEBHOOK_SECRET is configured
// and the same secret is registered with Telegram setWebhook.
router.post("/webhook",async(req,res)=>{
  if(!validWebhookSecret(req.get("X-Telegram-Bot-Api-Secret-Token")))
    return res.status(403).json({success:false});
  try {
    const answer=await handleCommand({update:req.body});
    if(answer) await sendTelegramMessage(answer);
    return res.sendStatus(200);
  } catch(error) {
    console.error("[TelegramBridge] Incoming update failed",error?.name||"Error");
    return res.sendStatus(503);
  }
});
router.get("/status", verifyToken, async (req, res) => {
  if (typeof req.user?.id !== "string" || !req.user.id.trim()) return res.sendStatus(401);
  res.set("Cache-Control", "private, no-store");
  try {
    const data = await accountStatus({ userId: req.user.id });
    return res.json({ success: true, data });
  } catch {
    return res.status(503).json({ success: false, error: "Diagnostyka Telegrama jest chwilowo niedostępna." });
  }
});
router.post("/thread", verifyToken, async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  try {
    const allowed = await selectWebThread({ userId: req.user.id, conversationId: req.body?.conversationId,
      organizationId: req.body?.organizationId ?? null });
    return allowed ? res.json({ success: true }) : res.sendStatus(403);
  } catch {
    return res.sendStatus(503);
  }
});
router.post("/link-code",verifyToken,async(req,res)=>{
  try {
    const data=await createLink({userId:req.user?.id});
    return res.status(201).json({success:true,data});
  } catch(error) {
    console.error("[TelegramBridge] Pairing failed",error?.name||"Error");
    return res.status(503).json({success:false,error:"Nie mozna utworzyc kodu."});
  }
});
module.exports=router;
