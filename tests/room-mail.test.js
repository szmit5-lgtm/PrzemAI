"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { readMail, approveMailTask } = require("../api/services/RoomMail");

const now = new Date("2026-12-19T13:00:00Z");
const since = new Date("2026-12-05T13:00:00Z");
function message(uid, subject, body, date = "2026-12-15T16:30:00Z", flags = []) {
  return {
    uid, internalDate: new Date(date), flags: new Set(flags),
    envelope: { subject, messageId: "<" + uid + "@test.invalid>", from: [{ address: "private@test.invalid" }] },
    source: Buffer.from("Content-Type: text/plain; charset=utf-8\r\n\r\n" + body)
  };
}

function fixture() {
  const env = {
    DEKONICA_PERSONAL_MAIL_OWNER_USER_ID: "owner",
    DEKONICA_PERSONAL_MAIL_ORGANIZATION_ID: "company",
    DEKONICA_PERSONAL_MAIL_IMAP_HOST: "synthetic.home.pl",
    DEKONICA_PERSONAL_MAIL_PASSWORD: "synthetic-secret",
    DEKONICA_PERSONAL_MAIL_ENABLED: "true"
  };
  const ctx = { userId: "owner", organizationId: "company", investmentId: "mielno" };
  const state = {
    role: "OWNER", revoked: false, tasks: new Map(), opens: [], clients: [], logout: 0,
    inbox: [
      message(1, "Mielno", "Ustaliliśmy wymianę pomp. Termin realizacji 21.12.2026."),
      message(2, "Zapytanie ofertowe w Mielnie", "Proszę o wycenę do 2026-12-24.", "2026-12-17T17:00:00Z"),
      message(3, "Zgorzelec", "Inna inwestycja."),
      message(4, "Mielno", "Ustaliliśmy montaż urządzeń.", "2026-12-16T08:13:00Z", ["\\Answered"]),
      message(5, "Mielno", "Przed początkiem okresu.", "2026-12-05T12:59:59Z"),
      message(6, "Mielno", "Po końcu okresu.", "2026-12-19T13:00:01Z"),
      message(7, "Mielno i Zgorzelec", "Ustalenie niejednoznaczne."),
      message(8, "Mielnowo", "Nazwa nie pasuje."),
      message(9, "Mielno", "Usunięty.", undefined, ["\\Deleted"])
    ],
    sent: [{ uid: 15, internalDate: now, envelope: { inReplyTo: "<1@test.invalid>" } }]
  };
  ctx.db = {
    organizationMembership: { async findFirst({ where }) {
      assert.equal(where.status, "ACTIVE");
      assert.equal(where.organization.status, "ACTIVE");
      return !state.revoked && { role: state.role, userId: where.userId, organizationId: where.organizationId };
    } },
    organizationInvestment: { async findFirst({ where }) {
      if (where.organizationId !== "company" || !["mielno", "zgorzelec"].includes(where.id)) return null;
      return { id: where.id, organizationId: "company", name: where.id === "mielno" ? "Mielno" : "Zgorzelec" };
    } },
    task: { async findMany({ where }) {
      assert.equal(where.userId, "owner");
      assert.equal(where.metadata.equals, "company");
      return [...state.tasks.values()].filter(row => row.investmentId === where.investmentId && where.id.in.includes(row.id));
    }, async upsert({ where, update, create }) {
      assert.deepEqual(update, {});
      if (!state.tasks.has(where.id)) state.tasks.set(where.id, create);
      return state.tasks.get(where.id);
    } }
  };
  class Client {
    constructor(opts) { state.clients.push(opts); }
    on() {}
    async connect() { if (state.failure) throw state.failure; }
    async list() { return state.sent && [{ path: "Wysłane", specialUse: "\\Sent" }]; }
    async getMailboxLock(path, opts) {
      state.opens.push([path, opts]);
      this.mailbox = { uidValidity: 300n, readOnly: !state.writable };
      this.rows = path === "INBOX" ? state.inbox : state.sent;
      return { release() {} };
    }
    async search(query, options) {
      assert.deepEqual(query, { since });
      assert.deepEqual(options, { uid: true });
      return this.rows.map(r => r.uid);
    }
    async *fetch(uids, query, options) {
      assert.deepEqual(options, { uid: true });
      assert.deepEqual(query.source, this.rows === state.inbox ? { start: 0, maxLength: 65536 } : undefined);
      yield* this.rows.filter(row => uids.includes(row.uid));
    }
    async logout() { state.logout++; if (state.revokeDuringRead) state.revoked = true; }
  }
  return { ctx, state, options: { Client, env, now } };
}

test("private read-only HOME.PL triage filters a rolling 14 days, uses Sent and cites the latest agreement", async () => {
  const { ctx, state, options } = fixture();
  const result = await readMail(ctx, options);
  assert.deepEqual(state.opens, [["INBOX", { readOnly: true }], ["Wysłane", { readOnly: true }]]);
  const [config] = state.clients;
  assert.equal(config.port, 993);
  assert.equal(config.secure, true);
  assert.equal(config.logger, false);
  assert.equal(config.tls.rejectUnauthorized, true);
  assert.equal(config.auth.user, "p.szmitkowski@dekonica.com");
  assert.equal(state.logout, 1);
  assert.equal(result.items.length, 3);
  assert.deepEqual(result.items[0].categories, ["Zapytanie ofertowe", "Termin", "Brak wykrytej odpowiedzi"]);
  assert.deepEqual(result.items[1].categories, ["Możliwe ustalenie"]);
  assert.deepEqual(result.items[2].categories, ["Możliwe ustalenie", "Termin"]);
  assert.equal(result.items[2].draft.dueDate, "2026-12-21");
  assert.equal(result.lastAgreement.text, "Ustaliliśmy montaż urządzeń.");
  assert.equal(result.lastAgreement.href, result.items[1].href);
  assert.equal(result.lastAgreement.date, "2026-12-16T08:13:00.000Z");
  assert.equal(state.tasks.size, 0);
});

test("approval shares reviewed title, deadline and link once, never the source body, sender or secrets", async () => {
  const { ctx, state, options } = fixture();
  const { items } = await readMail(ctx, options);
  const input = { mailId: items[0].id, title: "Wyceń materiały", dueDate: "2099-12-31", organizationId: "other" };
  const saved = await approveMailTask(ctx, input, options);
  assert.equal(saved.dueDate.toISOString(), "2026-12-24T12:00:00.000Z");
  assert.equal(saved.title, input.title);
  assert.equal(saved.source, "COMPANY");
  assert.equal(saved.investmentScoped, true);
  assert.equal(saved.investmentId, "mielno");
  assert.equal(saved.metadata.organizationId, "company");
  assert.equal(saved.metadata.mailHref, items[0].href);
  assert.equal(saved.metadata.mailDate, items[0].date);
  assert.doesNotMatch(JSON.stringify(saved), /synthetic-secret|private@test|Proszę|Zapytanie/);
  await approveMailTask(ctx, input, options);
  assert.equal(state.tasks.size, 1);
  const refreshed = await readMail(ctx, options);
  assert.equal(refreshed.items[0].taskId, saved.id);
  assert.equal(refreshed.items[1].taskId, undefined);
  const noDate = await approveMailTask(ctx, { ...input, mailId: items[1].id }, options);
  assert.equal(noDate.dueDate, null);
  await assert.rejects(approveMailTask({ ...ctx, investmentId: "zgorzelec" }, input, options), { status: 409 });
  state.inbox = [];
  await assert.rejects(approveMailTask(ctx, input, options), { status: 409 });
});

test("missing Sent does not fabricate unanswered mail, dates require an explicit unambiguous deadline", async () => {
  const { ctx, state, options } = fixture();
  state.sent = null;
  state.inbox = ["Faktura z 31.12.2026", "Termin 31.02.2026", "Termin 2027-01-01 lub 2027-01-02", "Do jutra.",
    "Nie potwierdzam.\n> Ustaliliśmy termin 24.12.2026."].map((body, i) => message(100 + i, "Mielno", body));
  const result = await readMail(ctx, options);
  assert.equal(result.items.length, 5);
  assert.match(result.status, /Nie oceniono odpowiedzi/);
  assert.equal(result.lastAgreement, null);
  for (const item of result.items) {
    assert.equal(item.draft.dueDate, null);
    assert.ok(!item.categories.includes("Brak wykrytej odpowiedzi"));
  }
});

test("owner, company, role, repeated authorization and private account binding are mandatory", async () => {
  const { ctx, state, options } = fixture();
  await assert.rejects(readMail({ ...ctx, organizationId: "other" }, options), { status: 404 });
  assert.equal((await readMail({ ...ctx, userId: "other" }, options)).items.length, 0);
  state.role = "MEMBER";
  assert.equal((await readMail(ctx, options)).items.length, 0);
  state.role = "ADMIN";
  assert.equal((await readMail(ctx, options)).items.length, 0);
  state.role = "OWNER";
  options.env.DEKONICA_PERSONAL_MAIL_ORGANIZATION_ID = "other";
  assert.match((await readMail(ctx, options)).status, /identyfikatorem tej spółki/);
  options.env.DEKONICA_PERSONAL_MAIL_ORGANIZATION_ID = "company";
  assert.equal(state.clients.length, 0);
  const { items } = await readMail(ctx, options);
  state.revokeDuringRead = true;
  await assert.rejects(approveMailTask(ctx, { title: "Test", mailId: items[0].id }, options), { status: 403 });
  assert.equal(state.tasks.size, 0);
  await assert.rejects(readMail(ctx, options), { status: 403 });
  assert.equal(state.clients.length, 2);
});

test("missing configuration, invalid server and IMAP errors stay private and fail closed", async () => {
  const { ctx, state, options } = fixture();
  const broken = { ...options, env: { ...options.env, DEKONICA_PERSONAL_MAIL_PASSWORD: "",
    DEKONICA_PERSONAL_MAIL_IMAP_HOST: "home.pl.attacker.invalid", DEKONICA_PERSONAL_MAIL_ENABLED: "false" } };
  const result = await readMail(ctx, broken);
  assert.match(result.status, /serwera IMAP.*poświadczenia.*włączenia/);
  assert.equal(state.clients.length, 0);
  state.failure = { authenticationFailed: true, message: "synthetic-secret" };
  const failed = await readMail(ctx, options);
  assert.match(failed.status, /uwierzytelnienie/);
  assert.doesNotMatch(JSON.stringify(failed), /synthetic-secret/);
  state.failure = null;
  state.writable = true;
  assert.equal((await readMail(ctx, options)).items.length, 0);
  assert.equal(state.logout, 2);
});

test("Deherus uses distinct opt-in credentials and verifies connection without fetching messages", async () => {
  const { ctx, state, options } = fixture();
  options.env = Object.fromEntries(Object.entries(options.env).map(([k, v]) => [k.replace("DEKONICA", "DEHERUS"), v]));
  const result = await readMail(ctx, options);
  assert.match(result.status, /Deherus potwierdzony/);
  assert.equal(state.clients[0].auth.user, "p.szmitkowski@deherus.com");
  assert.equal(state.opens.length, 0);
});
