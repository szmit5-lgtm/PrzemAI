"use strict";

const { OrganizationService } = require("./OrganizationService");
const { OrganizationFinanceService } = require("./OrganizationFinanceService");
const { OrganizationInvestmentService, visibleInvestmentWhere } = require("./OrganizationInvestmentService");
const { normalize } = require("./InvestmentContextService");
const { extractAttachment, MAX_FILE } = require("./ChatAttachmentService");
const { redactText, documentReport } = require("../../lib/aiContext");

const { OrganizationBankMonthlyService } = require("./OrganizationBankMonthlyService");
const { OrganizationBankAccessService } = require("./OrganizationBankAccessService");

const DOCUMENT_ROLES = ["OWNER", "ADMIN"];

function rankDocuments(rows, instruction, name) {
  const query = " " + normalize(instruction) + " ";
  const score = row => normalize(row[name]).split(" ")
    .filter(word => word.length >= 4 && query.includes(" " + word + " ")).length;
  return rows.sort((a, b) => score(b) - score(a)).slice(0, 4);
}

class GeneralAgentSources {
  constructor(db) {
    this.db = db;
    this.organizations = new OrganizationService({ db });
    this.investments = new OrganizationInvestmentService({ db, orgService: this.organizations });
    this.finance = new OrganizationFinanceService({ db, orgService: this.organizations });
    this.bankAccess = new OrganizationBankAccessService({ db, organizationService: this.organizations });
    this.bank = new OrganizationBankMonthlyService({ db, access: this.bankAccess });
  }

  async financeAccess(userId, organizationId) {
    async function permitted(check) {
      try { await check(); return true; }
      catch (error) {
        if ([403, 404].includes(error.status)) return false;
        throw error;
      }
    }
    const [invoices, bank] = await Promise.all([
      permitted(() => this.finance.accessible(userId, organizationId)),
      permitted(() => this.bankAccess.authorize(userId, organizationId))
    ]);
    return { invoices, bank };
  }

  async authorize({ userId, organizationId, agentKey, investmentIds, financialSources }) {
    if (!organizationId) return agentKey === "document";
    try {
      if (agentKey === "financial") {
        const access = await this.financeAccess(userId, organizationId);
        if (!financialSources) return access.invoices || access.bank;
        return (access.invoices || access.bank) &&
          (!financialSources.invoices || access.invoices) && (!financialSources.bank || access.bank);
      } else {
        const member = await this.organizations.membership(userId, organizationId,
          agentKey === "document" ? DOCUMENT_ROLES : undefined);
        if (agentKey === "investment" && investmentIds?.length) {
          const visible = await this.db.organizationInvestment.count({
            where: { ...visibleInvestmentWhere(member, userId, organizationId), id: { in: investmentIds } }
          });
          return visible === investmentIds.length;
        }
      }
      return true;
    } catch (error) {
      if ([403, 404].includes(error.status)) return false;
      throw error;
    }
  }

  // Narrow, read-only path for the finance skill. Do not fetch raw invoices,
  // bank transactions/counterparties, investment documents or AI context.
  async loadFinanceSummary(scope, year) {
    const { userId, organizationId, agentKey } = scope;
    if (!organizationId || agentKey !== "financial" || !Number.isInteger(year) || year < 2020 || year > 2100)
      return null;
    const access = await this.financeAccess(userId, organizationId);
    if (!access.invoices && !access.bank) return null;
    const [invoice, bank] = await Promise.all([
      access.invoices ? this.finance.agentTotalsWithLink(userId, organizationId, year) : null,
      access.bank ? this.bankAccess.summary(userId, organizationId) : null
    ]);
    return {
      financialSources: { invoices: access.invoices, bank: access.bank },
      invoiceTotals: invoice?.totals || [],
      // Internal proof of the exact source selected, never returned as DTO.
      invoiceLink: invoice?.link || null,
      bankBalances: (bank?.accounts || []).map(({currency,balance,balanceDate}) => ({currency,balance,balanceDate}))
    };
  }

  async authorizeFinanceSummary(scope, loaded) {
    const required = loaded?.financialSources;
    if (!required || typeof required.invoices !== "boolean" || typeof required.bank !== "boolean" ||
        !required.invoices && !required.bank || scope.agentKey !== "financial" ||
        !await this.authorize({ ...scope, financialSources: required })) return false;
    if (!required.invoices) return true;
    const prior = loaded.invoiceLink;
    if (!prior || !prior.id || prior.organizationId !== scope.organizationId ||
        !prior.ownerUserId || !/^\d{10}$/.test(prior.nip)) return false;
    try {
      const current = await this.finance.accessible(scope.userId, scope.organizationId);
      return ["id","organizationId","ownerUserId","nip"].every(field => current[field] === prior[field]);
    } catch (error) {
      if ([403,404].includes(error.status)) return false;
      throw error;
    }
  }

  async load(scope, instruction) {
    const { userId, organizationId, agentKey } = scope;
    if (agentKey === "financial") {
      if (!organizationId) return null;
      const access = await this.financeAccess(userId, organizationId);
      if (!access.invoices && !access.bank) return null;
      const text = String(instruction);
      const reference = text.match(/(?:^|\s)([a-z0-9]+(?:[/-][a-z0-9]+)+)(?=$|[\s,.?!])/i)?.[1];
      const periodText = reference ? text.replace(reference, "") : text;
      const years = [...new Set(periodText.match(/\b(?:20[2-9][0-9]|2100)\b/g) || [])].map(Number);
      const year = years.length === 1 ? years[0] : undefined;
      const [invoiceTotals, page, dashboard] = access.invoices ? await Promise.all([
        this.finance.agentTotals(userId, organizationId, year),
        this.finance.documents(userId, organizationId, { limit: 25, year, reference }),
        !year && !reference ? this.finance.summary(userId, organizationId) : null
      ]) : [[], { items: [], hasMore: false }, null];
      const bankBalances = access.bank ? (await this.bankAccess.summary(userId, organizationId)).accounts
        .map(({ label, currency, balance, balanceDate }) => ({ account: redactText(label, 120), currency, balance, balanceDate })) : [];
      const bankPeriods = [];
      if (access.bank) try {
        for (const bankYear of years.length ? years.slice(0, 5) : [new Date().getUTCFullYear()]) {
          const report = await this.bank.report(userId, organizationId, bankYear);
          if (!report.accounts.length) continue;
          bankPeriods.push({
            year: bankYear,
            months: report.months.map(({month, currencies}) => ({month, currencies})),
            quarters: report.quarters.map(({quarter, currencies}) => ({quarter, currencies}))
          });
        }
      } catch (error) {
        if (![403, 404, 413].includes(error.status)) throw error;
      }
      return {
        financialSources: { invoices: access.invoices, bank: bankBalances.length > 0 || bankPeriods.length > 0 },
        coverage: "Sumy obejmują wszystkie zapisane faktury KSeF w podanym zakresie, według daty wystawienia. " +
          "Kwoty zawierają korekty ze znakiem z KSeF. Pola missing wskazują kwoty nieznane. " +
          "Szczegóły faktur to maksymalnie 25 pozycji. Raport bankowy obejmuje wyłącznie zaimportowane operacje i potwierdzone salda. " +
          "Dane bankowe dotyczą lat jawnie wskazanych w pytaniu (maksymalnie pięciu) lub bieżącego roku. Brak okresu bankowego oznacza brak danych w kontekście. " +
          (access.invoices ? "" : "Faktury KSeF są poza dostępnym zakresem."),
        invoiceTotals,
        ...(dashboard && { dashboardTotals: dashboard.amounts, invoiceCount: dashboard.count, ksefLastRunAt: dashboard.sync.lastRunAt }),
        bankBalances,
        sources: [
          ...(access.invoices ? ["KSeF spółki — faktury według dat wystawienia"] : []),
          ...(access.bank ? ["Bank spółki — saldo z ostatniego zapisanego wyciągu"] : [])
        ],
        bankPeriods,
        hasMore: page.hasMore,
        invoices: page.items.map(row => ({
          invoice: redactText(row.invoiceNumber, 100),
          issued: row.issueDate, due: row.dueDate, direction: redactText(row.direction, 24),
          currency: redactText(row.currency, 8), gross: row.grossAmount,
          net: row.netAmount, vat: row.vatAmount
        }))
      };
    }
    if (!await this.authorize(scope)) return null;
    if (agentKey === "investment") {
      const { items } = await this.investments.list(userId, organizationId);
      const terms = normalize(instruction).split(" ");
      const matches = items.filter(row => normalize(row.name).split(" ")
        .some(word => word.length >= 5 && terms.some(term => term.startsWith(word.slice(0, Math.max(5, word.length - 2))))));
      const investments = (matches.length ? matches : items).slice(0, 30);
      const investmentIds = investments.map(row => row.id);
      const tasks = await this.db.task.findMany({
        where: { source: "COMPANY", metadata: { path: ["organizationId"], equals: organizationId },
          OR: [{ investmentId: null, investmentScoped: false }, { investmentId: { in: investmentIds } }] },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: 30,
        select: { title: true, status: true, investmentId: true, dueDate: true, updatedAt: true, completedAt: true, metadata: true }
      });
      return { investmentIds, sources: ["Rejestr inwestycji i zadania spółki"],
        investments: investments.map(row => ({
          name: redactText(row.name, 160), status: redactText(row.status, 40), progress: row.progress,
          description: redactText(row.description, 800), updatedAt: row.updatedAt
        })),
        tasks: tasks.map(row => ({
          title: redactText(row.title, 160), status: row.status, dueDate: row.dueDate,
          updatedAt: row.updatedAt, completedAt: row.completedAt,
          investment: investments.find(item => item.id === row.investmentId)?.name,
          ...(row.status === "DONE" && typeof row.metadata?.result === "string" &&
            { result: redactText(row.metadata.result, 1000) })
        }))
      };
    }
    if (!organizationId) {
      const rows = await this.db.history.findMany({
        where: { userId, type: "document" }, take: 30,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { title: true, report: true }
      });
      return { documents: rankDocuments(rows, instruction, "title").map(row => ({
        title: redactText(row.title, 200), analysis: documentReport(row.report)
      })) };
    }
    const rows = await this.db.organizationDocument.findMany({
      where: { organizationId }, take: 60, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, name: true, contentType: true, size: true, createdAt: true }
    });
    const selected = rankDocuments(rows, instruction, "name");
    const documents = await Promise.all(selected.map(async row => {
      const title = redactText(row.name, 200);
      if (row.size > MAX_FILE) return { title, createdAt: row.createdAt, availableText: false };
      const file = await this.db.organizationDocument.findFirst({
        where: { id: row.id, organizationId }, select: { content: true }
      });
      if (!file) return { title, createdAt: row.createdAt, availableText: false };
      const bytes = Buffer.from(file.content);
      try {
        let text = "";
        if (row.contentType === "text/plain") text = bytes.toString("utf8");
        else if (["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"]
          .includes(row.contentType)) {
          const originalname = row.contentType === "application/pdf" ? "source.pdf" : "source.docx";
          text = (await extractAttachment({ originalname, buffer: bytes })).text;
        }
        return { title, createdAt: row.createdAt, text: redactText(text, 3000), availableText: Boolean(text.trim()) };
      } catch {
        return { title, createdAt: row.createdAt, availableText: false };
      }
    }));
    return { documents, sources: ["Dokumenty spółki — data zapisu"] };
  }
}

module.exports = GeneralAgentSources;
