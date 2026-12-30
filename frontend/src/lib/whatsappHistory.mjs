export const WHATSAPP_BATCH_SIZE = 100;
export function normalizeContactNumber(value) {
    if (typeof value !== "string" || value.length > 80 || !/^\+?[\d\s()-]*$/.test(value.trim())) return null;
    const digits = value.replace(/\D/g, "");
    return /^\d{6,20}$/.test(digits) ? digits : null;
}
function normalizeSearch(value) {
    return String(value || "").toLowerCase().replace(/ł/g,"l")
        .normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim();
}
export function filterWhatsAppHistory(messages, query) {
    const term = normalizeSearch(query);
    if (!term) return messages;
    const digits = normalizeContactNumber(query);
    return messages.filter(message =>
        normalizeSearch(message.text).includes(term) ||
        normalizeSearch(message.contactWaId).includes(term) ||
        (digits !== null && typeof message.contactWaId === "string" && message.contactWaId.includes(digits)));
}
