"use strict";

const { ImapFlow } = require("imapflow");
const { simpleParser } = require("mailparser");
const { alertId } = require("../../lib/mailAlertClassifier");
const { normalize } = require("./InvestmentContextService");
const { OrganizationError, OrganizationService } = require("./OrganizationService");
const { OrganizationInvestmentService } = require("./OrganizationInvestmentService");

const DAYS = 14;
const MAX_MESSAGES = 150;
const MAX_BYTES = 64 * 1024;
const empty = status => ({ status, items: [], lastAgreement: null });

// Separate from the shared office mailbox. Neither the browser nor an editable
// Integration can select a username, credential name, host, or company.
function profiles(env) {
  return [
    {
      email: "p.szmitkowski@dekonica.com",
      owner: env.DEKONICA_PERSONAL_MAIL_OWNER_USER_ID,
      company: env.DEKONICA_PERSONAL_MAIL_ORGANIZATION_ID,
      host: env.DEKONICA_PERSONAL_MAIL_IMAP_HOST,
      password: env.DEKONICA_PERSONAL_MAIL_PASSWORD,
      enabled: env.DEKONICA_PERSONAL_MAIL_ENABLED === "true",
      read: true
    },
    {
      email: "p.szmitkowski@deherus.com",
      owner: env.DEHERUS_PERSONAL_MAIL_OWNER_USER_ID,
      company: env.DEHERUS_PERSONAL_MAIL_ORGANIZATION_ID,
      host: env.DEHERUS_PERSONAL_MAIL_IMAP_HOST,
      password: env.DEHERUS_PERSONAL_MAIL_PASSWORD,
      enabled: env.DEHERUS_PERSONAL_MAIL_ENABLED === "true",
      read: false
    }
  ];
}

function missing(profile) {
  const absent = [];
  if (!profile.owner) absent.push("powiązania z kontem właściciela");
  if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.home\.pl$/i.test(profile.host || "")) {
    absent.push("zweryfikowanej nazwy serwera IMAP w domenie home.pl");
  }
  if (!profile.password) absent.push("dedykowanego poświadczenia IMAP w magazynie sekretów");
  if (!profile.enabled) absent.push("włączenia dostępu");
  return absent;
}

function mailError(error) {
  if (error?.authenticationFailed) return "HOME.PL odrzucił uwierzytelnienie IMAP.";
  if (["ENOTFOUND", "EAI_AGAIN"].includes(error?.code)) return "Nie znaleziono hosta IMAP w DNS.";
  if (["ETIMEDOUT", "ECONNREFUSED", "ECONNRESET"].includes(error?.code)) return "Brak połączenia z IMAP na porcie 993.";
  if (/CERT|TLS/.test(error?.code || "")) return "Nie udało się potwierdzić certyfikatu TLS serwera IMAP.";
  return "Nie udało się odczytać skrzynki HOME.PL w trybie tylko do odczytu.";
}

async function folder(client, path, since, now, inbox) {
  // ImapFlow uses EXAMINE and BODY.PEEK. Never set flags or persist attachments.
  const lock = await client.getMailboxLock(path, { readOnly: true });
  try {
    if (client.mailbox.readOnly !== true) throw new Error("Read-only mailbox required.");
    const validity = client.mailbox.uidValidity?.toString();
    if (inbox && !validity) throw new Error("Missing UIDVALIDITY.");
    const uids = await client.search({ since }, { uid: true });
    if (!Array.isArray(uids)) throw new Error("Missing search response.");
    const rows = [];
    let partial = uids.length > MAX_MESSAGES;
    if (uids.length) {
      const query = { envelope: true, internalDate: true, uid: true };
      if (inbox) Object.assign(query, { flags: true, source: { start: 0, maxLength: MAX_BYTES } });
      for await (const row of client.fetch(uids.slice(-MAX_MESSAGES), query, { uid: true })) {
        const date = row.internalDate;
        if (!(date instanceof Date) || !Number.isFinite(date.getTime()) || date < since || date > now) continue;
        if (!inbox) {
          if (row.envelope?.inReplyTo) rows.push(row.envelope.inReplyTo);
          continue;
        }
        if (!row.uid || row.flags?.has("\\Deleted")) continue;
        const subject = String(row.envelope?.subject || "").trim().slice(0, 240);
        let preview = "";
        try {
          if (!row.source || row.source.length >= MAX_BYTES) partial = true;
          if (row.source) {
            const parsed = await simpleParser(row.source, { skipTextToHtml: true, skipImageLinks: true });
            preview = String(parsed.text || "").split(/^(?:>|On .+ wrote:|W dniu .+ pisze:|-+\s*(?:Original Message|Wiadomość oryginalna))/im)[0]
              .replace(/\s+/g, " ").trim().slice(0, 600);
          }
        } catch { partial = true; }
        rows.push({
          subject, preview, from: String(row.envelope?.from?.[0]?.address || "").slice(0, 254),
          date: date.toISOString(), uid: row.uid, uidValidity: validity,
          messageId: row.envelope?.messageId, answered: row.flags?.has("\\Answered")
        });
      }
    }
    return { rows, partial };
  } finally { lock.release(); }
}

// A message date, invoice date, relative phrase, or ambiguous list of dates is
// insufficient to set a task deadline.
function deadline(text) {
  const dates = text.match(/\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.\d{4})\b/g);
  if (dates?.length !== 1) return null;
  const before = normalize(text.slice(0, text.indexOf(dates[0])));
  if (!/(?:^| )(?:do|termin(?: realizacji| odpowiedzi| skladania ofert)?|najpozniej do)$/.test(before) ||
      /(?:^| )(nie|bez|odwolany|poprzedni|stary|anulowany) (?:\w+ ){0,3}\w+$/.test(before)) return null;
  const iso = dates[0].includes(".")
    ? dates[0].split(".").reverse().map(x => x.padStart(2, "0")).join("-") : dates[0];
  const value = new Date(iso + "T12:00:00Z");
  return Number.isFinite(value.getTime()) && value.toISOString().startsWith(iso) ? iso : null;
}

function matchesProject(name, text) {
  const project = normalize(name);
  if (project.length < 3) return false;
  const hay = " " + normalize(text) + " ";
  const mielno = / (mielno|mielna|mielnie) /.test(hay);
  const zgorzelec = / (zgorzelec|zgorzelca|zgorzelcu) /.test(hay);
  if (mielno && zgorzelec) return false;
  if (project === "mielno") return mielno;
  if (project === "zgorzelec") return zgorzelec;
  return hay.includes(" " + project + " ");
}

function summarize({ inbox, sent, project, scope }) {
  const items = [];
  let lastAgreement = null;
  const replies = new Set(sent?.rows);
  for (const row of inbox.rows.sort((a, b) => b.date.localeCompare(a.date))) {
    const { subject, preview, from, date, uid, uidValidity, messageId, answered } = row;
    const text = subject + " " + preview;
    if (!matchesProject(project, text)) continue;
    const id = alertId(scope, { uid, uidValidity }).slice("mailalert-".length);
    const href = "#mail-" + id;
    const categories = [];
    const agreement = [preview, subject].flatMap(part => part.split(/(?<=[.!?])\s+/))
      .find(line => !line.includes("?") && /\b(ustalilismy|uzgodnilismy|potwierdzam|potwierdzamy|akceptujemy|zatwierdzam|ustalono)\b/.test(normalize(line)) &&
        !/\b(nie|jeszcze|warunkowo|jesli|czy|odwoluje)\b/.test(normalize(line)));
    if (agreement) {
      categories.push("Możliwe ustalenie");
      lastAgreement ||= { id, date, href, text: agreement.slice(0, 300) };
    }
    const normalized = normalize(text);
    if (/\b(zapytanie ofertowe|prosze o (oferte|wycene)|rfq|prosba o (oferte|wycene))\b/.test(normalized)) {
      categories.push("Zapytanie ofertowe");
    }
    const dueDate = deadline(text);
    if (dueDate || /\b(termin|najpozniej|deadline)\b/.test(normalized)) categories.push("Termin");
    if (sent && !sent.partial && messageId && !answered && !replies.has(messageId)) {
      categories.push("Brak wykrytej odpowiedzi");
    }
    items.push({ id, href, date, subject, from, preview, categories,
      draft: { title: ("Odpowiedz na mail „" + (subject || "bez tematu") + "”").slice(0, 180), dueDate } });
  }
  const notices = [];
  if (!items.length) notices.push("Brak wiadomości z nazwą tego projektu w ostatnich 14 dniach.");
  else if (!lastAgreement) notices.push("Brak jednoznacznego ustalenia w przejrzanych fragmentach wiadomości.");
  if (inbox.partial) notices.push("Wynik częściowy. Analiza obejmuje do 150 ostatnich maili i ich początkowe fragmenty.");
  if (!sent || sent.partial) notices.push("Brak pełnego dostępu do wysłanych. Nie oceniono odpowiedzi.");
  else notices.push("Odpowiedzi rozpoznawane po znaczniku IMAP i nagłówku In-Reply-To w wysłanych.");
  return { status: notices.join(" "), items, lastAgreement };
}

async function authorizedProject({ db, userId, organizationId, investmentId }) {
  if (![userId, organizationId, investmentId].every(value => typeof value === "string" && value.trim())) {
    throw new OrganizationError("Brak dostępu do projektu.", 403);
  }
  const { investment, canManage } = await new OrganizationInvestmentService({ db })
    .requireInvestment(userId, organizationId, investmentId);
  if (!canManage) return null;
  const member = await new OrganizationService({ db }).membership(userId, organizationId);
  return member.role === "OWNER" ? investment : null;
}

async function readMail(context, { env = process.env, Client = ImapFlow, now = new Date() } = {}) {
  const project = await authorizedProject(context);
  const denied = empty("Prywatna poczta dostępna wyłącznie dla powiązanego właściciela skrzynki.");
  if (!project) return denied;
  const { userId, organizationId, investmentId } = context;
  const linked = profiles(env).filter(p => p.company === organizationId);
  if (!linked.length) return empty("HOME.PL — brak powiązania prywatnej skrzynki z identyfikatorem tej spółki. Połączenie wymaga wskazania właściciela, hosta IMAP i osobnego poświadczenia na serwerze.");
  if (linked.length !== 1 || (linked[0].owner && linked[0].owner !== userId)) return denied;
  const profile = linked[0];
  const absent = missing(profile);
  if (absent.length) return empty("HOME.PL — brak " + absent.join(", ") + ".");
  const client = new Client({
    host: profile.host, port: 993, secure: true, tls: { servername: profile.host, rejectUnauthorized: true },
    auth: { user: profile.email, pass: profile.password }, logger: false, disableAutoIdle: true,
    connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 15000
  });
  client.on("error", () => {}); // Never log IMAP exceptions, including raw server responses.
  let result;
  try {
    await client.connect();
    if (!profile.read) {
      result = empty("Dostęp IMAP do skrzynki Deherus potwierdzony. Analiza wiadomości obejmuje tylko Dekonikę.");
    } else {
      const since = new Date(now.getTime() - DAYS * 86400000);
      const inbox = await folder(client, "INBOX", since, now, true);
      let sent = null;
      try {
        const path = (await client.list()).find(item => item.specialUse === "\\Sent")?.path;
        if (path) sent = await folder(client, path, since, now, false);
      } catch { /* Do not infer missing replies from an inaccessible Sent folder. */ }
      result = summarize({ inbox, sent, project: project.name, scope: JSON.stringify([userId, organizationId, investmentId, profile.email]) });
    }
  } catch (error) {
    return empty(mailError(error));
  } finally {
    await client.logout().catch(() => {});
  }
  if (result.items.length) {
    const saved = await context.db.task.findMany({
      where: {
        userId, investmentId, investmentScoped: true, source: "COMPANY",
        metadata: { path: ["organizationId"], equals: organizationId },
        id: { in: result.items.map(item => "mail-" + item.id) }
      },
      select: { id: true }
    });
    const ids = new Set(saved.map(row => row.id));
    for (const item of result.items) {
      if (ids.has("mail-" + item.id)) item.taskId = "mail-" + item.id;
    }
  }
  // The IMAP round-trip can outlast an authorization or project rename.
  if ((await authorizedProject(context))?.name !== project.name) return denied;
  return result;
}

async function approveMailTask(context, input, options) {
  const { db, userId, organizationId, investmentId } = context;
  const title = typeof input?.title === "string" ? input.title.trim() : "";
  if (title.length < 3 || title.length > 180 || title.includes("\0") ||
      typeof input?.mailId !== "string" || !/^[a-f0-9]{50}$/.test(input.mailId)) {
    throw new OrganizationError("Wybierz wiadomość i podaj tytuł o długości 3–180 znaków.");
  }
  const source = (await readMail(context, options)).items.find(item => item.id === input.mailId);
  if (!source) throw new OrganizationError("Brak dostępu do źródła w ostatnich 14 dniach. Odśwież pocztę.", 409);
  const dueDate = source.draft.dueDate ? new Date(source.draft.dueDate + "T12:00:00Z") : null;
  const id = "mail-" + source.id;
  const url = "/company/" + encodeURIComponent(organizationId) + "/investments/" + encodeURIComponent(investmentId) + source.href;
  // Only the approved title, deadline and opaque source link reach the shared project.
  return db.task.upsert({
    where: { id }, update: {},
    create: {
      id, title, userId, investmentId, investmentScoped: true, source: "COMPANY", tags: ["COMPANY", "MAIL"],
      dueDate, description: "Źródło prywatne (e-mail) " + url,
      metadata: { organizationId, createdBy: userId, mailHref: source.href, mailDate: source.date }
    },
    select: { id: true, title: true, dueDate: true }
  });
}

module.exports = { readMail, approveMailTask };
