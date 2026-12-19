"use strict";

const { createHash } = require("node:crypto");
const { OrganizationError } = require("./OrganizationService");
const { OrganizationInvestmentService } = require("./OrganizationInvestmentService");
const { roomFinance } = require("./RoomFinance");

const historyOrder = [{ createdAt: "desc" }, { id: "desc" }];
const pageSize = 25;
const hash = data => createHash("sha256").update(JSON.stringify(data)).digest("hex");

async function access({ db, userId, organizationId, investmentId }) {
  if (typeof investmentId !== "string" || !investmentId) throw new OrganizationError("Wybierz projekt.");
  return new OrganizationInvestmentService({ db }).requireInvestment(userId, organizationId, investmentId);
}

async function sources(ctx) {
  const { db, investmentId, organizationId } = ctx;
  const [tasks, documents, finance] = await Promise.all([
    db.task.findMany({
      where: { investmentId, source: "COMPANY", metadata: { path: ["organizationId"], equals: organizationId } },
      select: { id: true, title: true, status: true, dueDate: true, createdAt: true },
      orderBy: [{ dueDate: "asc" }, ...historyOrder]
    }),
    db.organizationDocument.findMany({
      where: { organizationId, investmentId },
      select: { id: true, name: true, createdAt: true }
    }),
    roomFinance(ctx).catch(error => {
      if (!(error instanceof OrganizationError)) throw error;
      return { missing: [error.message] };
    })
  ]);
  const pins = new Map();
  function add(kind, id, label, date) {
    pins.set(kind + ":" + id, { kind, id, label, date });
  }
  for (const t of tasks) add("task", t.id, t.title, t.createdAt);
  for (const d of documents) add("document", d.id, d.name, d.createdAt);
  for (const i of finance.invoices || []) add("invoice", i.id, i.invoiceNumber || "Bez numeru", i.issueDate);
  // A change in the underlying records invalidates a previous total. Never
  // persist invoice details or private mail in the shared history.
  const version = finance.invoices && hash(finance.invoices.map(i =>
    [i.id, i.issueDate, i.currency, i.net, i.vat, i.gross]));
  return { tasks, pins, finance, version };
}

async function snapshot(ctx, data) {
  const recent = await ctx.db.roomPost.findMany({
    where: { investmentId: ctx.investmentId }, orderBy: historyOrder, take: 50,
    select: { id: true, text: true, answer: true }
  });
  const agreement = recent.find(post => !post.answer &&
    /^(ustalono|uzgodniono|ustaliliśmy|potwierdzam|decyzja)(\s|:)/iu.test(post.text) && !post.text.includes("?"));
  return {
    financeVersion: data.version || null,
    taskIds: data.tasks.filter(t => ["TODO", "IN_PROGRESS"].includes(t.status)).map(t => t.id),
    agreementId: agreement?.id || null
  };
}

async function postMessage(ctx, input) {
  await access(ctx);
  const { db, userId, investmentId } = ctx;
  const text = typeof input.text === "string" ? input.text.trim() : "";
  const channel = input.channel || "WEB";
  const pin = input.pin;
  if ((!text && !pin) || text.length > 4000 || text.includes("\0") ||
      !["WEB", "WHATSAPP", "TELEGRAM"].includes(channel)) {
    throw new OrganizationError("Wpisz wiadomość do 4000 znaków lub przypnij źródło.");
  }
  const ask = input.ask === true || (channel !== "WEB" && text.startsWith("?"));
  const data = (pin || ask) && await sources(ctx);
  if (pin && (typeof pin.kind !== "string" || typeof pin.id !== "string" ||
      !data.pins.has(pin.kind + ":" + pin.id))) {
    throw new OrganizationError("Nie znaleziono źródła w tym projekcie.", 404);
  }
  const answer = ask ? await snapshot(ctx, data) : undefined;
  if (data) await access(ctx);
  return db.roomPost.create({
    data: { investmentId, authorId: userId, channel, text, externalId: input.externalId,
      pinKind: pin?.kind, pinId: pin?.id, answer },
    select: { id: true }
  });
}

async function readRoom(ctx, before) {
  await access(ctx);
  const { db, investmentId, userId } = ctx;
  let older = {};
  if (before !== undefined) {
    if (typeof before !== "string" || !before || before.length > 128) throw new OrganizationError("Niepoprawna strona rozmowy.");
    const cursor = await db.roomPost.findFirst({ where: { investmentId, id: before }, select: { createdAt: true } });
    if (!cursor) throw new OrganizationError("Nie znaleziono wpisu.", 404);
    older = { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: before } }] };
  }
  const [data, rows] = await Promise.all([sources(ctx), db.roomPost.findMany({
    where: { investmentId, ...older }, orderBy: historyOrder, take: pageSize + 1
  })]);
  const ids = [...new Set(rows.map(r => r.answer?.agreementId).filter(Boolean))];
  const references = ids.length ? await db.roomPost.findMany({
    where: { investmentId, id: { in: ids } },
    select: { id: true, text: true, createdAt: true, channel: true }
  }) : [];
  const taskIds = new Set(data.tasks.map(t => t.id));
  const posts = rows.slice(0, pageSize).map(row => {
    const { id, channel, text, createdAt, answer } = row;
    const pin = data.pins.get(row.pinKind + ":" + row.pinId);
    return {
      id, channel, text, createdAt, pin,
      author: userId === row.authorId ? "Ty" : "Zespół · " + hash([investmentId, row.authorId]).slice(0, 6),
      answer: answer && {
        costsCurrent: Boolean(data.version && answer.financeVersion === data.version),
        taskIds: answer.taskIds.filter(id => taskIds.has(id)),
        agreement: references.find(r => r.id === answer.agreementId)
      }
    };
  });
  await access(ctx);
  return { posts, next: rows.length > pageSize ? posts.at(-1).id : null,
    finance: data.finance, tasks: data.tasks, pins: [...data.pins.values()] };
}

module.exports = { readRoom, postMessage };
