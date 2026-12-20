"use strict";

// Run after prisma migrate deploy + npm --prefix frontend run build.
// Requires playwright on NODE_PATH. Only writes to a throwaway loopback database.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once, EventEmitter } = require("node:events");
const path = require("node:path");
const express = require("express");
const jwt = require("jsonwebtoken");
const { chromium } = require("playwright");
const { importKsefMetadata } = require("../connectors/ksef/importKsefMetadata");

async function fixture(db) {
  const suffix = randomUUID();
  const nip = "0000000001";
  const { id: userId } = await db.user.create({
    data: { email: "room-" + suffix + "@example.test", password: "synthetic" }
  });
  const { id: organizationId } = await db.organization.create({ data: {
    name: "Dekonica", slug: "dekonica-" + suffix,
    memberships: { create: { userId, role: "OWNER" } },
    financeLink: { create: { ownerUserId: userId, nip } }
  } });
  const { id: investmentId } = await db.organizationInvestment.create({ data: { organizationId, name: "Mielno" } });
  const project = await db.project.create({ data: { name: "Mielno", company: "Dekonica", userId, aliases: [] } });
  const document = await db.organizationDocument.create({ data: {
    organizationId, investmentId, name: "Protokół.txt", contentType: "text/plain",
    content: Buffer.from("synthetic"), sha256: suffix, size: 9
  } });
  const invoice = {
    ksefNumber: "test-" + suffix, invoiceNumber: "TEST/1", issueDate: "2026-11-15",
    buyer: { identifier: { type: "Nip", value: nip } }, seller: { nip: "0000000002", name: "Test" },
    netAmount: 100, vatAmount: 23, grossAmount: 123, currency: "PLN"
  };
  const sync = () => importKsefMetadata({ prisma: db, userId, direction: "INCOMING", invoices: [invoice] });
  assert.deepEqual(await sync(), { created: 1, duplicates: 0 });
  const { id: invoiceId } = await db.financialDocument.update({
    where: { userId_source_externalId: { userId, source: "KSEF", externalId: invoice.ksefNumber } },
    data: { metadata: { analysis: { description: "Transport do Mielna" } } }
  });
  return { userId, organizationId, investmentId, project, document, sync, invoiceId };
}

function syntheticMail({ userId, organizationId }) {
  class Inbox extends EventEmitter {
    async connect() {}
    async logout() {}
    async list() { return [{ specialUse: "\\Sent", path: "Sent" }]; }
    async getMailboxLock(path, { readOnly }) {
      assert.equal(readOnly, true);
      this.mailbox = { path, readOnly, uidValidity: 1 };
      return { release() {} };
    }
    async search() { return this.mailbox.path === "INBOX" ? [1] : []; }
    async *fetch() {
      yield {
        uid: 1, flags: new Set(), internalDate: new Date("2026-12-17T15:00:00Z"),
        envelope: { subject: "Mielno — odbiór", messageId: "test@example.test" },
        source: Buffer.from("Content-Type: text/plain; charset=utf-8\r\n\r\nPotwierdzam odbiór etapu. Termin 2026-12-24.")
      };
    }
  }
  const opts = { now: new Date("2026-12-19T15:00:00Z"), Client: Inbox, env: {
    DEKONICA_PERSONAL_MAIL_ENABLED: "true", DEKONICA_PERSONAL_MAIL_IMAP_HOST: "synthetic.home.pl",
    DEKONICA_PERSONAL_MAIL_OWNER_USER_ID: userId, DEKONICA_PERSONAL_MAIL_ORGANIZATION_ID: organizationId,
    DEKONICA_PERSONAL_MAIL_PASSWORD: "synthetic"
  } };
  const mail = require("../api/services/RoomMail");
  const { readMail, approveMailTask } = mail;
  mail.readMail = ctx => readMail(ctx, opts);
  mail.approveMailTask = (ctx, input) => approveMailTask(ctx, input, opts);
}

async function checkAccess(request, db, { organizationId, investmentId, invoiceId }) {
  const { id } = await db.user.create({
    data: { email: randomUUID() + "@example.test", password: "synthetic" }
  });
  const other = await db.organization.create({ data: {
    name: "Other", slug: randomUUID(), memberships: { create: { userId: id, role: "OWNER" } }
  } });
  const member = await db.organizationMembership.create({ data: { userId: id, organizationId } });
  const headers = { Authorization: "Bearer " + jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: "5m" }) };
  const path = org => "/api/organizations/" + org + "/investments/" + investmentId + "/room";
  const room = () => request.get(path(organizationId), { headers });
  assert.equal((await request.get(path(other.id), { headers })).status(), 404);
  assert.equal((await room()).status(), 404);
  await db.organizationInvestment.update({ where: { id: investmentId }, data: { assignedUserIds: [id] } });
  const response = await room();
  assert.equal(response.status(), 200);
  assert.doesNotMatch(await response.text(), new RegExp(invoiceId + "|Potwierdzam odbiór etapu"));
  assert.deepEqual((await (await request.get(path(organizationId) + "/mail", { headers })).json()).data.items, []);
  const postAsMember = data => request.post(path(organizationId) + "/posts", { headers, data });
  const pin = { kind: "invoice", id: invoiceId };
  assert.equal((await postAsMember({ pin })).status(), 404);
  assert.equal((await postAsMember({ channel: "WHATSAPP", text: "Wiadomość zespołu" })).status(), 200);
  assert.equal((await (await room()).json()).data.posts[0].channel, "WEB");
  const permission = financeAccess => db.organizationMembership.update({ where: { id: member.id }, data: { financeAccess } });
  await permission(true);
  assert.equal((await postAsMember({ pin })).status(), 200);
  assert.equal((await (await room()).json()).data.posts[0].pin.id, invoiceId);
  await permission(false);
  assert.doesNotMatch(await (await room()).text(), new RegExp(invoiceId));
  assert.equal((await postAsMember({ pin })).status(), 404);
  await db.organizationMembership.update({ where: { id: member.id }, data: { status: "REVOKED" } });
  assert.equal((await room()).status(), 403);
  const post = await request.post(path(organizationId) + "/posts", { headers, data: { text: "Denied" } });
  assert.equal(post.status(), 403);
}

async function exercise(page, db, seed) {
  const { userId, organizationId, investmentId, project, invoiceId, sync } = seed;
  const finance = page.locator("#room-finance");
  const thread = page.locator("#rozmowa");
  await page.goto("/company/" + organizationId + "/investments/" + investmentId);
  await finance.getByText("Do przypisania (1)").click();
  assert.equal(await finance.getByLabel("Proponowany projekt").inputValue(), project.id);
  await finance.getByRole("checkbox", { name: "Zaznacz fakturę" }).check();
  await finance.getByRole("button", { name: /Zatwierdź wybrane/ }).click();
  await finance.locator("#invoice-" + invoiceId).waitFor();
  await page.reload();
  await finance.getByText("Brutto 123,00 PLN").waitFor();
  assert.deepEqual(await sync(), { created: 0, duplicates: 1 });
  await page.reload();
  await finance.getByText(/Liczba faktur 1/).waitFor();
  assert.equal(await db.financialDocument.count({ where: { userId, projectId: project.id } }), 1);

  const title = "Zatwierdzić odbiór";
  const mail = page.locator("#room-mail");
  await thread.getByRole("button", { name: "Odczytaj pocztę" }).click();
  await mail.getByRole("button", { name: "Przygotuj szkic zadania" }).click();
  await mail.getByLabel("Tytuł widoczny dla zespołu").fill(title);
  assert.equal(await db.task.count({ where: { investmentId } }), 0);
  await mail.getByRole("button", { name: "Akceptuję i zapisuję zadanie" }).click();
  await page.locator("#zadania").getByText(title, { exact: true }).waitFor();
  const task = await db.task.findFirstOrThrow({ where: { investmentId, title } });
  assert.equal(task.dueDate.toISOString().slice(0, 10), "2026-12-24");
  assert.match(task.metadata.mailHref, /^#mail-[a-f0-9]+$/);

  const answer = thread.locator("[data-answer]").last();
  await thread.getByRole("button", { name: "Podsumuj projekt" }).click();
  await answer.getByText(/123,00 PLN brutto/).first().waitFor();
  await answer.getByText(/Potwierdzam odbiór etapu/).first().waitFor();
  await answer.getByText(/Faktury źródłowe/).click();
  for (const hash of ["#invoice-" + invoiceId, "#task-" + task.id, task.metadata.mailHref]) {
    const source = answer.locator('a[href="' + hash + '"]').first();
    await source.click();
    assert.equal(new URL(page.url()).hash, hash);
    await page.locator(hash).waitFor();
  }
  const input = thread.getByLabel("Wiadomość dla zespołu");
  const pins = thread.getByLabel("Przypnij źródło");
  for (const label of ["TEST/1", title, seed.document.name]) {
    const option = pins.locator("option").filter({ hasText: label });
    await pins.selectOption(await option.getAttribute("value"));
    const text = "Sprawdź załącznik " + label;
    await input.fill(text);
    await thread.getByRole("button", { name: "Wyślij do wątku" }).click();
    await thread.locator("article").getByText(text, { exact: true }).waitFor();
  }
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.reload();
    await answer.getByText(/123,00 PLN brutto/).first().waitFor();
    assert.equal(await thread.locator("article").getByText(/^Sprawdź załącznik /).count(), 3);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      "Unexpected horizontal overflow at " + width + "px");
  }
  await checkAccess(page.request, db, seed);
  await finance.getByRole("button", { name: "Cofnij zmianę" }).click();
  await finance.getByText("Do przypisania (1)").waitFor();
  await page.reload();
  await finance.getByText(/Brak zatwierdzonych faktur/).waitFor();
  assert.equal(await db.financialDocument.count({ where: { userId, projectId: project.id } }), 0);
}

async function main() {
  const url = new URL(process.env.DATABASE_URL);
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.search, "");
  assert.match(url.pathname, /^\/przemai_p0_e2e_[a-z0-9_]+$/);
  process.env.JWT_SECRET = randomUUID();
  process.env.NEXT_TELEMETRY_DISABLED = "1";
  const db = require("../lib/prisma");
  const next = require("../frontend/node_modules/next");
  const web = next({ dev: false, dir: path.resolve(__dirname, "../frontend"), hostname: "127.0.0.1" });
  let server, browser;
  try {
    await web.prepare();
    const seed = await fixture(db);
    syntheticMail(seed);
    const app = express();
    app.use(express.json());
    app.use("/api/auth", require("../api/routes/authRoutes"));
    app.use("/api/organizations", require("../api/routes/organizationRoutes"));
    app.use("/api", (_, res) => res.sendStatus(404));
    const serve = web.getRequestHandler();
    app.use((req, res) => serve(req, res));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const baseURL = "http://127.0.0.1:" + server.address().port;
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
    const page = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true });
    const errors = [];
    page.setDefaultTimeout(10000);
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
    await page.addInitScript(token => localStorage.setItem("token", token),
      jwt.sign({ id: seed.userId }, process.env.JWT_SECRET, { expiresIn: "5m" }));
    await exercise(page, db, seed);
    assert.deepEqual(errors, []);
    console.log("Project room OK at 390 / 1440 px. Import, approval, duplicate, mail task, sources, pins, history and undo.");
  } finally {
    await browser?.close();
    server?.close();
    await web.close();
    await db.$disconnect();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
