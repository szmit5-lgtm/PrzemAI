"use strict";

function dueAgents(db, ownerId, now = new Date()) {
  return db.agent.findMany({
    where: {
      enabled: true,
      ...(ownerId ? { userId: ownerId } : {}),
      OR: [{ nextRunAt: null }, { nextRunAt: { lte: now } }],
      NOT: { status: "RUNNING" }
    },
    orderBy: { nextRunAt: "asc" },
    take: 50
  });
}

module.exports = { dueAgents };
