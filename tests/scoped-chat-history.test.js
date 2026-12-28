"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { MESSAGE_LIMIT, THREAD_LIMIT, parseScope, isScopedThread, listScopedThreads } =
    require("../api/services/ScopedChatHistory");

const thread = metadata => [
    { role: "user", metadata },
    { role: "assistant", metadata }
];
const company = parseScope("company", "fixture-a");
const personal = parseScope("personal");

test("scoped history rejects contradictory and malformed scope choices", () => {
    assert.deepEqual(personal, { kind: "personal", organizationId: null });
    assert.deepEqual(company, { kind: "company", organizationId: "fixture-a" });
    for (const [kind, org] of [["personal", "fixture-a"], ["company", undefined],
        ["company", ["fixture-a", "fixture-b"]], ["company", ""], ["combined", undefined]]) {
        assert.throws(() => parseScope(kind, org), { status: 400 });
    }
});

test("only threads whose every turn has a proven scope are visible", () => {
    assert.equal(isScopedThread(thread({ organizationId: "fixture-a" }), company), true);
    assert.equal(isScopedThread(thread({ organizationId: "fixture-a", workspaceScope: "personal" }), company), false);
    assert.equal(isScopedThread(thread({ workspaceScope: "personal" }), personal), true);
    for (const scope of [personal, company]) {
        assert.equal(isScopedThread(thread(null), scope), false);
        assert.equal(isScopedThread([], scope), false);
        assert.equal(isScopedThread(thread({ organizationId: "fixture-b" }), scope), false);
        assert.equal(isScopedThread(thread({ workspaceScope: "personal", organizationId: "fixture-b" }), scope), false);
    }
    const mixed = [...thread({ organizationId: "fixture-a" }), ...thread({ workspaceScope: "personal" })];
    assert.equal(isScopedThread(mixed, company), false);
    assert.equal(isScopedThread(mixed, personal), false);
    assert.equal(isScopedThread(Array.from({ length: MESSAGE_LIMIT + 1 },
        () => ({ role: "user", metadata: { organizationId: "fixture-a" } })), company), false);
});

test("company authorization is required before trying to list any threads", async () => {
    const db = { chatConversation: { findMany() { assert.fail("History queried before authorization"); } } };
    await assert.rejects(listScopedThreads({
        db, userId: "fixture-user", scope: company,
        requireMember: async (account, org) => {
            assert.equal(account, "fixture-user");
            assert.equal(org, "fixture-a");
            throw Object.assign(new Error("not a member"), { status: 403 });
        }
    }), { status: 403 });
});

test("list is account-bound, does not select message content, and returns no hidden titles", async () => {
    let checked = false;
    const db = { chatConversation: { async findMany(query) {
        assert.equal(checked, true);
        assert.deepEqual(query.where, { userId: "fixture-user", channel: "WEB", archivedAt: null });
        assert.equal(query.take, THREAD_LIMIT + 1);
        assert.deepEqual(query.select.messages.select, { metadata: true, role: true });
        return [
            { id: "a", title: "Firma A", lastMessageAt: 1, messages: thread({ organizationId: "fixture-a" }) },
            { id: "b", title: "Firma B", lastMessageAt: 1, messages: thread({ organizationId: "fixture-b" }) },
            { id: "p", title: "Osobiste", lastMessageAt: 1, messages: thread({ workspaceScope: "personal" }) },
            { id: "l", title: "Starszy bez metadanych", lastMessageAt: 1, messages: thread(null) }
        ];
    } } };
    const results = await listScopedThreads({
        db, userId: "fixture-user", scope: company,
        requireMember: async () => { checked = true; }
    });
    assert.deepEqual(results, { scope: company, limited: false,
        conversations: [{ id: "a", title: "Firma A", lastMessageAt: 1 }] });
    const privateResults = await listScopedThreads({
        db, userId: "fixture-user", scope: personal,
        requireMember: () => assert.fail("personal list must not request organization membership")
    });
    assert.deepEqual(privateResults.conversations.map(row => row.id), ["p"]);
});

test("an explicit private message never discovers company context, delegates or reads account-wide memory", async () => {
    const Module = require("node:module");
    const writes = [], prompts = [];
    let prior = [
        { role: "user", metadata: { workspaceScope: "personal" }, content: "Fikcyjna prywatna notatka" },
        { role: "assistant", metadata: { workspaceScope: "personal" }, content: "Prywatna odpowiedź" }
    ];
    const notAllowed = () => assert.fail("Unexpected account or company lookup in private mode");
    const replacements = {
        "../../lib/prisma": {
            async $transaction(body, options) {
                assert.equal(options.isolationLevel, "ReadCommitted");
                return body(this);
            },
            async $queryRaw(parts, ...values) {
                const sql = parts.join("?");
                assert.equal(values[0], "c");
                if (sql.includes("FOR UPDATE")) return [{ id: "c", channel: "WEB", archivedAt: null }];
                if (sql.includes("SELECT DISTINCT")) return [{ kind: "personal", org: null }];
                if (sql.includes("SELECT \"role\"")) return prior.map(row => ({
                    role: row.role, org: row.metadata?.organizationId ?? null,
                    kind: row.metadata?.workspaceScope ?? null
                }));
                assert.fail("Unexpected scope SQL");
            },
            chatConversation: {
                findFirst: async ({ where }) => {
                    assert.deepEqual(where, { id: "c", userId: "u", channel: "WEB", archivedAt: null });
                    return { id: "c" };
                },
                update: async () => null
            },
            chatMessage: {
                findMany: async query => {
                    assert.equal(query.where.conversationId, "c");
                    return prior;
                },
                create: async ({ data }) => {
                    writes.push(data);
                    return { id: "message-" + writes.length, ...data };
                }
            },
            history: { findMany: notAllowed }
        },
        "../../core/ai/AIEngine": class {
            ask({ user }) { prompts.push(user); return "Odpowiedź testowa"; }
            extractMemories() { notAllowed(); }
        },
        "./TaskService": { list: notAllowed },
        "./MemoryService": { list: notAllowed, rememberInstruction: notAllowed },
        "./SettingsService": { get: async () => ({ historyEnabled: true, memoryEnabled: true, executiveMode: true }) },
        "./WhatsAppRoutineReply": {},
        "./GeneralAgentService": class { handleTurn() { notAllowed(); } },
        "./OrganizationService": { OrganizationService: class { companies() { notAllowed(); } membership() { notAllowed(); } } },
        "./InvestmentContextService": { normalize: value => value }
    };
    const originalLoad = Module._load;
    Module._load = function (request, parent, isMain) {
        if (parent?.filename?.endsWith("/api/services/ChatService.js") &&
            Object.hasOwn(replacements, request)) return replacements[request];
        return originalLoad.call(this, request, parent, isMain);
    };
    let chat;
    try { chat = require("../api/services/ChatService"); }
    finally { Module._load = originalLoad; }
    const result = await chat.chat("u", "Czy są faktury spółki Dekonica?", "c", { explicitPersonal: true });
    assert.equal(result.message.metadata.workspaceScope, "personal");
    assert.equal(result.message.metadata.organizationId, null);
    assert.deepEqual(writes.map(item => item.metadata.workspaceScope), ["personal", "personal"]);
    assert.match(prompts[0], /Fikcyjna prywatna notatka/);
    assert.match(prompts[0], /Nie masz dostępu do danych firm/);
    prior = [...prior, ...thread({ organizationId: "fixture-a" })];
    await assert.rejects(chat.chat("u", "Czy są faktury?", "c", { explicitPersonal: true }),
        { code: "CHAT_CONVERSATION_NOT_FOUND" });
    assert.equal(writes.length, 2);
    assert.equal(prompts.length, 1);
});
