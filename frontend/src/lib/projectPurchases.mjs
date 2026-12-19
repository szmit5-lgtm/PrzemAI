// Annual reports already cover all pages. Sum their purchase rows only once.
export function projectPurchases(reports, lastYear) {
  const sums = new Map();
  const years = new Set();
  for (const report of reports) {
    if (!Number.isInteger(report.year) || report.year < 2020 || report.year > lastYear ||
        years.has(report.year) || report.mapping !== "EXACT_NAME" || !Array.isArray(report.totals)) {
      throw Error("Brak pełnego zestawu raportów KSeF lub jednoznacznego powiązania projektu.");
    }
    years.add(report.year);
    for (const row of report.totals) {
      if (row.direction !== "INCOMING") continue;
      const sum = sums.get(row.currency) || { currency: row.currency, net: 0n, vat: 0n, gross: 0n, sources: [] };
      if (!/^[A-Z]{3}$/.test(row.currency) || sum.sources.some(s => s.year === report.year)) {
        throw Error("Niejednoznaczne zestawienie walut w raporcie.");
      }
      sum.sources.push({ year: report.year, count: row.count });
      for (const field of ["net", "vat", "gross"]) {
        sum[field] = sum[field] == null || !/^-?\d+\.\d{2}$/.test(row[field])
          ? null : sum[field] + BigInt(row[field].replace(".", ""));
      }
      sums.set(row.currency, sum);
    }
  }
  if (years.size !== lastYear - 2019) throw Error("Brak raportów z części lat. Nie podano sumy.");
  return [...sums.values()];
}

export function formatProjectAmount(value, currency) {
  if (value == null) return "brak danych";
  const n = value < 0n ? -value : value;
  return (value < 0n ? "−" : "") + (n / 100n).toLocaleString("pl-PL") + "," +
    (n % 100n).toString().padStart(2, "0") + " " + currency;
}
