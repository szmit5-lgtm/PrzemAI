"use client";

import { useEffect, useState } from "react";
import ProjectOverview from "./ProjectOverview";
import { projectDocumentIndex } from "@/lib/projectDocumentIndex.mjs";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  attachInvestmentRecord, changeInvestmentTaskStatus, createInvestmentTask, downloadOrganizationDocument, getInvestmentFinance,
  getInvestmentPanel, getOrganizationDocuments, getOrganizationWorkspace, uploadOrganizationDocument
} from "@/lib/api";

const button = "inline-flex min-h-11 items-center rounded-lg border border-violet-400/40 px-3 text-sm font-semibold text-violet-100 hover:bg-violet-400/10 disabled:opacity-50";
const input = "min-h-11 min-w-0 rounded-lg border border-white/20 bg-[#0b1427] px-3";
const statusLabels = {
  NOT_SET: "Nie określono", IN_PROGRESS: "W toku", ON_HOLD: "Wstrzymana",
  COMPLETED: "Zakończona", TODO: "Do wykonania", DONE: "Zakończone"
};
const date = new Intl.DateTimeFormat("pl-PL", { dateStyle: "medium", timeZone: "UTC" });
const direction = value => value === "INCOMING" ? "Zakup" : "Sprzedaż";
const amount = (value, currency) => value == null ? "Brak kwoty" : String(value).replace(".", ",") + " " + currency;

function Section({ id, title, children }) {
  return <section id={id} className="min-w-0 rounded-xl border border-white/10 bg-[#111c35] p-4 sm:p-5">
    <h2 className="mb-3 text-lg font-semibold">{title}</h2>
    {children}
  </section>;
}

function Finance({ organizationId, investmentId, year, setYear }) {
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getInvestmentFinance(organizationId, investmentId, year, offset, controller.signal)
      .then(({ data }) => { if (!controller.signal.aborted) setResult({ year, offset, retry, data }); })
      .catch(error => { if (!controller.signal.aborted) setResult({ year, offset, retry, error }); });
    return () => controller.abort();
  }, [organizationId, investmentId, year, offset, retry]);

  const current = result?.year === year && result.offset === offset && result.retry === retry ? result : null;
  const finance = current?.data;

  return <Section id="finanse" title="Podsumowanie finansowe i faktury">
    <label className="flex flex-wrap items-center gap-2 text-sm">Rok wystawienia
      <select value={year} onChange={event => { setYear(Number(event.target.value)); setOffset(0); }} className={input}>
        {Array.from({ length: new Date().getFullYear() - 2019 }, (_, index) => new Date().getFullYear() - index)
          .map(value => <option key={value}>{value}</option>)}
      </select>
    </label>
    {!current && <p role="status" className="mt-3 text-sm text-slate-300">Pobieranie faktur KSeF…</p>}
    {current?.error && <div className="mt-3 space-y-2">
      <p role="alert">{current.error.message}</p>
      {![403, 404].includes(current.error.status) && <button className={button} onClick={() => setRetry(value => value + 1)}>Ponów</button>}
    </div>}
    {finance && <>
      {finance.mapping !== "EXACT_NAME"
        ? <p className="mt-3 text-slate-300">Brak jednoznacznego powiązania z projektem KSeF.</p>
        : finance.totals.length === 0
          ? <p className="mt-3 text-slate-300">Brak przypisanych faktur KSeF w wybranym roku.</p>
          : <>
            <p className="mt-3 text-sm text-slate-300">Kwoty z faktur KSeF, według waluty i kierunku.</p>
            <ul className="my-3 grid gap-2 sm:grid-cols-2">
              {finance.totals.map(row => <li key={row.currency + row.direction} className="rounded-lg bg-white/5 p-3">
                <p className="text-sm text-slate-300">{direction(row.direction)} · {row.count} faktur</p>
                <strong>Netto {row.missingNet ? "niepełne dane" : amount(row.net, row.currency)}</strong>
                <p className="text-xs text-slate-300">Brutto {row.missingGross ? "niepełne dane" : amount(row.gross, row.currency)}</p>
              </li>)}
            </ul>
            <h3 className="text-base font-semibold">Faktury</h3>
            <ul className="divide-y divide-white/10">
              {finance.invoices.map(invoice => <li key={invoice.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-3 text-sm">
                <div className="min-w-0 break-words"><strong>{invoice.invoiceNumber || "Faktura bez numeru"}</strong>
                  <p className="text-slate-300">{direction(invoice.direction)} · {date.format(new Date(invoice.issueDate))}</p>
                </div>
                <div>
                  <strong>Netto {invoice.netAmount == null ? "—" : amount(invoice.netAmount, invoice.currency)}</strong>
                  <p className="text-xs text-slate-300">Brutto {amount(invoice.grossAmount, invoice.currency)}</p>
                </div>
              </li>)}
            </ul>
            <div className="flex flex-wrap gap-2">
              {offset > 0 && <button className={button} onClick={() => setOffset(value => value - 50)}>Poprzednie faktury</button>}
              {finance.nextOffset != null && <button className={button} onClick={() => setOffset(finance.nextOffset)}>Następne faktury</button>}
            </div>
          </>}
    </>}
  </Section>;
}

function Files({ files, onDownload, empty }) {
  if (!files.length) return <p className="text-sm text-slate-300">{empty}</p>;
  return <ul className="divide-y divide-white/10">
    {files.map(file => <li key={file.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
      <span className="min-w-0 break-all text-sm">{file.name}</span>
      <button className={button} onClick={() => onDownload(file)} aria-label={"Pobierz " + file.name}>Pobierz</button>
    </li>)}
  </ul>;
}

function ProjectDocuments({ panel, organizationId, investmentId, onDownload, busy }) {
  const [query, setQuery] = useState("");
  const files = projectDocumentIndex(panel, organizationId, investmentId, query);
  return <div>
    <p className="text-sm leading-6 text-slate-300">Dokumenty przypisane do tej inwestycji, w tym wgrane rysunki PDF. Wyszukuj po nazwie pliku, np. wpisując branżę lub numer rewizji, jeśli występuje w nazwie.</p>
    <p className="mt-2 text-sm leading-6 text-amber-100">Brak rejestru rewizji, branż i zatwierdzeń. Data poniżej oznacza dodanie pliku, nie datę jego zatwierdzenia. Przed użyciem sprawdź obowiązującą wersję z projektantem.</p>
    {files === null ? <p role="alert" className="mt-3 text-rose-200">Nie można potwierdzić dokumentów tej inwestycji.</p> : <>
      <label className="mt-3 flex flex-col gap-1 text-sm font-semibold">Szukaj po nazwie
        <input type="search" className={input + " w-full"} maxLength={255} value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      <p role="status" className="mt-2 text-sm text-slate-300">{files.length} plików</p>
      {!files.length ? <p className="mt-2 text-sm text-slate-300">{query.trim() ? "Brak plików pasujących do nazwy." : "Brak przypisanych dokumentów."}</p> :
        <ul className="mt-2 divide-y divide-white/10">
          {files.map(file => <li key={file.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div className="min-w-0 flex-1">
              <strong className="block break-all text-sm">{file.name}</strong>
              <p className="text-xs text-slate-300">{file.uploaded ? "Dodano: " + date.format(new Date(file.uploaded)) : "Brak daty dodania"}</p>
            </div>
            <button type="button" className={button} disabled={busy} onClick={() => onDownload(file)} aria-label={"Pobierz " + file.name}>Pobierz</button>
          </li>)}
        </ul>}
    </>}
  </div>;
}

function AttachRecords({ organizationId, investmentId, onAttached }) {
  const [kind, setKind] = useState("task");
  const [records, setRecords] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadRecords() {
    setError("");
    setBusy(true);
    try {
      const [workspace, documents] = await Promise.all([
        getOrganizationWorkspace(organizationId), getOrganizationDocuments(organizationId)
      ]);
      setRecords({ tasks: workspace.data.tasks, files: documents.items.filter(file => !file.investmentId) });
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  async function attach(event) {
    event.preventDefault();
    const recordId = new FormData(event.currentTarget).get("record");
    setBusy(true);
    setError("");
    try {
      await attachInvestmentRecord(organizationId, investmentId, recordId, kind);
      setRecords(current => kind === "task"
        ? { ...current, tasks: current.tasks.filter(row => row.id !== recordId) }
        : { ...current, files: current.files.filter(row => row.id !== recordId) });
      onAttached();
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  const choices = kind === "task" ? records?.tasks : records?.files;
  return <div className="mt-4 border-t border-white/10 pt-4">
    {!records ? <button className={button} disabled={busy} onClick={loadRecords}>Pokaż istniejące rekordy do przypisania</button> :
      <form onSubmit={attach} className="flex min-w-0 flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">Rodzaj rekordu
          <select className={input} value={kind} onChange={event => setKind(event.target.value)}>
            <option value="task">Zadanie</option><option value="document">Dokument</option><option value="report">Sprawozdanie</option>
          </select>
        </label>
        <label className="flex min-w-0 max-w-full flex-col gap-1 text-sm">Rekord spółki
          <select required key={kind} name="record" className={input + " max-w-full"}>
            <option value="">{choices.length ? "Wybierz rekord" : "Brak wolnych rekordów"}</option>
            {choices.map(row => <option key={row.id} value={row.id}>{row.title || row.name}</option>)}
          </select>
        </label>
        <button className={button} disabled={busy || !choices.length}>Przypisz</button>
      </form>}
    {error && <p role="alert" className="mt-2 text-rose-200">{error}</p>}
  </div>;
}

function InvestmentPanel({ organizationId, investmentId }) {
  const [report, setReport] = useState({ year: new Date().getUTCFullYear(), revision: 0 });
  const showYear = year => setReport(previous => ({ year, revision: previous.revision + 1 }));
  const [panel, setPanel] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    getInvestmentPanel(organizationId, investmentId, controller.signal)
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (data?.investment?.id !== investmentId || data.investment.organizationId !== organizationId) {
          throw Error("Nie można potwierdzić dostępu do tej inwestycji.");
        }
        setLoadError("");
        setPanel(data);
      })
      .catch(error => {
        if (!controller.signal.aborted) {
          setPanel(null);
          setLoadError(error.message);
        }
      });
    return () => controller.abort();
  }, [organizationId, investmentId, revision]);

  async function run(action) {
    setActionError("");
    setBusy(true);
    try { await action(); }
    catch (error) { setActionError(error.message); }
    finally { setBusy(false); }
  }

  function upload(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    run(async () => {
      await uploadOrganizationDocument(organizationId, data.get("file"), investmentId, data.get("kind") === "report");
      form.reset();
      setRevision(value => value + 1);
    });
  }

  function addTask(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const title = new FormData(form).get("title");
    run(async () => {
      await createInvestmentTask(organizationId, investmentId, title);
      form.reset();
      setRevision(value => value + 1);
    });
  }

  function download(file) {
    run(async () => {
      const blob = await downloadOrganizationDocument(organizationId, file.id, investmentId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  return <main className="min-h-screen bg-[#080e20] px-3 py-5 pb-24 text-slate-100 sm:px-6">
    <div className="mx-auto max-w-5xl space-y-4">
      <nav aria-label="Powrót" className="flex flex-wrap gap-2">
        <Link className={button} href="/">Pulpit</Link>
        <Link className={button} href={"/company/" + encodeURIComponent(organizationId) + "/investments"}>Inwestycje spółki</Link>
      </nav>
      {loadError && <p role="alert" className="text-rose-200">{loadError}</p>}
      {!panel && !loadError && <p role="status">Pobieranie inwestycji…</p>}
      {panel && <>
        <header className="rounded-xl border border-white/10 bg-[#111c35] p-4 sm:p-6">
          <h1 className="break-words text-2xl font-bold sm:text-4xl">{panel.investment.name}</h1>
          <p className="mt-2 text-slate-300">{statusLabels[panel.investment.status] || statusLabels.NOT_SET}</p>
          {panel.investment.description && <p className="mt-3 whitespace-pre-wrap break-words">{panel.investment.description}</p>}
          <div className="mt-4">
            <p className="mb-1 text-sm">Postęp prac · {panel.investment.progress == null ? "Brak pomiaru" : panel.investment.progress + "%"}</p>
            {panel.investment.progress != null && <progress aria-label="Postęp prac" max="100" value={panel.investment.progress} className="w-full accent-cyan-400"/>}
          </div>
          <nav aria-label="Sekcje inwestycji" className="mt-3 flex flex-wrap gap-2">
            {[["zadania", "Zadania"], ["dokumenty", "Rysunki i dokumenty"], ["sprawozdania", "Sprawozdania"], ["finanse", "Finanse"]]
              .map(([id, label]) => <a key={id} className={button} href={"#" + id}>{label}</a>)}
          </nav>
        </header>
        <ProjectOverview organizationId={organizationId} investmentId={investmentId} key={revision} showYear={showYear}/>
        {actionError && <p role="alert" className="text-rose-200">{actionError}</p>}
        <div className="grid gap-3 md:grid-cols-2">
          <Section id="zadania" title="Zadania">
            {!panel.tasks.length && <p className="text-sm text-slate-300">Brak przypisanych zadań.</p>}
            <ul className="divide-y divide-white/10">
              {panel.tasks.map(task => <li id={"task-" + task.id} key={task.id} className="break-words py-2 text-sm">
                <strong>{task.title}</strong>
                {task.dueDate && <p className="text-slate-300">Termin {date.format(new Date(task.dueDate))}</p>}
                <select className={input + " mt-1 max-w-full"} value={task.status} disabled={busy}
                  aria-label={"Status zadania " + task.title} onChange={event => {
                    const status = event.target.value;
                    run(async () => {
                      await changeInvestmentTaskStatus(organizationId, investmentId, task.id, status);
                      setRevision(value => value + 1);
                    });
                  }}>
                  {["TODO", "IN_PROGRESS", "DONE"].map(status => <option key={status} value={status}>{statusLabels[status]}</option>)}
                </select>
              </li>)}
            </ul>
            {panel.moreTasks && <p className="text-sm text-slate-300">Wyświetlono 100 najnowszych zadań.</p>}
            <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={addTask}>
              <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">Tytuł zadania
                <input className={input} required name="title" minLength={3} maxLength={180}/>
              </label>
              <button className={button} disabled={busy}>Dodaj zadanie</button>
            </form>
          </Section>
          <div className="space-y-3">
            <Section id="dokumenty" title="Rysunki i dokumenty">
              <ProjectDocuments panel={panel} organizationId={organizationId} investmentId={investmentId} onDownload={download} busy={busy}/>
            </Section>
            <Section id="sprawozdania" title="Sprawozdania">
              <Files files={panel.reports} onDownload={download} empty="Brak przypisanych sprawozdań."/>
            </Section>
          </div>
        </div>
        {panel.canManage && <Section title="Dodaj lub przypisz rekord">
          <form className="flex flex-wrap items-end gap-3" onSubmit={upload}>
            <label className="flex flex-col gap-1 text-sm">Rodzaj
              <select name="kind" className={input}><option value="document">Dokument</option><option value="report">Sprawozdanie</option></select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-sm">Plik (PDF, DOCX, TXT)
              <input className="min-w-0 max-w-full py-2" type="file" name="file" accept=".pdf,.docx,.txt" required/>
            </label>
            <button className={button} disabled={busy}>Prześlij plik</button>
          </form>
          <AttachRecords organizationId={organizationId} investmentId={investmentId} onAttached={() => setRevision(value => value + 1)}/>
        </Section>}
        <Finance key={report.revision} year={report.year} setYear={showYear} organizationId={organizationId} investmentId={investmentId}/>
        <Section title="Agenci">
          <div className="flex flex-wrap gap-2">
            <Link className={button} href={"/chat?" + new URLSearchParams({ organizationId, investmentId })}>General Agent</Link>
            <Link className={button} href={"/chat?" + new URLSearchParams({ organizationId, investmentId, focus: "finance" })}>Przygotuj pytanie dla Financial Agenta</Link>
          </div>
        </Section>
      </>}
    </div>
  </main>;
}

export default function InvestmentPage() {
  const { id, investmentId } = useParams();
  return <InvestmentPanel key={JSON.stringify([id, investmentId])} organizationId={id} investmentId={investmentId}/>;
}
