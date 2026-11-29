import { readThread, readHistory, messagePayload } from "./protocol.mjs";

const invoke = window.__TAURI__.core.invoke;
const el = id => document.getElementById(id);

if (location.hash === "#bubble") {
    el("bubble").hidden = false;
    el("bubble").addEventListener("click", () => void invoke("toggle_panel"));
} else {
    el("panel").hidden = false;
    let signedIn = false;
    let generation = 0;
    let busy = false;
    let thread = null;
    const messages = el("messages");
    const threads = el("threads");
    const controls = [...el("login").elements, ...el("composer").elements, threads, el("refresh")];

    function setBusy(value) {
        busy = value;
        for (const control of controls) control.disabled = value;
    }

    function showSession(value) {
        signedIn = value;
        el("login").hidden = value;
        el("chat").hidden = !value;
        el("logout").hidden = !value;
        if (!value) {
            thread = null;
            messages.replaceChildren();
            threads.replaceChildren(new Option("Nowa rozmowa", ""));
            el("composer").reset();
        }
    }

    function render(rows) {
        messages.replaceChildren(...rows.map(row => {
            const item = document.createElement("article");
            item.dataset.role = row.role;
            item.textContent = row.content;
            return item;
        }));
        messages.scrollTop = messages.scrollHeight;
    }

    async function history(epoch) {
        const rows = readHistory(await invoke("conversations"));
        if (epoch !== generation) return;
        threads.replaceChildren(new Option("Nowa rozmowa", ""), ...rows.map(row => new Option(row.title, row.id)));
        threads.value = thread?.id || "";
    }

    async function run(action, authenticating = false) {
        if (busy) return;
        const epoch = generation;
        setBusy(true);
        el("feedback").textContent = "";
        try { await action(epoch); }
        catch (error) {
            if (epoch !== generation) return;
            const code = String(error);
            if (code === "UNAUTHORIZED" && signedIn) showSession(false);
            el("feedback").textContent = code === "UNAUTHORIZED"
                ? (authenticating ? "Sprawdź e-mail i hasło." : "Sesja wygasła.")
                : code === "LIMIT" ? "Limit żądań został osiągnięty." : "Nie udało się wykonać operacji.";
        } finally { if (epoch === generation) setBusy(false); }
    }

    async function openThread(id, epoch) {
        const next = id ? readThread(await invoke("thread", { id })) : null;
        if (epoch !== generation) return;
        thread = next;
        render(thread?.messages || []);
    }

    el("login").addEventListener("submit", event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        event.currentTarget.reset();
        void run(async epoch => {
            await invoke("login", { email: String(data.get("email")).trim(), password: String(data.get("password")) });
            if (epoch !== generation) return;
            showSession(true);
            await history(epoch);
        }, true);
    });

    el("logout").addEventListener("click", async () => {
        generation++;
        showSession(false);
        setBusy(false);
        el("feedback").textContent = "";
        await invoke("logout");
    });
    threads.addEventListener("change", () => void run(epoch => openThread(threads.value, epoch)));
    el("refresh").addEventListener("click", () => void run(async epoch => {
        await openThread(thread?.id, epoch);
        await history(epoch);
    }));

    let pending = null;
    el("composer").addEventListener("submit", event => {
        event.preventDefault();
        const input = event.currentTarget.elements.message;
        void run(async epoch => {
            const key = JSON.stringify([input.value.trim(), thread?.id, thread?.organizationId, epoch]);
            if (pending?.key !== key) pending = { key, id: crypto.randomUUID() };
            const response = await invoke("send", messagePayload(input.value, thread, pending.id));
            if (epoch !== generation) return;
            if (typeof response?.conversationId !== "string") throw Error("INVALID_RESPONSE");
            pending = null;
            input.value = "";
            await openThread(response.conversationId, epoch);
            await history(epoch);
        });
    });
}
