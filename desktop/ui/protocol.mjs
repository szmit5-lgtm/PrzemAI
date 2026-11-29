export function safeId(id) {
    return typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id);
}

export function readThread(payload) {
    const thread = payload?.conversation;
    if (!safeId(thread?.id) || !Array.isArray(thread.messages)) throw Error("INVALID_RESPONSE");
    const messages = thread.messages.filter(message =>
        ["assistant", "user"].includes(message?.role) && typeof message.content === "string");
    const scope = messages.filter(message => message.role === "user").at(-1)?.metadata?.organizationId;
    return { id: thread.id, organizationId: safeId(scope) ? scope : null, messages };
}

export function readHistory(payload) {
    if (!Array.isArray(payload?.conversations)) throw Error("INVALID_RESPONSE");
    return payload.conversations.filter(row => safeId(row?.id) && typeof row.title === "string");
}

export function messagePayload(message, thread, requestId) {
    const content = message.trim();
    if (!content || content.length > 12000 || !safeId(requestId)) throw Error("INVALID_MESSAGE");
    return { message: content, requestId,
        conversationId: thread?.id ?? null, organizationId: thread?.organizationId ?? null };
}
