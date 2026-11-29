"use client";

import { useState } from "react";
import { getWhatsAppRoutineReplies, setWhatsAppRoutineReplies } from "@/lib/api";

export default function WhatsAppRoutineReplies({ organizationId }) {
    const [contact, setContact] = useState("");
    const [conversation, setConversation] = useState("");
    const [status, setStatus] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function run(action) {
        const contactWaId = contact.trim();
        setBusy(true);
        setError("");
        try {
            if (action !== "read")
                await setWhatsAppRoutineReplies(organizationId, contactWaId, action === "enable", conversation.trim());
            const result = await getWhatsAppRoutineReplies(organizationId, contactWaId);
            setStatus(result);
            setConversation(result.conversationId || "");
        } catch (err) {
            setStatus(null);
            setError(err.status === 403
                ? "Sprawdź, czy numer jest powiązany z Twoim kontem WhatsApp w tej firmie."
                : "Nie udało się sprawdzić lub zapisać zgody.");
        } finally {
            setBusy(false);
        }
    }

    return (
        <details className="mt-5 rounded-2xl border border-white/10 bg-[#111c35] p-4">
            <summary className="cursor-pointer font-semibold">Automatyczne odpowiedzi WhatsApp</summary>
            <form className="mt-4 grid max-w-lg gap-3" onSubmit={event => { event.preventDefault(); void run("read"); }}>
                <label className="grid gap-1 text-sm">
                    Twój powiązany numer WhatsApp (z prefiksem kraju, bez „+”)
                    <input value={contact} onChange={event => {
                        setContact(event.target.value);
                        setStatus(null);
                        setConversation("");
                        setError("");
                    }} inputMode="numeric" disabled={busy} autoComplete="off"
                    className="rounded-lg border border-white/20 bg-[#080e20] px-3 py-2"/>
                </label>
                <button disabled={busy || !/^\d{6,20}$/.test(contact.trim())}
                    className="w-fit rounded-lg border border-white/20 px-3 py-2 disabled:opacity-50">Sprawdź zgodę</button>
                {status && <>
                    <p role="status" className="text-sm text-slate-300">
                        {status.enabled ? "Zgoda aktywna do " + new Date(status.expiresAt).toLocaleString("pl-PL") : "Brak aktywnej zgody."}
                        {!status.available && " Automatyczna wysyłka jest globalnie wyłączona."}
                    </p>
                    <label className="grid gap-1 text-sm">
                        Identyfikator wspólnego wątku WWW (opcjonalnie)
                        <input value={conversation} onChange={event => setConversation(event.target.value)} disabled={busy || !status.available}
                            maxLength={128} className="rounded-lg border border-white/20 bg-[#080e20] px-3 py-2"/>
                    </label>
                    <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={busy || !status.available} onClick={() => run("enable")}
                            className="rounded-lg bg-violet-500 px-3 py-2 disabled:opacity-50">Udziel zgody na 7 dni</button>
                        <button type="button" disabled={busy || !status.enabled} onClick={() => run("disable")}
                            className="rounded-lg border border-white/20 px-3 py-2 disabled:opacity-50">Cofnij zgodę</button>
                    </div>
                </>}
                {error && <p role="alert" className="text-sm text-rose-200">{error}</p>}
            </form>
        </details>
    );
}
