import { test } from "node:test";
import assert from "node:assert/strict";
import { safeId, readThread, readHistory, messagePayload } from "../ui/protocol.mjs";

test("continues shared WEB history in the latest verified organization scope", () => {
    const thread = readThread({ conversation: { id: "web-thread", messages: [
        { role: "user", content: "Pytanie", metadata: { organizationId: "org-a" } },
        { role: "assistant", content: "Odpowiedź z WhatsApp", metadata: { sharedChannel: "WHATSAPP" } },
        { role: "user", content: "Kolejne pytanie", metadata: { organizationId: "org-a" } }
    ] } });
    assert.equal(thread.messages.length, 3);
    assert.deepEqual(messagePayload(" dalszy ciąg ", thread, "stable-id"), {
        message: "dalszy ciąg", requestId: "stable-id", conversationId: "web-thread", organizationId: "org-a"
    });
});
test("rejects path injection and malformed history; personal threads carry no firm scope", () => {
    for (const id of ["", "../api", "a?secret=1", "https://x", "/test"]) assert.equal(safeId(id), false);
    assert.throws(() => readHistory({ conversations: null }), /INVALID_RESPONSE/);
    assert.throws(() => readThread({ conversation: { id: "a/b", messages: [] } }), /INVALID_RESPONSE/);
    assert.throws(() => messagePayload(" ", null, "safe"), /INVALID_MESSAGE/);
    assert.equal(messagePayload("Pytanie", null, "safe").organizationId, null);
});
