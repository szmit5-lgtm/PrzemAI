"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { handleCommand } = require("../api/services/TelegramBridgeService");
const { createRoomLink, revokeRoomLinks, receiveWhatsApp } = require("../api/services/RoomBridge");
const { createLink, redeemLink } = require("../api/services/WhatsAppChatService");

const scope = { userId: "owner", organizationId: "dekonica", investmentId: "m1" };
const now = new Date("2026-12-01T10:00:00Z");
const linkedAt = now.toISOString();
const messageTime = now.getTime() / 1000 + 1;

function fixture() {
  const links = new Map(), receipts = new Set(), posts = [];
  const member = { userId: scope.userId, organizationId: scope.organizationId, role: "MEMBER", status: "ACTIVE" };
  const project = { id: scope.investmentId, organizationId: scope.organizationId, assignedUserIds: [scope.userId], name: "Mielno" };
  const db = {
    $transaction: fn => fn(db),
    history: {
      findFirst: async ({ where }) => links.get(where.report.equals),
      findUnique: async ({ where }) => links.get(where.id),
      create: async ({ data }) => links.set(data.id, data),
      updateMany: async ({ where, data }) => {
        const updated = [...links.values()].filter(item =>
          (!where.id || item.id === where.id) && (!where.type || item.type === where.type) &&
          (!where.userId || item.userId === where.userId) &&
          (where.AND || [where]).every(({ report }) => item.report[report.path[0]] === report.equals));
        for (const item of updated) Object.assign(item, data);
        return { count: updated.length };
      },
      createMany: async ({ data, skipDuplicates }) => {
        assert.equal(skipDuplicates, true);
        if (!links.has(data.id)) links.set(data.id, data);
      }
    },
    telegramChatReceipt: { createMany: async ({ data, skipDuplicates }) => {
      assert.equal(skipDuplicates, true);
      const key = [data.telegramUserId, data.messageId].join(":");
      if (receipts.has(key)) return { count: 0 };
      receipts.add(key);
      return { count: 1 };
    } },
    organizationMembership: { findFirst: async ({ where }) =>
      member.status === where.status && member.organizationId === where.organizationId &&
      member.userId === where.userId && where.role.in.includes(member.role) ? member : null },
    organizationInvestment: { findFirst: async ({ where }) =>
      project.id === where.id && (!where.organizationId || project.organizationId === where.organizationId) &&
      (!where.assignedUserIds || project.assignedUserIds.includes(where.assignedUserIds.has)) ? project : null },
    organizationFinanceLink: { findUnique: async () => null },
    task: { findMany: async () => [{ id: "task-1", title: "Decyzja", status: "TODO" }] },
    organizationDocument: { findMany: async () => [] },
    roomPost: { findMany: async () => posts, create: async ({ data }) => {
      posts.push(data);
      return { ...data, id: "p" + posts.length };
    } }
  };
  async function send(text, message_id, extra = {}, date = now) {
    const message = {
      text, message_id, date: messageTime, from: { id: 7 }, chat: { id: 7, type: "private" }, ...extra
    };
    const result = await handleCommand({
      db, update: { update_id: message_id, message }, now: date,
      chat: () => assert.fail("no general agent for project commands")
    });
    assert.equal(result, null, "project commands never trigger automatic replies");
  }
  return { db, links, member, project, posts, send };
}

test("single-use Telegram code is private, scoped to one project and does not enable the bot", async () => {
  const { db, links, send, member, project, posts } = fixture();
  const link = await createRoomLink({ db, ...scope, now });
  assert.equal(link.expiresAt, "2026-12-01T10:10:00.000Z");
  const other = { from: { id: 8 }, chat: { id: 8, type: "private" } };
  await send("/projekt m1 Before", 1);
  await send(link.text, 2);
  await send(link.text, 3, other);
  assert.deepEqual([...links.values()].map(item => item.type), ["ROOM_TELEGRAM_CODE", "ROOM_TELEGRAM_LINK"]);
  await send("/projekt m1 Stolen", 4, other);
  await send("/projekt m1 Forward", 5, { forward_origin: { type: "user" } });
  await send("/projekt m1 Group", 6, { chat: { id: 7, type: "group" } });
  await send("/projekt m1 Old", 7, { date: messageTime - 2 });
  await send("/projekt m2 Other", 8);
  assert.equal(posts.length, 0);
  await send("/projekt m1 Czekamy na ofertę", 9);
  await send("/projekt m1 Czekamy na ofertę", 9);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].channel, "TELEGRAM");
  assert.equal(posts[0].text, "Czekamy na ofertę");
  assert.match(posts[0].externalId, /^[0-9a-f]{64}$/);
  project.assignedUserIds = [];
  await send("/projekt m1 Unassigned", 10);
  project.assignedUserIds = [scope.userId];
  member.status = "REVOKED";
  await send("/projekt m1 Revoked", 11);
  assert.equal(posts.length, 1);
});

test("expired one-time code is refused, paired Telegram still requires current access", async () => {
  const { db, links, send, posts } = fixture();
  const link = await createRoomLink({ db, ...scope, now });
  await send(link.text, 1, {}, new Date(link.expiresAt));
  await send("/projekt m1 No", 2);
  assert.equal(posts.length, 0);
  links.set("7", { userId: scope.userId, report: { status: "LINKED", linkedAt } });
  await send("/projekt m1 ?Co wymaga decyzji?", 3);
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].answer.taskIds, ["task-1"]);
  assert.equal(posts[0].answer.financeVersion, null);
  links.get("7").report.status = "REVOKED";
  await send("/projekt m1 No", 4);
  assert.equal(posts.length, 1);
});

test("WhatsApp requires the bound tenant, phone and contact, plus active project access", async () => {
  const { db, member, posts } = fixture();
  const wa = { organizationId: scope.organizationId, contactWaId: "48123456780", phoneNumberId: "123", externalMessageId: "wamid.1" };
  const link = await createLink(db, scope.userId, wa.organizationId, wa.phoneNumberId);
  await redeemLink(db, wa, link.text.split(" ").at(-1));
  const stamp = Math.floor(Date.now() / 1000) + 1;
  const send = (changes = {}, date = stamp) => receiveWhatsApp(db, { ...wa, ...changes }, "/projekt m1 Kontakt", date);
  await send({ contactWaId: "48123456781" });
  await send({ phoneNumberId: "321" });
  await send({ organizationId: "other" });
  await send({}, stamp - 100);
  assert.equal(posts.length, 0);
  await send();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].channel, "WHATSAPP");
  assert.equal(posts[0].text, "Kontakt");
  assert.match(posts[0].externalId, /^[0-9a-f]{64}$/);
  member.status = "REVOKED";
  await send({ externalMessageId: "wamid.2" });
  assert.equal(posts.length, 1);
});

test("project-only Telegram revocation cancels pending codes and allows explicit re-pairing", async () => {
  const { db, send, posts, links } = fixture();
  const link = await createRoomLink({ db, ...scope, now });
  await send(link.text, 1);
  const pending = await createRoomLink({ db, ...scope, now });
  await revokeRoomLinks({ db, ...scope });
  assert.equal([...links.values()].filter(row => row.report.status === "REVOKED").length, 2);
  await send(pending.text, 2);
  await send("/projekt m1 No", 3);
  assert.equal(posts.length, 0);
  const newLink = await createRoomLink({ db, ...scope, now });
  await send(newLink.text, 4);
  await send("/projekt m1 Tak", 5);
  assert.equal(posts.length, 1);
});
