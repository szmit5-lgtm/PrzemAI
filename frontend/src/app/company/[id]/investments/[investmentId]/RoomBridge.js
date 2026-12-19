"use client";

import { useEffect, useState } from "react";
import { createRoomTelegramLinkCode, createWhatsAppLinkCode, revokeRoomTelegramLinks } from "@/lib/api";

const button = "min-h-11 rounded-xl border border-sky-300/30 px-3 py-2 text-sm font-semibold text-sky-100 disabled:opacity-50";

function CopyCommand({ text }) {
  const [notice, setNotice] = useState("");
  return <div className="space-y-2 rounded-xl bg-black/20 p-3">
    <code className="block select-all break-all text-slate-100">{text}</code>
    <button className={button} type="button" onClick={async () => {
      try {
        await navigator.clipboard.writeText(text);
        setNotice("Skopiowano");
      } catch {
        setNotice("Zaznacz i skopiuj tekst ręcznie.");
      }
    }}>Kopiuj</button>
    <span className="ml-2" role="status">{notice}</span>
  </div>;
}

export default function RoomBridge({ organizationId, investmentId }) {
  const [link, setLink] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [revoked, setRevoked] = useState(false);
  useEffect(() => {
    if (!link) return;
    const timer = setTimeout(() => setLink(null), Math.max(0, Date.parse(link.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [link]);

  async function revoke() {
    if (loading || !window.confirm("Unieważnić Twoje kody i połączenia Telegram utworzone tutaj? Połączenie ogólne bota pozostanie aktywne.")) return;
    setLoading(true);
    setError("");
    try {
      await revokeRoomTelegramLinks(organizationId, investmentId);
      setLink(null);
      setRevoked(true);
    } catch (e) {
      setError(e.message || "Nie udało się odłączyć Telegrama.");
    } finally {
      setLoading(false);
    }
  }

  async function generate(provider) {
    if (loading) return;
    setLoading(true);
    setRevoked(false);
    setLink(null);
    setError("");
    try {
      const result = provider === "Telegram"
        ? await createRoomTelegramLinkCode(organizationId, investmentId)
        : await createWhatsAppLinkCode(organizationId);
      if (!result?.data?.text || !(Date.parse(result.data.expiresAt) > Date.now())) throw Error();
      setLink({ ...result.data, provider });
    } catch (e) {
      setError(provider === "WhatsApp" && e.status === 403
        ? "Brak uprawnień lub numeru WhatsApp przypisanego do tej firmy."
        : e.message || "Nie udało się przygotować kodu powiązania.");
    } finally {
      setLoading(false);
    }
  }

  return <details className="rounded-2xl border border-white/10 bg-slate-950/60 p-4 text-sm leading-6 text-slate-300">
    <summary className="cursor-pointer font-semibold text-slate-100">Telegram i WhatsApp w projekcie</summary>
    <div className="mt-3 space-y-3">
      <p>Jeśli masz już połączone konto, przejdź do polecenia. Nowy kod Telegram daje dostęp do pisania w tym projekcie. WhatsApp łączy numer z Twoim kontem w tej firmie.</p>
      <div className="flex flex-wrap gap-2">
        {["Telegram", "WhatsApp"].map(name => <button key={name} type="button" className={button}
          disabled={loading} onClick={() => generate(name)}>Wygeneruj kod {name}</button>)}
      </div>
      <button type="button" className={button} disabled={loading} onClick={revoke}>Cofnij moje połączenia Telegram z tego projektu</button>
      {revoked && <p role="status">Unieważniono Twoje kody i połączenia Telegram utworzone w tym projekcie. Ogólne połączenie z botem pozostaje bez zmian.</p>}
      {error && <p role="alert" className="text-rose-200">{error}</p>}
      {link && <div className="space-y-2">
        <p>Wyślij kod tylko w prywatnym czacie z {link.provider === "Telegram" ? "botem PrzemAI" : "firmowym numerem WhatsApp PrzemAI"}. Nie udostępniaj go innym. Ważny do {new Date(link.expiresAt).toLocaleTimeString("pl-PL")}.</p>
        <CopyCommand key={link.text} text={link.text} />
        <button type="button" className={button} onClick={() => setLink(null)}>Ukryj kod</button>
      </div>}
      <p>W prywatnym czacie wpisz poniższe polecenie. Zachowaj identyfikator projektu. Znak „?” uruchamia podsumowanie, bez niego dodasz wpis dla zespołu.</p>
      <CopyCommand text={`/projekt ${investmentId} ?Ile nas kosztowała inwestycja, co ustaliliśmy ostatnio i co jest do decyzji?`} />
      <p>Polecenie i wynik sprawdzisz tutaj po odświeżeniu. PrzemAI nie odsyła odpowiedzi na te polecenia. Odbiór wymaga aktywnego połączenia z usługą.</p>
    </div>
  </details>;
}
