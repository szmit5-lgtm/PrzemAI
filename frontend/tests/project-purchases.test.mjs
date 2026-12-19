import test from "node:test";
import assert from "node:assert/strict";
import { projectPurchases, formatProjectAmount } from "../src/lib/projectPurchases.mjs";

const purchase = { direction: "INCOMING", count: 1, currency: "PLN", gross: "0.10", net: "0.08", vat: "0.02" };
const annual = (year, ...totals) => ({ year, mapping: "EXACT_NAME", totals });
test("only purchases, by currency, with corrections and missing amounts", () => {
  const [pln, eur] = projectPurchases([
    annual(2020, purchase, { ...purchase, direction: "OUTGOING" }),
    annual(2021, { ...purchase, currency: "EUR" }, { ...purchase, gross: "-0.03", vat: null })
  ], 2021);
  assert.equal(formatProjectAmount(pln.gross, pln.currency), "0,07 PLN");
  assert.equal(pln.vat, null);
  assert.equal(eur.net, 8n);
  assert.equal(pln.sources.length, 2);
});
test("no partial sum for missing, ambiguous or duplicate reports", () => {
  const first = annual(2020, purchase);
  for (const pair of [[first], [first, first], [first, { ...annual(2021), mapping: "UNLINKED" }], [first, annual(2021, purchase, purchase)]])
    assert.throws(() => projectPurchases(pair, 2021));
});
