"use client";

import Link from "next/link";
import { useState } from "react";

const button = "min-h-11 rounded-lg border border-sky-300/40 px-3 font-semibold text-sky-100 hover:bg-sky-400/10 disabled:opacity-50";
const projectSelect = "min-h-11 min-w-0 max-w-full rounded-lg border border-white/25 bg-[#0b1427] px-2 text-base";
const amount = value => value == null ? "brak danych" : String(value).replace(".", ",");
const revision = row => row.id + ":" + row.updatedAt;

function Amounts({ row }) {
  return <div className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
    <strong>Netto {amount(row.net)}</strong>
    <span>VAT {amount(row.vat)}</span>
    <span>Brutto {amount(row.gross)} {row.currency}</span>
  </div>;
}

function Reference({ row, owner }) {
  const title = row.invoiceNumber || "Faktura bez numeru";
  return <div className="space-y-1 [overflow-wrap:anywhere]">
    <div>{owner ? <Link className="font-semibold text-sky-200 underline" href={"/finance/" + encodeURIComponent(row.id)}>{title}</Link> :
      <strong>{title}</strong>} · {row.issueDate?.slice(0, 10) || "brak daty wystawienia"}</div>
    {row.sellerName && <p>{row.sellerName}</p>}
    <Amounts row={row} />
    {row.evidence && <p className="text-slate-300">{row.evidence}</p>}
  </div>;
}

export default function RoomFinance({ finance, onAssign }) {
  const [picked, setPicked] = useState({});
  const [checked, setChecked] = useState({});
  const [limit, setLimit] = useState(20);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  if (!finance?.invoices) return null;
  const { queue, invoices, projects, canManage } = finance;
  const target = row => picked[revision(row)] ?? row.suggestedProjectId ?? "";
  const selection = queue.filter(row => checked[revision(row)] && target(row));
  const options = projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>);

  async function save(items) {
    if (busy) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await onAssign(items);
      setPicked({});
      setChecked({});
      const destinations = projects.filter(project => items.some(item => item.projectId === project.id));
      setStatus(items[0].undo ? "Cofnięto ostatnie przypisanie." :
        "Zapisano zmiany (" + items.length + "). " + destinations.map(item => item.name).join(", "));
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  const undo = row => row.canUndo && <button className={button} disabled={busy} type="button"
    onClick={() => save([{ id: row.id, updatedAt: row.updatedAt, undo: true }])}>Cofnij zmianę</button>;

  return <section id="room-finance" className="min-w-0 space-y-3 rounded-xl border border-white/15 bg-[#111c35] p-4 text-sm text-slate-100">
    <h3 className="text-base font-semibold">Koszty inwestycji · KSeF</h3>
    <p className="text-slate-300">Zatwierdzone zakupy ze wszystkich lat. Faktura nie potwierdza zapłaty.</p>
    {finance.totals.map(row => <div key={row.currency} className="rounded-lg bg-white/5 p-3">
      <p className="mb-1 text-slate-300">{row.currency} · Liczba faktur {row.count}</p><Amounts row={row} />
    </div>)}
    {finance.missing.map(note => <p key={note} className="text-amber-100">{note}</p>)}
    {status && <p role="status" className="text-emerald-200">{status}</p>}
    {error && <p role="alert" className="text-rose-200">{error}</p>}
    {canManage && <details className="rounded-lg border border-amber-300/30 p-3">
      <summary className="cursor-pointer py-2 font-semibold text-amber-100">Do przypisania ({queue.length})</summary>
      <p className="text-slate-300">Propozycje tej inwestycji i nieprzypisane zakupy firmy. Wybierz projekt i zaznacz do 50 pozycji. Zmiany dotyczą tylko PrzemAI.</p>
      {queue.slice(0, limit).map(row => {
        const key = revision(row);
        const value = target(row);
        return <article key={key} className="mt-3 space-y-2 border-t border-white/15 pt-3">
          <Reference row={row} owner />
          <label className="flex flex-col gap-1">{row.suggestedProjectId ? "Proponowany projekt" : "Wybierz ręcznie"}
            <select className={projectSelect} value={value} disabled={busy}
              onChange={event => {
                setPicked({ ...picked, [key]: event.target.value });
                setChecked({ ...checked, [key]: false });
              }}>
              <option value="">Bez przypisania</option>{options}
            </select>
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" className="size-5" checked={Boolean(checked[key])}
                disabled={busy || !value || (selection.length >= 50 && !checked[key])}
                onChange={event => setChecked({ ...checked, [key]: event.target.checked })} />
              Zaznacz fakturę
            </label>
            {undo(row)}
          </div>
        </article>;
      })}
      <div className="mt-3 flex flex-wrap gap-2">
        {limit < queue.length && <button type="button" className={button} onClick={() => setLimit(limit + 20)}>Pokaż kolejne</button>}
        {queue.length > 0 && <button className={button} type="button" disabled={busy || !selection.length}
          onClick={() => save(selection.map(row => ({ id: row.id, updatedAt: row.updatedAt, projectId: target(row) })))}>
          Zatwierdź wybrane ({selection.length})</button>}
      </div>
    </details>}
    {invoices.map(row => <article id={"invoice-" + row.id} key={revision(row)}
      className="scroll-mt-24 space-y-2 border-t border-white/15 py-3 target:bg-sky-400/10">
      <Reference row={row} owner={canManage} />
      {canManage && <div className="flex flex-wrap items-start gap-2">
        {undo(row)}
        <details className="min-w-0">
          <summary className="cursor-pointer py-3 text-sky-200">Popraw przypisanie</summary>
          <div className="flex flex-wrap gap-2">
            <select className={projectSelect} aria-label="Nowy projekt" disabled={busy} value={picked[revision(row)] ?? row.projectId}
              onChange={event => setPicked({ ...picked, [revision(row)]: event.target.value })}>
              <option value="">Do przypisania</option>{options}
            </select>
            <button type="button" className={button}
              disabled={busy || (picked[revision(row)] ?? row.projectId) === row.projectId}
              onClick={() => save([{ id: row.id, updatedAt: row.updatedAt, projectId: picked[revision(row)] || null }])}>
              Zapisz korektę
            </button>
          </div>
        </details>
      </div>}
    </article>)}
  </section>;
}
