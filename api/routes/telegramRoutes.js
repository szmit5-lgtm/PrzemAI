"use strict";
const express = require("express");
const verifyToken = require("../middleware/verifyToken");
const {createLink,handleCommand,sendTelegramMessage,validWebhookSecret} =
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
router.post("/link-code",verifyToken,async(req,res)=>{
  try {
    const data=await createLink({userId:req.user?.id});
    return res.status(201).json({success:true,data});
  } catch(error) {
    console.error("[TelegramBridge] Pairing failed",error?.name||"Error");
    return res.status(503).json({success:false,error:"Nie mozna utworzyc kodu."});
  }
});
router.post("/room-link-code", verifyToken, async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  if (typeof process.env.TELEGRAM_WEBHOOK_SECRET !== "string" || process.env.TELEGRAM_WEBHOOK_SECRET.length < 16)
    return res.status(503).json({ success: false, error: "Brak skonfigurowanego webhooka Telegram." });
  try {
    const data = await require("../services/RoomBridge").createRoomLink({
      db: require("../../lib/prisma"), userId: req.user.id,
      organizationId: req.body?.organizationId, investmentId: req.body?.investmentId
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    if ([400, 403, 404].includes(error.status)) return res.sendStatus(error.status);
    return res.sendStatus(503);
  }
});
router.post("/revoke-room-links", verifyToken, async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  try {
    await require("../services/RoomBridge").revokeRoomLinks({
      db: require("../../lib/prisma"), userId: req.user.id,
      organizationId: req.body?.organizationId, investmentId: req.body?.investmentId
    });
    return res.json({ success: true });
  } catch (error) {
    if ([400, 403, 404].includes(error.status)) return res.sendStatus(error.status);
    return res.sendStatus(503);
  }
});
module.exports=router;
