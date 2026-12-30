"use client";

import { useEffect, useState } from "react";
import { listRecentCompanyWhatsApp } from "@/lib/api";
import { filterWhatsAppHistory, normalizeContactNumber, WHATSAPP_BATCH_SIZE } from "@/lib/whatsappHistory.mjs";

function localTime(value) {
    if (!value) return "Brak czasu";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Brak czasu" : date.toLocaleString("pl-PL", {timeZone:"Europe/Warsaw"});
}

export default function CompanyTodayWhatsApp({ organizationId, heading = "Dzisiaj" }) {
    const [opened, setOpened] = useState(false);
    const [revision, setRevision] = useState(0);
    const [result, setResult] = useState(null);
    const [contact, setContact] = useState(null);
    const [phone, setPhone] = useState("");
    const [query, setQuery] = useState("");
    const [validation, setValidation] = useState("");

    useEffect(() => {
        if (!opened) return;
        const controller = new AbortController();
        listRecentCompanyWhatsApp(organizationId, { signal: controller.signal, contact }).then(
            (messages) => {
                if (!controller.signal.aborted) setResult({ organizationId, revision, contact, messages, checkedAt: Date.now() });
            },
            (error) => {
                if (!controller.signal.aborted) setResult({ organizationId, revision, contact, error: error.status });
            }
        );
        return () => controller.abort();
    }, [opened, organizationId, revision, contact]);

    const current = opened && result?.organizationId === organizationId && result?.revision === revision &&
        result?.contact === contact ? result : null;
    const loading = opened && !current;
    const error = current && !current.messages;
    const messages = current?.messages;
    const visible = messages ? filterWhatsAppHistory(messages, query) : [];
    function showContact(number) {
        const normalized = normalizeContactNumber(number);
        if (!normalized) { setValidation("Podaj numer z kodem kraju, np. +48… (6–20 cyfr)."); return; }
        setValidation(""); setPhone(normalized); setQuery(""); setResult(null);
        setContact(normalized); setRevision(value => value + 1);
    }
    function showAll() {
        setContact(null); setPhone(""); setQuery(""); setValidation(""); setResult(null);
        setRevision(value => value + 1);
    }

    return (
        <section aria-label={heading === "Dzisiaj" ? "Dzisiaj w firmie" : heading} className="mt-5 min-w-0 rounded-2xl border border-white/10 bg-white/5 p-4 sm:p-5">
            <h2 className="text-lg font-bold">{heading}</h2>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="font-semibold">WhatsApp firmowy</h3>
                    <p className="text-sm text-slate-400">Do {WHATSAPP_BATCH_SIZE} najnowszych zapisanych wiadomości firmy lub wybranego kontaktu. Tylko podgląd.</p>
                </div>
                {!opened ? (
                    <button type="button" className="min-h-11 rounded-xl border border-white/20 px-3 text-sm"
                        onClick={() => setOpened(true)}>Pokaż wiadomości</button>
                ) : (
                    <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={loading} className="min-h-11 rounded-xl border border-white/20 px-3 text-sm disabled:opacity-50"
                            onClick={() => {setResult(null); setRevision((value) => value + 1);}}>Odśwież</button>
                        <button type="button" className="min-h-11 rounded-xl border border-white/20 px-3 text-sm"
                            onClick={() => { setOpened(false); showAll(); }}>Ukryj</button>
                    </div>
                )}
            </div>
            {opened && (
                <div className="mt-3 space-y-3">
                    <form onSubmit={event => {event.preventDefault(); showContact(phone);}} className="flex flex-wrap items-end gap-2">
                        <label className="min-w-[140px] flex-1 text-xs text-slate-300">Numer rozmówcy (z kodem kraju)
                            <input type="tel" value={phone} maxLength={80} onChange={event => {setPhone(event.target.value); setValidation("");}}
                                placeholder="+48…" className="mt-1 block min-h-11 w-full rounded-xl border border-white/20 bg-black/20 px-3 text-sm text-white"/>
                        </label>
                        <button type="submit" className="min-h-11 rounded-xl border border-emerald-300/40 bg-emerald-900/40 px-3 text-sm font-semibold">Pokaż rozmowę</button>
                        {contact && <button type="button" onClick={showAll} className="min-h-11 rounded-xl border border-white/20 px-3 text-sm">Wszystkie kontakty</button>}
                    </form>
                    {validation && <p role="alert" className="text-sm text-amber-100">{validation}</p>}
                    <p className="text-sm font-semibold">{contact ? "Rozmowa z +" + contact : "Wszystkie kontakty"}</p>
                    <label className="block text-xs text-slate-300">Szukaj w pobranych wiadomościach
                        <input type="search" value={query} maxLength={200} onChange={event => setQuery(event.target.value)}
                            placeholder="Treść lub numer telefonu" className="mt-1 block min-h-11 w-full rounded-xl border border-white/20 bg-black/20 px-3 text-sm text-white"/>
                    </label>
                </div>
            )}
            {loading && <p role="status" className="mt-3 text-sm text-slate-400">Wczytuję wiadomości…</p>}
            {error && <p role="alert" className="mt-3 text-sm text-amber-100">{current.error === 403 ?
                "Nie masz dostępu do skrzynki tej firmy." : "Nie udało się odczytać wiadomości. Spróbuj odświeżyć."}</p>}
            {messages && (
                <div className="mt-3">
                    <p className="text-xs text-slate-400">Sprawdzono: {localTime(current.checkedAt)} · Wyniki: {visible.length} z {messages.length} pobranych</p>
                    {messages.length === WHATSAPP_BATCH_SIZE && <p className="mt-2 text-xs text-amber-100">Pobrano maksymalną partię. Starsze wiadomości mogą istnieć; wyszukiwanie obejmuje tylko tę partię.{!contact && " Wybierz numer rozmówcy, aby pobrać jego historię."}</p>}
                    {!messages.length ? <p className="mt-2 text-sm">Brak zapisanych wiadomości w tym zakresie.</p> :
                        !visible.length ? <p className="mt-2 text-sm">Brak wyników w pobranej partii.</p> : (
                        <ul aria-label="Wiadomości WhatsApp" className="mt-2 max-h-[34rem] space-y-2 overflow-y-auto overscroll-contain pr-1">
                            {visible.map((message) => (
                                <li key={message.id} className="min-w-0 rounded-xl border border-white/10 p-3">
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                                        {message.contactWaId && normalizeContactNumber(message.contactWaId) && !contact ?
                                            <button type="button" className="min-h-10 rounded-lg border border-white/10 px-2 text-sky-100 hover:underline"
                                                onClick={() => showContact(message.contactWaId)} aria-label={"Pokaż rozmowę z +" + message.contactWaId}>
                                                <bdi>{ "+" + message.contactWaId}</bdi>
                                            </button> : <bdi>{message.contactWaId ? "+" + message.contactWaId : "Nieznany kontakt"}</bdi>}
                                        <span>{message.direction === "INBOUND" ? "Odebrana" :
                                            message.direction === "OUTBOUND" ? "Wysłana" : "Wiadomość"}</span>
                                        <time>{localTime(message.receivedAt)}</time>
                                    </div>
                                    <p dir="auto" className="mt-1 whitespace-pre-wrap break-words text-sm">
                                        {message.text || (message.messageType === "text" ? "Brak treści" : "Wiadomość bez tekstu")}
                                    </p>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </section>
    );
}
