import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const file = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const { listRecentCompanyWhatsApp } = await import(
    "data:text/javascript;base64," + Buffer.from(file("../src/lib/api.js")).toString("base64")
);

test("company inbox requests only its scoped GET, without cache, and can be cancelled", async (t) => {
    const controller = new AbortController();
    const messages = [{ id: "m1", text: "TEST PRZEMAI" }];
    const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
        assert.equal(url, "/api/whatsapp/organizations/org%2Fone/messages?limit=25");
        assert.equal(options.method, "GET");
        assert.equal(options.cache, "no-store");
        assert.equal(options.signal, controller.signal);
        return Response.json({ success: true, data: messages });
    });
    assert.deepEqual(await listRecentCompanyWhatsApp("org/one", { signal: controller.signal }), messages);
    await assert.rejects(listRecentCompanyWhatsApp(""), /Wybierz firmę/);
    assert.equal(fetch.mock.callCount(), 1);
});

test("inbox rejects denied and malformed replies rather than reporting an empty inbox", async (t) => {
    const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({}, { status: 403 }));
    await assert.rejects(listRecentCompanyWhatsApp("orgA"), { status: 403 });
    fetch.mock.mockImplementation(async () => Response.json({ success: true, data: {} }));
    await assert.rejects(listRecentCompanyWhatsApp("orgA"), /Nieprawidłowa odpowiedź skrzynki/);
});

test("company page only mounts the inbox for the owner and remounts on company changes", () => {
    const page = file("../src/app/company/[id]/page.js");
    const component = file("../src/app/company/[id]/CompanyTodayWhatsApp.js");
    assert.match(page, /isOwner&&<CompanyTodayWhatsApp key=\{"today-"\+id\} organizationId=\{id\}/);
    assert.match(component, /result\?\.organizationId === organizationId/);
    assert.match(component, /return \(\) => controller\.abort\(\)/);
    assert.doesNotMatch(component, /dangerouslySetInnerHTML/);
});
