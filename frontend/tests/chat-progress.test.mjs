import assert from "node:assert/strict";
import { test } from "node:test";
import { pollChatProgress } from "../src/lib/pollChatProgress.mjs";

test("slow chat progress never overlaps and cannot update after cleanup", async () => {
    const queue = [];
    const snapshots = [];
    let complete;
    const stop = pollChatProgress(() => new Promise(resolve => { complete = resolve; }),
        value => snapshots.push(value), { schedule: tick => queue.push(tick), cancel: () => {} });
    const first = queue.shift()();
    assert.equal(queue.length, 0);
    complete("first");
    await first;
    assert.deepEqual(snapshots, ["first"]);
    const second = queue.shift()();
    stop();
    complete("old thread");
    await second;
    assert.deepEqual(snapshots, ["first"]);
    assert.equal(queue.length, 0);
});
