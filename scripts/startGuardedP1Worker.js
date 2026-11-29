"use strict";

const { checkIsolation, validateEnvironment, safeError } = require("./checkP1Isolation");

async function start() {
  validateEnvironment("worker", process.env);
  const db = require("../lib/prisma");
  try {
    const result = await checkIsolation(db, "worker");
    console.log("[Worker] Preflight passed", JSON.stringify(result.queues));
  } catch (error) {
    await db.$disconnect();
    throw error;
  }
  require("../worker");
}

start().catch(error => {
  console.error("[Worker] Startup blocked", safeError(error));
  process.exitCode = 1;
});
