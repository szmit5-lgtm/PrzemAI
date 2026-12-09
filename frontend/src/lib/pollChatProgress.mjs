export function pollChatProgress(read, apply, { delay = 2500, schedule = setTimeout, cancel = clearTimeout } = {}) {
    let running = true;
    let timer;
    async function tick() {
        try {
            const snapshot = await read();
            if (running) apply(snapshot);
        } catch {
            // Keep the current transcript and retry on the next tick.
        } finally {
            if (running) timer = schedule(tick, delay);
        }
    }
    timer = schedule(tick, delay);
    return () => {
        running = false;
        cancel(timer);
    };
}
