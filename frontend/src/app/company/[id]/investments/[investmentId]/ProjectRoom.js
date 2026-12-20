"use client";

import { useEffect, useRef, useState } from "react";
import { projectRoom } from "@/lib/api";
import RoomFinance from "./RoomFinance";
import RoomMail from "./RoomMail";
import RoomBridge from "./RoomBridge";

const example = "Ile nas kosztowała inwestycja, co ustaliliśmy ostatnio i co jest do decyzji?";
const button = "min-h-11 rounded-xl border border-sky-300/40 px-3 text-sm font-semibold text-sky-100 hover:bg-sky-300/10 disabled:opacity-50";
const primary = "min-h-11 rounded-xl bg-cyan-300 px-4 text-sm font-bold text-slate-950 hover:bg-cyan-200 disabled:opacity-50";
const link = "text-sky-200 underline underline-offset-4";
const channel = { WEB: "Wewnętrzne", TELEGRAM: "Telegram", WHATSAPP: "WhatsApp" };
const kind = { task: "Zadanie", document: "Dokument", invoice: "Faktura" };
const date = value => value ? new Date(value).toLocaleDateString("pl-PL", { timeZone: "Europe/Warsaw" }) : "brak daty";
const money = (amount, currency) => amount == null ? "brak danych" : amount.replace(".", ",") + " " + currency;

function Citation({ source }) {
  return <a className={link} href={"#" + source.kind + "-" + source.id}>
    {kind[source.kind]} · {source.label} · {date(source.date)}
  </a>;
}

function Summary({ answer, room, mail, loadingMail, questionId }) {
  const { finance } = room;
  const agreement = answer.agreement;
  const last = mail?.lastAgreement;
  const tasks = new Map(room.tasks.map(t => [t.id, t]));
  return <div data-answer className="mt-3 space-y-3 rounded-xl border border-cyan-300/25 bg-cyan-950/40 p-3 text-sm leading-6">
    <strong className="text-cyan-200">PrzemAI · symulator</strong>
    <div>
      <h4 className="font-bold">Koszt z faktur zakupowych</h4>
      {answer.costsCurrent ? <>
        {finance.totals.map(t => <p className="tabular-nums" key={t.currency}>
          <strong>{money(t.gross, t.currency)} brutto</strong> · {money(t.net, t.currency)} netto · VAT {money(t.vat, t.currency)}
        </p>)}
        {finance.invoices.length > 0 && <>
          <p>Wszystkie lata · faktura nie potwierdza zapłaty.</p>
          <details><summary className="cursor-pointer py-1 text-sky-200">Faktury źródłowe ({finance.invoices.length})</summary>
            {finance.invoices.map(i => <p key={i.id}><Citation source={{ kind: "invoice", id: i.id, label: i.invoiceNumber, date: i.issueDate }}/></p>)}
          </details>
        </>}
      </> : finance.invoices && <p>Źródła kosztów zmieniły się lub nie były dostępne. Poproś o nowe podsumowanie.</p>}
      {finance.missing.map(note => <p className="text-amber-100" key={note}>{note}</p>)}
      {finance.queue?.length > 0 && <a className={link} href="#room-finance">Sprawdź zakupy do przypisania ({finance.queue.length})</a>}
    </div>
    <div>
      <h4 className="font-bold">Ostatnie ustalenia</h4>
      {agreement ? <>
        <p>{agreement.text}</p>
        <a className={link} href={room.posts.some(p => p.id === agreement.id) ? "#post-" + agreement.id : "#source-" + questionId}>
          {channel[agreement.channel]} · {date(agreement.createdAt)}
        </a>
        {!room.posts.some(p => p.id === agreement.id) && <blockquote id={"source-" + questionId}
          className="hidden border-l-2 border-sky-300 pl-2 target:block">{agreement.text}</blockquote>}
      </> : <p>Brak jednoznacznego ustalenia w ostatnich 50 wpisach.</p>}
      <p className="mt-1 text-slate-300">E-mail · bieżący podgląd prywatny z ostatnich 14 dni</p>
      {last ? <p>Możliwe ustalenie „{last.text}” <a className={link} href={last.href}>E-mail · {date(last.date)}</a></p> :
        <p>{loadingMail ? "Sprawdzam dostęp…" : mail?.status || "Odczytaj pocztę, aby sprawdzić ustalenia."}</p>}
    </div>
    <div>
      <h4 className="font-bold">Wymaga decyzji</h4>
      {!answer.taskIds.length && <p>Brak dostępnych otwartych zadań w chwili pytania.</p>}
      {answer.taskIds.map(id => {
        const task = tasks.get(id);
        return task && <p key={id}><a href={"#task-" + id} className={link}>{task.title} · {date(task.createdAt)}</a>
          {task.status === "DONE" ? " · już zakończone" : task.dueDate ? " · termin " + date(task.dueDate) : " · ustal termin"}</p>;
      })}
      {answer.taskIds.some(id => tasks.get(id)?.status !== "DONE") && <p className="mt-1 text-slate-300">Propozycja dla zespołu — potwierdź kolejność prac i terminy otwartych zadań.</p>}
    </div>
  </div>;
}

export default function ProjectRoom({ organizationId, investmentId, revision, onChange, panel }) {
  const [room, setRoom] = useState(null);
  const [mail, setMail] = useState(null);
  const [loadingMail, setLoadingMail] = useState(false);
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [selected, setSelected] = useState("");
  const sequence = useRef(0);
  const request = (path, body, signal) => projectRoom(organizationId, investmentId, path, body, signal);

  async function load(before, signal) {
    const current = ++sequence.current;
    setFailure("");
    try {
      const { data } = await request(before ? "?before=" + encodeURIComponent(before) : "", null, signal);
      if (current === sequence.current && !signal?.aborted) setRoom(data);
    } catch (error) {
      if (current === sequence.current && !signal?.aborted) {
        setFailure(error.message);
        setRoom(null);
        setMail(null);
      }
    }
  }

  async function fetchMail() {
    setLoadingMail(true);
    setMail(null);
    try {
      const { data } = await request("/mail");
      setMail(data);
    } catch (error) {
      setMail({ status: error.message, items: [] });
      if ([403, 404].includes(error.status)) { setRoom(null); setFailure(error.message); }
    } finally { setLoadingMail(false); }
  }

  useEffect(() => {
    const controller = new AbortController();
    load(null, controller.signal);
    return () => controller.abort();
  }, [organizationId, investmentId, revision]);

  useEffect(() => {
    // Don't retain mail, codes or company data after signing out or changing
    // account in a different tab.
    function onSessionChange(event) {
      if (event.key === "token" || event.key === null) window.location.reload();
    }
    window.addEventListener("storage", onSessionChange);
    return () => window.removeEventListener("storage", onSessionChange);
  }, []);

  useEffect(() => {
    if (!room || loadingMail) return;
    if (location.hash.startsWith("#mail-") && !mail) fetchMail();
    else if (location.hash.startsWith("#mail-")) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [room, mail, loadingMail]);

  async function post(ask, question = text) {
    if (busy) return;
    setBusy(true);
    setFailure("");
    const pin = question === text && room.pins.find(source => source.kind + ":" + source.id === selected);
    try {
      await request("/posts", { text: question, ask, pin: pin && { kind: pin.kind, id: pin.id } });
      if (question === text) { setText(""); setSelected(""); }
      await load();
      if (ask && !loadingMail) fetchMail();
    } catch (error) {
      setFailure(error.message);
      if ([403, 404].includes(error.status)) { setRoom(null); setMail(null); }
    } finally { setBusy(false); }
  }

  async function change(path, body) {
    try {
      await request(path, body);
      onChange();
    } catch (error) {
      if ([403, 404].includes(error.status)) { setRoom(null); setMail(null); setFailure(error.message); }
      throw error;
    }
  }

  return <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
    <section id="rozmowa" className="scroll-mt-4 space-y-4 rounded-2xl border border-sky-300/25 bg-[#111c35] p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">Rozmowa projektu</h2>
        <button className={button} disabled={busy} onClick={() => { setMail(null); load(); }}>Odśwież wątek</button>
      </div>
      {failure && <p role="alert" className="text-rose-200">{failure}</p>}
      {!room && !failure && <p role="status">Pobieram rozmowę…</p>}
      {room && <>
        <div className="rounded-xl bg-slate-950/50 p-4">
          <p className="mb-3 text-base font-semibold">{example}</p>
          <button className={primary} disabled={busy || loadingMail} onClick={() => post(true, example)}>Podsumuj projekt</button>
        </div>
        <p className="text-sm text-slate-300">Wpisy i pytania widzi zespół projektu. Symulator zestawia koszty, ustalenia i zadania. Każdy widzi źródła zgodnie z uprawnieniami.</p>
        <textarea value={text} onChange={event => setText(event.target.value)} aria-label="Wiadomość dla zespołu"
          placeholder="Napisz do zespołu lub zapytaj o stan projektu…" maxLength={4000} rows={2}
          className="block w-full rounded-xl border border-slate-500 bg-[#080e20] p-3 text-base"/>
        <select aria-label="Przypnij źródło" value={selected} onChange={e => setSelected(e.target.value)}
          className="min-h-11 w-full rounded-xl border border-slate-500 bg-[#080e20] px-3 text-base">
          <option value="">Przypnij źródło (opcjonalnie)</option>
          {room.pins.map(p => <option key={p.kind + p.id} value={p.kind + ":" + p.id}>{kind[p.kind]} · {p.label} · {date(p.date)}</option>)}
        </select>
        <div className="flex flex-wrap gap-2">
          <button className={button} disabled={busy || (!text.trim() && !selected)} onClick={() => post(false)}>Wyślij do wątku</button>
          <button className={button} disabled={busy || loadingMail || !text.trim()} onClick={() => post(true)}>Zapytaj AI</button>
          <button className={button} disabled={loadingMail} onClick={fetchMail}>Odczytaj pocztę</button>
        </div>
        <RoomBridge key={investmentId} organizationId={organizationId} investmentId={investmentId}/>
        <div className="space-y-3" aria-live="polite">
          {room.posts.length === 0 && <p className="text-slate-300">Nie ma jeszcze wpisów.</p>}
          {room.posts.map(post => <article data-channel={post.channel} id={"post-" + post.id} key={post.id} className="rounded-xl bg-slate-950/50 p-4">
            <p className="mb-2 text-xs font-medium text-sky-200">{channel[post.channel]} · {post.author} · {new Date(post.createdAt).toLocaleString("pl-PL")}</p>
            <p className="whitespace-pre-wrap">{post.text}</p>
            {post.pin && <Citation source={post.pin}/>}
            {post.answer && <Summary questionId={post.id} answer={post.answer} room={room} mail={mail} loadingMail={loadingMail}/>}
          </article>)}
        </div>
        {room.next && <button className={button} onClick={() => load(room.next)}>Starsze wpisy</button>}
      </>}
    </section>
    {room && <>
      {loadingMail && <p role="status">Sprawdzam HOME.PL…</p>}
      <RoomMail mail={mail} onApprove={body => change("/mail/tasks", body)}/>
      <RoomFinance finance={room.finance} onAssign={items => change("/invoices", { items })}/>
      {!room.finance.invoices && <p className="text-slate-300">{room.finance.missing.join(" ")}</p>}
      {panel.moreTasks && room.tasks.filter(task => !panel.tasks.some(t => t.id === task.id)).map(task =>
        <p key={task.id} id={"task-" + task.id}>{task.title} · {date(task.createdAt)}</p>)}
    </>}
  </div>;
}
