"use strict";

const express = require("express");
const db = require("../../lib/prisma");
const { OrganizationError } = require("../services/OrganizationService");
const { readRoom, postMessage } = require("../services/ProjectRoom");
const { assignRoomInvoices } = require("../services/RoomFinance");
const { readMail, approveMailTask } = require("../services/RoomMail");

const router = express.Router({ mergeParams: true });
const handle = fn => async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const ctx = { db, userId: req.user.id, organizationId: req.params.id, investmentId: req.params.investmentId };
  try {
    const data = await fn(ctx, req);
    res.json({ success: true, data });
  } catch (error) {
    const known = error instanceof OrganizationError;
    res.status(known ? error.status : 500).json({ success: false,
      error: known ? error.message : "Nie udało się wykonać operacji w rozmowie projektu." });
  }
};
router.get("/", handle((ctx, req) => readRoom(ctx, req.query.before)));
router.post("/posts", handle((ctx, req) => db.$transaction(tx =>
  postMessage({ ...ctx, db: tx }, { text: req.body?.text, ask: req.body?.ask, pin: req.body?.pin }))));
router.post("/invoices", handle((ctx, req) => assignRoomInvoices({ ...ctx, items: req.body?.items })));
router.get("/mail", handle(ctx => readMail(ctx)));
router.post("/mail/tasks", handle((ctx, req) => approveMailTask(ctx, req.body)));
module.exports = router;
