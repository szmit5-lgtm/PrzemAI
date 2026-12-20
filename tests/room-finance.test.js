"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { roomFinance, assignRoomInvoices } = require("../api/services/RoomFinance");
const { importKsefMetadata } = require("../connectors/ksef/importKsefMetadata");

const nip = "1111111111";
const company = "Dekonica";
const member = { id: "membership", userId: "owner", organizationId: "org", role: "OWNER" };
const invoice = (id, description, fields = {}) => ({
  id, invoiceNumber: id, projectId: null, ksefNumber: "K-" + id, externalId: "K-" + id, currency: "PLN",
  buyerNip: nip, userId: "owner", source: "KSEF", direction: "INCOMING",
  netAmount: "10.10", vatAmount: "2.32", grossAmount: "12.42",
  updatedAt: new Date("2026-02-01"), issueDate: new Date("2026-01-30"),
  metadata: { analysis: { description }, private: "never return" }, ...fields
});
const change = (row, projectId) => ({ id: row.id, updatedAt: row.updatedAt, projectId });

function fixture(rows) {
  const state = {
    membership: { ...member },
    investments: [{ id: "m", name: "Mielno" }, { id: "z", name: "Zgorzelec" }],
    projects: [{ id: "p1", name: "Mielno" }, { id: "p2", name: "Zgorzelec" }],
    rows, financeAccess: false, assigned: false
  };
  const db = {
    organizationMembership: {
      findFirst({ where }) {
        assert.equal(where.status, "ACTIVE");
        assert.equal(where.organization.status, "ACTIVE");
        if (where.financeAccess && !state.financeAccess) return null;
        return state.membership;
      }
    },
    organizationFinanceLink: { findUnique: () => ({ organizationId: "org", ownerUserId: "owner", nip }) },
    organization: { findUnique: () => ({ name: company }) },
    organizationInvestment: {
      findFirst({ where }) {
        if (where.assignedUserIds && !state.assigned) return null;
        return state.investments.find(row => row.id === where.id);
      },
      findMany: () => state.investments
    },
    project: {
      findMany({ where }) {
        assert.equal(where.userId, "owner");
        assert.equal(where.status, "ACTIVE");
        assert.equal(where.company.contains, company);
        return state.projects;
      }
    },
    financialDocument: {
      findMany({ where, select }) {
        const [owner, purchase, visible] = where.AND;
        assert.equal(owner.source, "KSEF");
        assert.equal(owner.userId, "owner");
        assert.equal(purchase.direction, "INCOMING");
        assert.equal(purchase.buyerNip, nip);
        assert.equal(purchase.OR[1].sellerNip.not, nip);
        assert.ok(!select.rawData);
        if (where.id?.notIn) {
          assert.deepEqual(select, { ksefNumber: true, externalId: true });
          return state.rows.filter(row => !where.id.notIn.includes(row.id) &&
            where.OR[0].ksefNumber.in.includes(row.ksefNumber || row.externalId));
        }
        return state.rows.filter(row => (visible.OR || [visible]).some(cond => row.projectId === cond.projectId) &&
          (!where.id || where.id.in.includes(row.id)));
      },
      create() { throw Object.assign(new Error("duplicate"), { code: "P2002" }); },
      updateMany({ where, data }) {
        const row = state.rows.find(item => where.externalId ? item.externalId === where.externalId :
          item.id === where.id && item.projectId === where.projectId && +item.updatedAt === +where.updatedAt);
        if (!row) return { count: 0 };
        Object.assign(row, data, { updatedAt: new Date(+row.updatedAt + 1) });
        return { count: 1 };
      }
    },
    async $transaction(run) {
      const before = structuredClone(state.rows);
      try { return await run(db); }
      catch (error) { state.rows = before; throw error; }
    }
  };
  const access = { db, userId: "owner", organizationId: "org", investmentId: "m" };
  const read = overrides => roomFinance({ ...access, ...overrides });
  const update = (items, overrides) => assignRoomInvoices({ ...access, ...overrides, items });
  return { db, read, update, state };
}

test("company review, evidence, approval, re-import, correction and undo", async () => {
  const { db, read, update, state } = fixture([invoice("a", "Ogrzewanie w Mielnie"), invoice("b", "Etap Zgorzelca")]);
  const { queue, totals } = await read();
  assert.deepEqual(totals, []);
  assert.deepEqual(queue.map(row => row.suggestedProjectId), ["p1", "p2"]);
  assert.match(queue[0].evidence, /Ogrzewanie w Mielnie/);
  assert.doesNotMatch(JSON.stringify(queue), /never return/);
  await update(queue.map(row => change(row, row.suggestedProjectId)));
  assert.equal((await read()).totals[0].gross, "12.42");
  const imported = await importKsefMetadata({ prisma: db, userId: "owner", direction: "INCOMING",
    invoices: [{ ksefNumber: "K-a", netAmount: 10.1, vatAmount: 2.32, grossAmount: 12.42 }] });
  assert.equal(imported.duplicates, 1);
  const after = await read();
  assert.deepEqual(after.totals, [{ currency: "PLN", count: 1, net: "10.10", vat: "2.32", gross: "12.42" }]);
  assert.equal(state.rows[0].metadata.private, "never return");
  await update([change(after.invoices[0], "p2")]);
  assert.deepEqual((await read()).totals, []);
  const destination = { investmentId: "z" };
  const moved = await read(destination);
  assert.equal(moved.totals[0].net, "20.20");
  await update([{ ...change(moved.invoices[0]), undo: true }], destination);
  const restored = await read();
  assert.equal(restored.totals[0].net, "10.10");
  await update([change(restored.invoices[0], null)]);
  assert.deepEqual((await read()).totals, []);
  assert.equal(state.rows[0].metadata.analysis.projectDecision, "MANUAL");
});

test("automatic XML classifications require owner confirmation and undo restores the proposal", async () => {
  const { read, update } = fixture([
    invoice("a", "", { projectId: "p1", metadata: { analysis: {
      projectDecision: "AUTO_ASSIGNED", projectHint: "Mielno", projectEvidence: "FOOTER"
    } } }),
    invoice("b", "Zgorzelec i Mielno"), invoice("c", "Materiały")
  ]);
  const before = await read();
  assert.deepEqual(before.queue.map(row => row.suggestedProjectId), ["p1", null, null]);
  assert.match(before.queue[0].evidence, /Stopka XML/);
  await update([change(before.queue[0], "p1")]);
  const after = await read();
  assert.equal(after.invoices.length, 1);
  await update([{ ...change(after.invoices[0]), undo: true }]);
  assert.deepEqual(await read().then(result => result.totals), []);
});

test("wrong company, removed membership, project unassignment or finance revocation denies access", async () => {
  const { read, update, state } = fixture([invoice("a", "Mielno"), invoice("b", "", { projectId: "p1" })]);
  const item = change((await read()).queue[0], "p1");
  await assert.rejects(read({ organizationId: "other" }), { status: 403 });
  await assert.rejects(update([item], { organizationId: "other" }), { status: 403 });
  state.membership = { ...member, userId: "employee", role: "MEMBER" };
  state.assigned = state.financeAccess = true;
  const employee = { userId: "employee" };
  const limited = await read(employee);
  assert.equal(limited.invoices.length, 1);
  assert.deepEqual(limited.queue, []);
  assert.deepEqual(limited.projects, []);
  assert.equal(limited.invoices[0].evidence, undefined);
  await assert.rejects(update([item], employee), { status: 403 });
  state.assigned = false;
  await assert.rejects(read(employee), { status: 404 });
  state.assigned = true;
  state.financeAccess = false;
  await assert.rejects(read(employee), { status: 403 });
  state.membership = null;
  await assert.rejects(update([item]), { status: 403 });
  await assert.rejects(read(), { status: 403 });
});

test("invalid or stale batches roll back and ambiguous project mappings fail closed", async () => {
  const { read, update, state } = fixture([invoice("a", "Mielno"), invoice("b", "Mielno")]);
  const [a, b] = (await read()).queue.map(row => change(row, "p1"));
  await assert.rejects(update([a, a]), { status: 400 });
  await assert.rejects(update([a, { ...b, projectId: "foreign" }]), { status: 404 });
  await assert.rejects(update([a, { ...b, updatedAt: "stale" }]), { status: 409 });
  assert.deepEqual((await read()).totals, []);
  state.investments.push({ id: "other", name: " MIELNO " });
  await assert.rejects(read(), { status: 409 });
  await assert.rejects(update([a]), { status: 409 });
});

test("conflicting KSeF references are excluded, currencies split and unknown totals stay unknown", async () => {
  const purchase = (id, fields) => invoice(id, "", { projectId: "p1", ...fields });
  const { read } = fixture([purchase("a"), purchase("b", { ksefNumber: "K-a" }),
    purchase("c", { vatAmount: null, issueDate: null }), purchase("d", { currency: "EUR", grossAmount: "-2.70" })]);
  const { totals, missing } = await read();
  assert.equal(totals.length, 2);
  assert.equal(totals[0].count, 1);
  assert.equal(totals[0].vat, null);
  assert.equal(totals[1].gross, "-2.70");
  assert.match(missing.join(" "), /KSeF.*daty.*VAT/);
});

test("a conflicting legacy reference in a different project cannot be charged twice", async () => {
  const { read, update, state } = fixture([invoice("a", "Ogrzewanie w Mielnie")]);
  const item = change((await read()).queue[0], "p1");
  state.rows.push(invoice("b", "", { projectId: "p2", ksefNumber: "K-a" }));
  await assert.rejects(update([item]), { status: 409 });
  assert.deepEqual((await read()).queue, []);
  assert.deepEqual((await read({ investmentId: "z" })).totals, []);
});
