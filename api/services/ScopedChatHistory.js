"use strict";

const THREAD_LIMIT = 80;
const MESSAGE_LIMIT = 500;

function parseScope(kind, organizationId) {
    if (kind === "personal" && organizationId === undefined) {
        return { kind, organizationId: null };
    }
    if (kind === "company" && typeof organizationId === "string" &&
        /^[a-zA-Z0-9_-]{1,128}$/.test(organizationId)) {
        return { kind, organizationId };
    }
    throw Object.assign(new Error("Wybierz prawidłowy zakres rozmów."), { status: 400 });
}

function isScopedThread(messages, scope) {
    if (!Array.isArray(messages) || messages.length > MESSAGE_LIMIT ||
        !messages.some(message => message.role === "user")) return false;

    return messages.every(({ metadata }) => {
        if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return false;
        if (scope.kind === "company") return metadata.organizationId === scope.organizationId && metadata.workspaceScope !== "personal";
        // A missing company ID is not proof of personal scope: legacy untagged chat
        // could have used account-wide notes or been started in the generic interface.
        return metadata.workspaceScope === "personal" && metadata.organizationId == null;
    });
}

async function listScopedThreads({ db, userId, scope, requireMember }) {
    if (scope.kind === "company") await requireMember(userId, scope.organizationId);
    const candidates = await db.chatConversation.findMany({
        where: { userId, channel: "WEB", archivedAt: null },
        orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
        take: THREAD_LIMIT + 1,
        select: {
            id: true, title: true, lastMessageAt: true,
            messages: {
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                take: MESSAGE_LIMIT + 1, select: { metadata: true, role: true }
            }
        }
    });
    return {
        scope,
        limited: candidates.length > THREAD_LIMIT || candidates.some(row => row.messages.length > MESSAGE_LIMIT),
        conversations: candidates.slice(0, THREAD_LIMIT)
            .filter(row => isScopedThread(row.messages, scope))
            .map(({ id, title, lastMessageAt }) => ({ id, title, lastMessageAt }))
    };
}

module.exports = { MESSAGE_LIMIT, THREAD_LIMIT, parseScope, isScopedThread, listScopedThreads };
