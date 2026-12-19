"use client";

import { useEffect, useState } from "react";
import { getInvestmentFinance, getInvestmentPanel } from "@/lib/api";
import { projectPurchases, formatProjectAmount as money } from "@/lib/projectPurchases.mjs";

const link = "inline-flex min-h-11 items-center text-sky-200 underline underline-offset-4";

export default function ProjectOverview({ organizationId, investmentId, showYear }) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const lastYear = new Date().getUTCFullYear();

  useEffect(() => {
    if (!revision) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function read() {
      const reports = [];
      let missing, costs;
      try {
        for (let year = lastYear; year >= 2020; year--) {
          const { data } = await getInvestmentFinance(organizationId, investmentId, year, 0, signal);
          if (data.mapping !== "EXACT_NAME") throw Error("Brak jednoznacznego powiązania inwestycji z projektem KSeF.");
          reports.push(data);
        }
        costs = projectPurchases(reports, lastYear);
      } catch (error) {
        missing = error.message;
      }
      // Verify project access again before displaying any amounts.
      const { data } = await getInvestmentPanel(organizationId, investmentId, signal);
      if (data.investment.id !== investmentId || data.investment.organizationId !== organizationId) {
        throw Error("Nie potwierdzono dostępu do tej inwestycji.");
      }
      if (!signal.aborted) setResult({ missing, costs, tasks: data.tasks.filter(t => t.status !== "DONE"),
        more: data.moreTasks, date: new Date().toLocaleDateString("pl-PL") });
    }
    read().catch(e => { if (!signal.aborted) setResult({ error: e.message }); })
      .finally(() => { if (!signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [revision, organizationId, investmentId, lastYear]);

  return <section id="podsumowanie" className="space-y-3 rounded-2xl border border-cyan-300/30 bg-[#111c35] p-4 sm:p-6 [overflow-wrap:anywhere]">
    <p className="text-sm font-bold text-cyan-200">Dzisiaj · symulator · tylko odczyt</p>
    <h2 className="text-xl font-semibold">Ile nas kosztowała inwestycja, co ustaliliśmy ostatnio i co jest do decyzji?</h2>
    <button className="min-h-11 rounded-xl bg-cyan-300 px-4 font-bold text-slate-950 disabled:opacity-60"
      disabled={busy} onClick={() => { setBusy(true); setResult(null); setRevision(n => n + 1); }}>
      {busy ? "Sprawdzam źródła…" : result ? "Odśwież podsumowanie" : "Podsumuj projekt"}
    </button>
    {result?.error && <p role="alert">{result.error}</p>}
    {result?.tasks && <div aria-live="polite" className="space-y-4 text-sm leading-6">
      <div>
        <h3 className="text-base font-bold">Zakupy KSeF · 2020–{lastYear}</h3>
        <p className="text-slate-300">Stan na {result.date}. Raport obejmuje też przypisania automatyczne. Faktura nie potwierdza zapłaty.</p>
        {result.missing ? <p className="text-amber-100">{result.missing}</p> :
          !result.costs.length ? <p>Brak przypisanych faktur zakupowych w tych latach.</p> :
          result.costs.map(row => <div key={row.currency} className="mt-2 rounded-xl bg-slate-950/50 p-3">
            <strong className="text-lg tabular-nums">{money(row.gross, row.currency)} brutto</strong>
            <p>Netto {money(row.net, row.currency)} · VAT {money(row.vat, row.currency)}</p>
            <div className="flex flex-wrap gap-x-4">
              {row.sources.map(source => <a key={source.year} className={link} href="#finanse" onClick={() => showYear(source.year)}>
                Faktury {source.year} · zakup ({source.count})
              </a>)}
            </div>
          </div>)}
      </div>
      <div><h3 className="text-base font-bold">Ostatnie ustalenie z e-maila</h3>
        <p>W tym widoku brakuje połączenia z prywatną skrzynką HOME.PL.</p></div>
      <div><h3 className="text-base font-bold">Wymaga decyzji · otwarte zadania</h3>
        {!result.tasks.length && <p>Brak otwartych zadań w pobranym zakresie.</p>}
        {result.tasks.map(t => <p key={t.id}><a className={link} href={"#task-" + t.id}>{t.title}</a>
          {t.dueDate ? " · termin " + new Date(t.dueDate).toLocaleDateString("pl-PL", { timeZone: "UTC" }) : " · brak terminu"}</p>)}
        {result.more && <p>Uwzględniono tylko 100 najnowszych zadań.</p>}
      </div>
      <p className="text-slate-300">Podsumowanie jest obliczane na żądanie. Ten widok nie zapisuje historii rozmowy.</p>
    </div>}
  </section>;
}
