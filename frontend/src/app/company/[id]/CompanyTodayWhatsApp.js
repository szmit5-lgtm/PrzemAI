"use client";

import { useEffect, useState } from "react";
import { listRecentCompanyWhatsApp } from "@/lib/api";

function localTime(value) {
    if (!value) return "Brak czasu";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Brak czasu" : date.toLocaleString("pl-PL");
}

export default function CompanyTodayWhatsApp({ organizationId, heading = "Dzisiaj" }) {
    const [opened, setOpened] = useState(false);
    const [revision, setRevision] = useState(0);
    const [result, setResult] = useState(null);

    useEffect(() => {
        if (!opened) return;
        const controller = new AbortController();
        listRecentCompanyWhatsApp(organizationId, { signal: controller.signal }).then(
            (messages) => {
                if (!controller.signal.aborted) setResult({ organizationId, revision, messages, checkedAt: Date.now() });
            },
            (error) => {
                if (!controller.signal.aborted) setResult({ organizationId, revision, error: error.status });
            }
        );
        return () => controller.abort();
    }, [opened, organizationId, revision]);

    const current = opened && result?.organizationId === organizationId && result?.revision === revision ? result : null;
    const loading = opened && !current;
    const error = current && !current.messages;
    const messages = current?.messages;

    return (
        <section aria-label={heading === "Dzisiaj" ? "Dzisiaj w firmie" : heading} className="mt-5 min-w-0 rounded-2xl border border-white/10 bg-white/5 p-4 sm:p-5">
            <h2 className="text-lg font-bold">{heading}</h2>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="font-semibold">WhatsApp firmowy</h3>
                    <p className="text-sm text-slate-400">Ostatnie 25 zapisanych wiadomości tej firmy. Tylko podgląd.</p>
                </div>
                {!opened ? (
                    <button type="button" className="min-h-11 rounded-xl border border-white/20 px-3 text-sm"
                        onClick={() => setOpened(true)}>Pokaż wiadomości</button>
                ) : (
                    <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={loading} className="min-h-11 rounded-xl border border-white/20 px-3 text-sm disabled:opacity-50"
                            onClick={() => setRevision((value) => value + 1)}>Odśwież</button>
                        <button type="button" className="min-h-11 rounded-xl border border-white/20 px-3 text-sm"
                            onClick={() => { setOpened(false); setResult(null); }}>Ukryj</button>
                    </div>
                )}
            </div>
            {loading && <p role="status" className="mt-3 text-sm text-slate-400">Wczytuję wiadomości…</p>}
            {error && <p role="alert" className="mt-3 text-sm text-amber-100">{current.error === 403 ?
                "Nie masz dostępu do skrzynki tej firmy." : "Nie udało się odczytać wiadomości. Spróbuj odświeżyć."}</p>}
            {messages && (
                <div className="mt-3">
                    <p className="text-xs text-slate-400">Sprawdzono: {localTime(current.checkedAt)}</p>
                    {messages.length === 0 ? <p className="mt-2 text-sm">Brak zapisanych wiadomości.</p> : (
                        <ul aria-label="Ostatnie wiadomości WhatsApp" className="mt-2 space-y-2">
                            {messages.map((message) => (
                                <li key={message.id} className="min-w-0 rounded-xl border border-white/10 p-3">
                                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-400">
                                        <bdi>{message.contactWaId ? "+" + message.contactWaId : "Nieznany kontakt"}</bdi>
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
