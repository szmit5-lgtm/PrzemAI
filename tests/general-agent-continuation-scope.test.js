"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
global.prisma = {};
const GeneralAgentService = require("../api/services/GeneralAgentService");

test("an investment continuation does not reuse old instructions or results after access revocation", async () => {
  const prior = {
    status: "DONE", description: "Restricted attachment from revoked investment",
    metadata: { agentKey: "investment", investmentIds: ["revoked"], result: "Restricted result" }
  };
  const writes = [];
  const db = {
    $transaction: operation => operation({
      $queryRaw: async () => [], $executeRaw: async () => 1,
      task: { count: async () => 0, updateMany: async () => ({ count: 1 }) }
    }),
    agent: { findFirst: async () => ({ enabled: true }) },
    task: { findMany: async () => [prior], updateMany: async entry => writes.push(entry) }
  };
  const agent = new GeneralAgentService({ db, ai: { ask: async ({ user }) => {
    assert.doesNotMatch(user, /Restricted/);
    return "Authorized new result";
  } } });
  agent.sources = {
    authorize: async ({ investmentIds }) => !investmentIds?.includes("revoked"),
    load: async (_scope, instruction) => {
      assert.doesNotMatch(instruction, /Restricted/);
      return { investmentIds: ["allowed"], investments: [{ id: "allowed" }] };
    }
  };
  await agent.execute({ id: "task", status: "TODO", description: "Kontynuuj",
    metadata: { agentKey: "investment", parentPlanId: "prior" } },
  { userId: "u", conversationId: "c", organizationId: "company" }, true);
  assert.equal(writes[0].data.status, "DONE");
  assert.deepEqual(writes[0].data.metadata.investmentIds, ["allowed"]);
});
