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

test("a multi-agent plan keeps authorized results, hides revoked sources, and explains budget refusal", async () => {
  const task = (agentKey, status, extra) => ({ status, metadata: { agentKey, ...extra } });
  const rows = [
    task("financial", "DONE", { result: "Dostępny bilans", financialSources: { invoices: true, bank: false } }),
    task("investment", "DONE", { result: "Ukryta inwestycja", investmentIds: ["revoked"] }),
    task("document", "ERROR", { failureCode: "AI_MONTHLY_BUDGET_LIMIT" })
  ];
  const agent = new GeneralAgentService({
    db: { task: { findMany: async ({ where }) => {
      assert.equal(where.userId, "u");
      assert.deepEqual(where.AND.map(entry => entry.metadata.equals), ["thread", "company", "plan"]);
      return rows;
    } } },
    ai: { ask: () => assert.fail("Reading a plan must not invoke AI") }
  });
  agent.sources = { authorize: async ({ investmentIds }) => !investmentIds?.includes("revoked") };
  const report = await agent.readPlan({ userId: "u", conversationId: "thread", organizationId: "company" }, "plan");
  assert.match(report.answer, /Dostępny bilans/);
  assert.match(report.answer, /brak dostępu/);
  assert.match(report.answer, /Miesięczny budżet AI/);
  assert.doesNotMatch(report.answer, /Ukryta inwestycja/);
  assert.equal(report.pending, false);
});

test("legacy reports require full finance access and never expose unscoped investments", async () => {
  const rows = [
    { status: "DONE", metadata: { agentKey: "financial", result: "Legacy balance" } },
    { status: "DONE", metadata: { agentKey: "investment", result: "Legacy investment" } }
  ];
  const agent = new GeneralAgentService({
    db: { task: { findMany: async () => rows } },
    ai: { ask: () => assert.fail("Reading a report must not invoke AI") }
  });
  let bankAccess = false;
  agent.sources = { authorize: async ({ agentKey, financialSources }) => {
    assert.equal(agentKey, "financial");
    assert.deepEqual(financialSources, { invoices: true, bank: true });
    return bankAccess;
  } };
  const scope = { userId: "u", conversationId: "thread", organizationId: "company" };
  const denied = await agent.readPlan(scope, "plan");
  assert.doesNotMatch(denied.answer, /Legacy/);
  bankAccess = true;
  const allowed = await agent.readPlan(scope, "plan");
  assert.match(allowed.answer, /Legacy balance/);
  assert.doesNotMatch(allowed.answer, /Legacy investment/);
});
