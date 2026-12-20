"use client";

import { useState } from "react";

const button = "min-h-11 rounded-lg border border-sky-300/50 px-3 text-sm font-semibold text-sky-100 disabled:opacity-50";
const received = new Intl.DateTimeFormat("pl-PL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Warsaw" });
const due = new Intl.DateTimeFormat("pl-PL", { dateStyle: "medium", timeZone: "UTC" });

function Message({ item, onApprove }) {
  const [draft, setDraft] = useState(false);
  const [title, setTitle] = useState(item.draft.title);
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState("");

  async function approve(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onApprove({ mailId: item.id, title: title.trim() });
      setAccepted(true);
      setDraft(false);
    } catch (failure) {
      setError(failure.message || "Nie udało się utworzyć zadania.");
    } finally { setBusy(false); }
  }

  return <article id={item.href.slice(1)} className="scroll-mt-24 space-y-2 rounded-xl border border-white/10 bg-slate-950/40 p-3 [overflow-wrap:anywhere] target:border-sky-300">
    <a className="font-semibold text-sky-200 underline underline-offset-4" href={item.href}>{item.subject || "Bez tematu"}</a>
    <p className="text-sm text-slate-300">{item.from} · <time dateTime={item.date}>{received.format(new Date(item.date))}</time></p>
    {item.categories.length > 0 && <p className="text-sm font-semibold text-amber-200">{item.categories.join(" · ")}</p>}
    <p className="text-sm leading-6">{item.preview || "Brak tekstu do podglądu."}</p>
    {accepted || item.taskId ? <p role="status" className="text-emerald-200">Zadanie jest zapisane w projekcie.</p> :
      !draft ? <button type="button" className={button} onClick={() => setDraft(true)}>Przygotuj szkic zadania</button> :
        <form className="space-y-3 border-t border-white/10 pt-3" onSubmit={approve}>
          <label className="block text-sm">Tytuł widoczny dla zespołu
            <input required minLength={3} maxLength={180} value={title} onChange={event => setTitle(event.target.value)}
              className="mt-1 min-h-11 w-full rounded-lg border border-white/20 bg-slate-950 px-3 text-base" />
          </label>
          <p className="text-sm">{item.draft.dueDate
            ? "Termin z wiadomości " + due.format(new Date(item.draft.dueDate))
            : "Bez terminu. Nie znaleziono jednoznacznej daty realizacji."}</p>
          <p className="text-sm text-slate-300">Zespół zobaczy tytuł, termin i <a href={item.href} className="text-sky-200 underline">link do źródła</a>. Treść maila pozostanie prywatna.</p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={button} disabled={busy || title.trim().length < 3}>Akceptuję i zapisuję zadanie</button>
            <button type="button" className={button} disabled={busy} onClick={() => setDraft(false)}>Anuluj</button>
          </div>
          {error && <p className="text-rose-200" role="alert">{error}</p>}
        </form>}
  </article>;
}

export default function RoomMail({ mail, onApprove }) {
  if (!mail) return null;
  return <section className="min-w-0 space-y-3 rounded-xl border border-white/10 bg-[#111c35] p-4 text-slate-100" id="room-mail">
    <h3 className="font-semibold">E-mail · HOME.PL · ostatnie 14 dni</h3>
    <p className="text-sm text-slate-300">{mail.status}</p>
    {mail.items.length > 0 && <p className="text-xs text-slate-300">
      Podgląd prywatny. Wyszukiwanie po nazwie projektu w temacie i fragmencie maila. Link działa w okresie podglądu. Szkic niczego nie wysyła.
    </p>}
    {mail.items.map(item => <Message key={item.id} item={item} onApprove={onApprove} />)}
  </section>;
}
