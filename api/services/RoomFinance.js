"use strict";

const prisma = require("../../lib/prisma");
const { OrganizationError, OrganizationService } = require("./OrganizationService");
const { OrganizationFinanceService, ksefDocPredicate } = require("./OrganizationFinanceService");
const { OrganizationInvestmentService } = require("./OrganizationInvestmentService");
const {
  OrganizationInvestmentFinanceService, reportForProjects, amountToCents, toMoney, normalizeProjectName
} = require("./OrganizationInvestmentFinanceService");

const MAX_INVOICES = 10000;
const MAX_BATCH = 50;
const moneyFields = ["net", "vat", "gross"];
const auto = row => row.metadata?.analysis?.projectDecision === "AUTO_ASSIGNED";
const invalid = () => new OrganizationError("Nieprawidłowa lista przypisań faktur.", 400);

async function scope(db, userId, organizationId, investmentId, write = false) {
  if (typeof investmentId !== "string" || !investmentId) throw invalid();
  const { investment } = await new OrganizationInvestmentService({ db })
    .requireInvestment(userId, organizationId, investmentId);
  const finance = new OrganizationFinanceService({ db });
  const link = await finance.accessible(userId, organizationId);
  const member = await new OrganizationService({ db }).membership(userId, organizationId);
  const canManage = member.role === "OWNER" && userId === link.ownerUserId;
  if (write && !canManage) throw new OrganizationError("Wymagany właściciel integracji KSeF.", 403);
  const catalog = await new OrganizationInvestmentFinanceService({ db, finance }).catalog(userId, organizationId);
  const mapped = reportForProjects({ ...catalog, documents: [] }).investments;
  const projects = mapped.filter(item => item.legacyProjectId)
    .map(item => ({ id: item.legacyProjectId, name: item.name, investmentId: item.id }));
  const current = projects.find(item => item.investmentId === investment.id);
  if (!current) throw new OrganizationError("Brak jednoznacznego powiązania inwestycji z aktywnym projektem KSeF. Sprawdź zgodność nazw.", 409);

  // Only the integration owner sees the company's unassigned purchases.
  const company = [
    ksefDocPredicate(link.ownerUserId, link.nip),
    { direction: "INCOMING", buyerNip: link.nip, OR: [{ sellerNip: null }, { sellerNip: { not: link.nip } }] }
  ];
  const visible = canManage ? { OR: [{ projectId: current.id }, { projectId: null }] } : { projectId: current.id };
  return { where: { AND: [...company, visible] }, company, canManage, current, projects };
}

const identity = row => (row.ksefNumber || row.externalId || "").trim();

// Import enforces unique (owner, source, externalId). Quarantine legacy
// collisions even across projects. Compare only references known in this room.
async function conflictsFor(db, company, rows) {
  const seen = new Set(), conflicts = new Set();
  for (const row of rows) {
    const id = identity(row);
    if (seen.has(id)) conflicts.add(id);
    seen.add(id);
  }
  if (!seen.size) return conflicts;
  const numbers = [...seen];
  const others = await db.financialDocument.findMany({
    where: {
      AND: company, id: { notIn: rows.map(row => row.id) },
      OR: [{ ksefNumber: { in: numbers } }, { ksefNumber: null, externalId: { in: numbers } }]
    },
    select: { ksefNumber: true, externalId: true }
  });
  for (const row of others) conflicts.add(identity(row));
  return conflicts;
}

function excludedRow(row, conflicts) {
  return !identity(row) || conflicts.has(identity(row)) || !/^[A-Z]{3}$/.test(row.currency);
}

// Read the importer's existing bounded analysis. Do not fetch XML or look for
// a worksite in contact details, addresses or the seller's name.
function evidence(row, projects, current) {
  const analysis = row.metadata?.analysis || {};
  const description = String(analysis.description || analysis.title || "").slice(0, 320);
  const words = normalizeProjectName(description).split(" ");
  const places = [];
  if (words.some(word => ["mielno", "mielnie", "mielna"].includes(word))) places.push("mielno");
  if (words.some(word => ["zgorzelec", "zgorzelcu", "zgorzelca"].includes(word))) places.push("zgorzelec");
  const name = normalizeProjectName(current.name);
  const hint = normalizeProjectName(analysis.projectHint);
  const ambiguous = analysis.projectDecision === "AMBIGUOUS" || places.length > 1 ||
    (auto(row) && ((hint && hint !== name) || places.some(place => place !== name)));
  const suggested = ambiguous ? null : auto(row) && row.projectId === current.id && hint === name
    ? current : projects.find(project => normalizeProjectName(project.name) === places[0]);
  const reason = ambiguous ? "Niejednoznaczna lokalizacja" :
    suggested ? (analysis.projectEvidence === "FOOTER" ? "Stopka XML" : "Treść XML") + " • " + suggested.name :
      "Brak jednoznacznej lokalizacji w opisie";
  return { evidence: description ? reason + " — " + description : reason, suggestedProjectId: suggested?.id || null };
}

function totalsByCurrency(invoices) {
  const buckets = new Map();
  for (const invoice of invoices) {
    const { currency } = invoice;
    const total = buckets.get(currency) || { currency, count: 0, net: 0n, vat: 0n, gross: 0n };
    total.count++;
    for (const field of moneyFields) {
      const amount = amountToCents(invoice[field]);
      total[field] = amount == null || total[field] == null ? null : total[field] + amount;
    }
    buckets.set(currency, total);
  }
  return [...buckets.values()].map(total => {
    for (const field of moneyFields) if (total[field] != null) total[field] = toMoney(total[field]);
    return total;
  });
}

function undoRecord(row, organizationId, projects) {
  const prior = row.metadata?.roomAssignment;
  return prior && prior.organizationId === organizationId && prior.projectId === row.projectId &&
    row.metadata.analysis?.projectDecision === "MANUAL" &&
    (prior.previousProjectId === null || projects.some(project => project.id === prior.previousProjectId))
    ? prior : null;
}

async function roomFinance({ db = prisma, userId, organizationId, investmentId }) {
  const { where, company, canManage, current, projects } = await scope(db, userId, organizationId, investmentId);
  const rows = await db.financialDocument.findMany({
    where,
    select: {
      id: true, invoiceNumber: true, ksefNumber: true, externalId: true, issueDate: true, sellerName: true,
      projectId: true, updatedAt: true, metadata: true, currency: true, netAmount: true, vatAmount: true, grossAmount: true
    },
    orderBy: [{ issueDate: "desc" }, { id: "desc" }], take: MAX_INVOICES + 1
  });
  if (rows.length > MAX_INVOICES) throw new OrganizationError("Ponad 10 000 faktur w zakresie. Nie obliczono częściowej sumy.", 413);

  const conflicts = await conflictsFor(db, company, rows);
  const invoices = [], queue = [], missing = [];
  let excluded = 0;
  for (const row of rows) {
    const pending = !row.projectId || auto(row) || ["AMBIGUOUS", "REVIEW_REQUIRED"].includes(row.metadata?.analysis?.projectDecision);
    if (pending && !canManage) continue;
    if (excludedRow(row, conflicts)) {
      excluded++;
      continue;
    }
    const invoice = {
      id: row.id, invoiceNumber: row.invoiceNumber || row.ksefNumber, issueDate: row.issueDate,
      currency: row.currency, net: row.netAmount?.toString() ?? null, vat: row.vatAmount?.toString() ?? null,
      gross: row.grossAmount?.toString() ?? null
    };
    if (canManage) Object.assign(invoice, {
      projectId: row.projectId, sellerName: row.sellerName, ksefNumber: row.ksefNumber,
      updatedAt: row.updatedAt.toISOString(), canUndo: Boolean(undoRecord(row, organizationId, projects)),
      ...evidence(row, projects, current)
    });
    (pending ? queue : invoices).push(invoice);
  }
  if (excluded) missing.push("Pominięte faktury z nieprawidłową walutą, brakiem lub konfliktem numeru KSeF: " + excluded + ".");
  if (!invoices.length) missing.push("Brak zatwierdzonych faktur kosztowych dla inwestycji.");
  if (invoices.some(row => !row.issueDate)) missing.push("Część faktur nie ma daty wystawienia.");
  const proposed = queue.filter(row => row.suggestedProjectId === current.id).length;
  if (proposed) missing.push("Propozycje dla tej inwestycji oczekujące na zatwierdzenie: " + proposed + ".");
  const priority = row => row.suggestedProjectId === current.id ? 0 : row.suggestedProjectId ? 1 : 2;
  queue.sort((a, b) => priority(a) - priority(b));
  const totals = totalsByCurrency(invoices);
  for (const field of moneyFields) {
    if (totals.some(row => row[field] == null)) missing.push("Brakuje danych " + ({net:"netto",vat:"VAT",gross:"brutto"})[field] + ".");
  }
  return { invoices, queue, totals, canManage, missing, projectId: current.id, projects: canManage ? projects : [] };
}

async function assignRoomInvoices({ db = prisma, userId, organizationId, investmentId, items }) {
  if (!Array.isArray(items) || !items.length || items.length > MAX_BATCH || items.some(item =>
    typeof item?.id !== "string" || !item.id || item.id.length > 128 ||
    typeof item.updatedAt !== "string" || (item.undo !== true && item.projectId !== null && typeof item.projectId !== "string")
  ) || new Set(items.map(item => item.id)).size !== items.length) throw invalid();

  return db.$transaction(async tx => {
    const { where, company, projects } = await scope(tx, userId, organizationId, investmentId, true);
    const rows = await tx.financialDocument.findMany({
      where: { ...where, id: { in: items.map(item => item.id) } },
      select: { id: true, updatedAt: true, projectId: true, metadata: true, currency: true, ksefNumber: true, externalId: true }
    });
    if (rows.length !== items.length) throw new OrganizationError("Nie znaleziono faktury w tym zakresie.", 404);
    const stale = () => new OrganizationError("Przypisanie zmieniło się. Odśwież faktury i ponów próbę.", 409);
    const conflicts = await conflictsFor(tx, company, rows);
    for (const row of rows) {
      const item = items.find(candidate => candidate.id === row.id);
      if (row.updatedAt.toISOString() !== item.updatedAt || excludedRow(row, conflicts)) throw stale();
      const prior = item.undo === true ? undoRecord(row, organizationId, projects) : null;
      if (item.undo === true && !prior) throw stale();
      const projectId = prior ? prior.previousProjectId : item.projectId;
      const project = projects.find(candidate => candidate.id === projectId);
      if (projectId !== null && !project) throw new OrganizationError("Projekt niedostępny w tej spółce.", 404);
      const metadata = row.metadata || {};
      const analysis = metadata.analysis || {};
      // Preserve prior automatic decisions as unconfirmed on undo. Explicitly
      // unassigned rows stay manual so the worker won't auto-assign them again.
      const projectDecision = prior?.previousProjectId ? prior.previousDecision : "MANUAL";
      const projectHint = prior ? prior.previousHint : project?.name || null;
      const roomAssignment = prior ? null : {
        organizationId, projectId, previousProjectId: row.projectId,
        previousDecision: analysis.projectDecision || "MANUAL", previousHint: analysis.projectHint || null
      };
      const result = await tx.financialDocument.updateMany({
        where: { ...where, id: row.id, updatedAt: row.updatedAt, projectId: row.projectId },
        data: { projectId, metadata: { ...metadata, roomAssignment,
          analysis: { ...analysis, projectDecision, projectHint } } }
      });
      if (result.count !== 1) throw stale();
    }
    return { updated: rows.length };
  });
}

module.exports = { roomFinance, assignRoomInvoices };
