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
        assert.equal(url, "/api/whatsapp/organizations/org%2Fone/messages?limit=100");
        assert.equal(options.method, "GET");
        assert.equal(options.cache, "no-store");
        assert.equal(options.signal, controller.signal);
        return Response.json({ success: true, data: messages });
    });
    assert.deepEqual(await listRecentCompanyWhatsApp("org/one", { signal: controller.signal }), messages);
    await assert.rejects(listRecentCompanyWhatsApp(""), /Wybierz firmę/);
    assert.equal(fetch.mock.callCount(), 1);
});

test("contact history uses exact scoped filter and rejects mismatched records", async (t) => {
    const reply = [{id:"m1",contactWaId:"48123456789",text:"TEST"}];
    const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
        assert.equal(url, "/api/whatsapp/organizations/orgA/messages?limit=100&contact=48123456789");
        assert.equal(options.cache,"no-store");
        return Response.json({success:true,data:reply});
    });
    assert.deepEqual(await listRecentCompanyWhatsApp("orgA",{contact:"48123456789"}),reply);
    await assert.rejects(listRecentCompanyWhatsApp("orgA",{contact:"481234&limit=100"}), /numer kontaktu/);
    fetch.mock.mockImplementation(async()=>Response.json({success:true,data:[{...reply[0],contactWaId:"49123456789"}]}));
    await assert.rejects(listRecentCompanyWhatsApp("orgA",{contact:"48123456789"}), /Nieprawidłowa odpowiedź/);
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
    const hub=file("../src/app/components/CommunicationHub.js");
    assert.doesNotMatch(page,/<CompanyTodayWhatsApp/);
    assert.match(hub,/access.whatsappInbox\?<div/);
    assert.match(hub,/<CompanyTodayWhatsApp key=\{company.id\} organizationId=\{company.id\}/);
    assert.match(component, /result\?\.organizationId === organizationId/);
    assert.match(component, /return \(\) => controller\.abort\(\)/);
    assert.doesNotMatch(component, /dangerouslySetInnerHTML/);
});

test("company quick actions stay scoped and only expose the inbox to owners", () => {
    const page = file("../src/app/company/[id]/page.js");
    const start = page.indexOf('<nav aria-label="Szybkie działania firmy"');
    const end = page.indexOf("</nav>", start);
    assert.ok(start >= 0 && end > start);
    const actions = page.slice(start, end);
    assert.ok(actions.includes('setTab("tasks")'));
    assert.ok(actions.includes("{openTasks.length}"));
    assert.doesNotMatch(actions,/<CommunicationOverview|<CompanyTodayWhatsApp/);
    for (const target of ["investments", "finance"]) {
        assert.ok(actions.includes('"/company/"+encodeURIComponent(id)+"/' + target + '"'));
    }
    assert.ok(actions.includes("grid-cols-1"));
    assert.ok(actions.includes("focus-visible:outline"));
});

test("open tasks shortcut filters out exactly the rows excluded from its count", () => {
    const page = file("../src/app/company/[id]/page.js");
    assert.match(page, /setTaskFilter\("OPEN"\);setTab\("tasks"\)/);
    assert.ok(page.includes('["OPEN","Otwarte"]'));
    const selectors = page.match(/^ const (?:openTasks|visibleTasks)=.+;$/gm);
    assert.equal(selectors.length, 2);
    const select = new Function("tasks", "taskFilter", selectors.join("\n") + "\nreturn {openTasks, visibleTasks};");
    const tasks = ["TODO", "IN_PROGRESS", "DONE"].map(status => ({status}));
    const {openTasks, visibleTasks} = select(tasks, "OPEN");
    assert.equal(openTasks.length, 2);
    assert.deepEqual(visibleTasks, tasks.slice(0, 2));
    assert.deepEqual(select(tasks, "DONE").visibleTasks, tasks.slice(2));
});

test("workspace scope suppresses stale, loading, denied, and mismatched payloads", () => {
    const page = file("../src/app/company/[id]/page.js");
    assert.ok(page.includes('<CompanyWorkspaceScope key={id} id={id}/>'));
    assert.match(page, /setLoading\(true\);setData\(null\);setMembers\(\[\]\)/);
    assert.match(page, /if\(r\?\.data\?\.company\?\.id!==id\)throw/);
    assert.match(page, /const org=scopedData\?\.company/);
    assert.match(page, /\{org&&<>[\s\S]*Szybkie działania firmy/);
    const selector = page.match(/^ const scopedData=.+;$/m)?.[0];
    assert.ok(selector);
    const select = new Function("loading", "data", "refresh", "id", selector + "\nreturn scopedData;");
    const old = {revision: 2, payload: {company: {id:"company-a", role:"OWNER"}, tasks:[{title:"Private A"}]}};
    assert.equal(select(false, old, 2, "company-a"), old.payload);
    assert.equal(select(false, old, 2, "company-b"), null);
    assert.equal(select(false, old, 3, "company-a"), null);
    assert.equal(select(true, old, 2, "company-a"), null);
    assert.equal(select(false, null, 2, "company-a"), null);
});
