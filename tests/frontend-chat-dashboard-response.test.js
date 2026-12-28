"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");

async function loadParser() {
    const source = await fs.readFile(
        path.join(__dirname, "../frontend/src/lib/chatDashboardPayload.js"), "utf8"
    );
    return import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
}

const item = { id: "chat-1", title: "Nowa rozmowa", _count: { messages: 2 } };
const message = { id: "msg-1", role: "assistant", content: "Odpowiedź" };

test("chat list distinguishes verified empty list from invalid responses", async () => {
    const { parseChatListResponse } = await loadParser();
    assert.deepEqual(parseChatListResponse({ success: true, conversations: [] }), []);
    assert.deepEqual(parseChatListResponse({ success: true, conversations: [item] }), [item]);
    for (const response of [null, {}, { conversations: [] }, { success: false, conversations: [] },
        { success: "true", conversations: [] }, { success: true, conversations: null },
        { success: true, conversations: [null] },
        { success: true, conversations: [{ ...item, title: "" }] }]) {
        assert.throws(() => parseChatListResponse(response), /Nieprawidłowa odpowiedź listy rozmów/);
    }
});

test("chat details require the requested conversation and valid messages", async () => {
    const { parseChatDetailResponse } = await loadParser();
    const conversation = { id: "chat-1", messages: [message] };
    assert.deepEqual(parseChatDetailResponse({ success: true, conversation }, "chat-1"), conversation);
    assert.deepEqual(parseChatDetailResponse({ success: true, conversation: { id: "chat-1", messages: [] } }, "chat-1").messages, []);
    for (const response of [null, {}, { success: false, conversation },
        { success: true, conversation: null }, { success: true, conversation: { id: "chat-2", messages: [] } },
        { success: true, conversation: { id: "chat-1" } },
        { success: true, conversation: { id: "chat-1", messages: [null] } },
        { success: true, conversation: { id: "chat-1", messages: [{ ...message, content: null }] } }]) {
        assert.throws(() => parseChatDetailResponse(response, "chat-1"), /Nieprawidłowa odpowiedź zapisanej rozmowy/);
    }
});

test("chat send requires an acknowledged saved assistant response", async () => {
    const { parseChatSendResponse } = await loadParser();
    const response = { success: true, conversationId: "chat-1", answer: "Odpowiedź", message };
    assert.deepEqual(parseChatSendResponse(response), response);
    for (const bad of [null, {}, { ...response, success: false },
        { ...response, conversationId: "" }, { ...response, answer: "" },
        { ...response, message: null }, { ...response, message: { ...message, role: "user" } },
        { ...response, message: { ...message, content: "Inna" } }]) {
        assert.throws(() => parseChatSendResponse(bad), /Brak potwierdzenia odpowiedzi asystenta/);
    }
});

test("chat archive requires an explicit success acknowledgement", async () => {
    const { parseChatArchiveResponse } = await loadParser();
    assert.equal(parseChatArchiveResponse({ success: true }), true);
    for (const response of [null, {}, { success: false }, { success: "true" }]) {
        assert.throws(() => parseChatArchiveResponse(response), /Brak potwierdzenia archiwizacji rozmowy/);
    }
});

test("chat UI validates all responses and does not mistake load errors for empty history", async () => {
    const source = await fs.readFile(
        path.join(__dirname, "../frontend/src/app/chat/page.js"), "utf8"
    );
    assert.match(source, /parseChatListResponse\(response\)/);
    assert.match(source, /assertChatScope\(await getScopedChatHistory/);
    assert.match(source, /parseChatDetailResponse\(await getConversation\(id\),id\)/);
    assert.match(source, /parseScopedChatDetail\(await getScopedChatThread/);
    assert.match(source, /parseChatSendResponse\(await sendPersonalChatMessage/);
    assert.match(source, /parseChatSendResponse\(await sendChatMessage\(text,activeConversationId,selectedScope,requestId,explicitCompany\)\)/);
    assert.match(source, /sendChatAttachment\(attachment,text,activeConversationId,selectedScope,explicitCompany\)/);
    assert.match(source, /explicitCompany&&\(result.message.metadata\?\.organizationId!==selectedScope/);
    const api = await fs.readFile(path.join(__dirname, "../frontend/src/lib/api.js"), "utf8");
    assert.match(api, /explicitCompany && \{ workspaceScope: "company" \}/);
    assert.match(api, /if \(explicitCompany\) body\.set\("workspaceScope", "company"\)/);
    assert.match(source, /parseChatArchiveResponse\(await deleteConversation\(id\)\)/);
    assert.match(source, /!conversationsError&&conversations.length===0/);
    assert.match(source, /Nie udało się pobrać listy rozmów/);
});

test("scoped history refuses responses missing a matching explicit scope", async () => {
    const { assertChatScope } = await loadParser();
    const personal = { scope: { kind: "personal", organizationId: null } };
    const company = { scope: { kind: "company", organizationId: "a" } };
    assert.deepEqual(assertChatScope(personal, "personal", null), personal);
    assert.deepEqual(assertChatScope(company, "company", "a"), company);
    for (const response of [null, {}, { success: true, conversations: [] }, company]) {
        assert.throws(() => assertChatScope(response, "personal", null), /nie potwierdził/);
    }
    assert.throws(() => assertChatScope(company, "company", "b"), /nie potwierdził/);
});

test("an explicitly labelled scope still refuses any mismatched or redacted turn", async () => {
    const { parseScopedChatDetail } = await loadParser();
    const privateTurn = { id: "p", role: "user", content: "Fikcyjna notatka", metadata: { workspaceScope: "personal" } };
    const envelope = { success: true, scope: { kind: "personal", organizationId: null },
        conversation: { id: "chat-1", messages: [privateTurn] } };
    assert.deepEqual(parseScopedChatDetail(envelope, "chat-1", "personal", null).messages, [privateTurn]);
    const companyTurn = { ...privateTurn, metadata: {organizationId:"a"} };
    const companyEnvelope = { ...envelope, scope:{kind:"company",organizationId:"a"},
      conversation:{...envelope.conversation,messages:[companyTurn]} };
    assert.deepEqual(parseScopedChatDetail(companyEnvelope,"chat-1","company","a").messages,[companyTurn]);
    assert.throws(()=>parseScopedChatDetail({...companyEnvelope, conversation:{...companyEnvelope.conversation,
      messages:[{...companyTurn,metadata:{organizationId:"a",workspaceScope:"personal"}}]}},
      "chat-1","company","a"), /Nie potwierdzono zakresu/);
    for (const metadata of [{}, { organizationId: "acme", workspaceScope: "personal" }, { restricted: true }]) {
        const bad = { ...envelope, conversation: { ...envelope.conversation,
            messages: [privateTurn, { ...message, metadata }] } };
        assert.throws(() => parseScopedChatDetail(bad, "chat-1", "personal", null), /Nie potwierdzono zakresu/);
    }
});
