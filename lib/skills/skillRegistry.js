"use strict";

// POC: static allowlist. No discovery, network, model, tools or writes.
const catalog = Object.freeze([Object.freeze({
  key: "finance-summary",
  version: 1,
  mode: "read-only",
  context: "organization",
  title: "Raport finansowy spółki",
  sourceAgent: "financial"
})]);

class SkillError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const forbidden = () => new SkillError(403, "Raport niedostępny w tym zakresie.");
const validId = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const money = v => typeof v === "string" && /^-?\d+(?:\.\d{1,2})?$/.test(v) ? v : null;
const currency = v => typeof v === "string" && /^[A-Z]{3}$/.test(v) ? v : null;
const count = v => Number.isSafeInteger(v) && v >= 0 ? v : null;
const subtotal = (value, missing, total) => count(total) !== null && count(missing) !== null && missing < total ? money(value) : null;
function day(value) {
  if (!(typeof value === "string" || value instanceof Date)) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
}
function report(scope, data, year) {
  const hasInvoices = data.financialSources.invoices === true;
  const hasBank = data.financialSources.bank === true;
  const rawRows = hasInvoices && Array.isArray(data.invoiceTotals) ? data.invoiceTotals : [];
  const rows = rawRows.filter(r => r && typeof r.month === "string" &&
    new RegExp("^" + year + "-(?:0[1-9]|1[0-2])$").test(r.month))
    .slice(0, 300).map(r => ({
      month: r.month, currency: currency(r.currency),
      direction: ["INCOMING", "OUTGOING"].includes(r.direction) ? r.direction : null,
      count: count(r.count),
      grossKnownSubtotal: subtotal(r.gross, r.missingGross, r.count),
      netKnownSubtotal: subtotal(r.net, r.missingNet, r.count),
      vatKnownSubtotal: subtotal(r.vat, r.missingVat, r.count),
      missingGross: count(r.missingGross), missingNet: count(r.missingNet), missingVat: count(r.missingVat)
    }));
  const accounts = hasBank && Array.isArray(data.bankBalances) ? data.bankBalances : [];
  const balances = accounts.slice(0, 100).map((r, i) => ({
    account: i + 1, currency: currency(r?.currency),
    balance: money(r?.balance), balanceDate: day(r?.balanceDate)
  }));
  const knownBalance = balances.some(row => row.balance !== null && row.balanceDate !== null);
  return {
    key: "finance-summary", version: 1, mode: "read-only",
    organizationId: scope.organizationId, invoiceYear: year,
    invoiceReport: {
      status: !hasInvoices ? "unavailable" : rows.length ? "stored-data" : "no-data",
      source: hasInvoices ? "KSeF spółki" : null,
      rows, limited: rawRows.length > 300 || rawRows.some(r => !r || !r.month)
    },
    bankReport: {
      status: knownBalance ? "stored-data" : "unavailable-or-no-data",
      source: knownBalance ? "Ostatni zapisany wyciąg banku spółki" : null,
      balances, limited: accounts.length > 100
    },
    notes: [
      "Kwoty KSeF według dat wystawienia; korekty zachowują znak.",
      "Kwoty znane to sumy częściowe, jeżeli brakuje kwot. Nie oznaczają płatności ani zysku.",
      "Salda bankowe są ostatnimi zapisanymi saldami, nie saldami na żądany rok ani danymi na żywo.",
      "Brak danych nie oznacza zera. Waluty pozostają rozdzielone."
    ]
  };
}

/**
 * scope must be obtained from trusted server authentication / company selection,
 * not passed from user payload. The layer remains unmounted in this POC.
 */
function createSkillRegistry({ sources }) {
  if (!sources || typeof sources.authorize !== "function" || typeof sources.loadFinanceSummary !== "function" ||
      typeof sources.authorizeFinanceSummary !== "function") {
    throw new TypeError("GeneralAgentSources is required");
  }
  return Object.freeze({
    catalog,
    async run(scope, request) {
      if (!validId(scope?.userId) || !validId(scope?.organizationId)) throw forbidden();
      if (!request || typeof request !== "object" || Array.isArray(request) ||
          Object.keys(request).some(k => !["key", "year"].includes(k)) ||
          request.key !== "finance-summary" ||
          !Number.isInteger(request.year) || request.year < 2020 || request.year > 2100) {
        throw new SkillError(400, "Nieprawidłowe parametry skilla.");
      }
      const access = Object.freeze({ userId: scope.userId, organizationId: scope.organizationId, agentKey: "financial" });
      try {
        if (await sources.authorize(access) !== true) throw forbidden();
        // Only a validated year reaches the existing source reader.
        const data = await sources.loadFinanceSummary(access, request.year);
        if (!data || !data.financialSources ||
          typeof data.financialSources.invoices !== "boolean" ||
          typeof data.financialSources.bank !== "boolean") throw forbidden();
        // Recheck actual source rights before emitting anything (including after a concurrent ACL change).
        if (await sources.authorizeFinanceSummary(access, data) !== true) throw forbidden();
        return report(access, data, request.year);
      } catch (error) {
        if ([403, 404].includes(error?.status)) throw forbidden();
        // Never expose SQL, tenant metadata or upstream exception messages.
        throw new SkillError(503, "Źródło danych raportu chwilowo niedostępne.");
      }
    }
  });
}

module.exports = { createSkillRegistry, SkillError, catalog };
