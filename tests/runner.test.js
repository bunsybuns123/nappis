import test from "node:test";
import assert from "node:assert/strict";
import {Runner, sleep} from "../extension/lib/runner.js";
import {keyEvents, normalizedText, characterDelay} from "../extension/lib/keys.js";
import {allowedPage, publicStatus} from "../extension/lib/policy.js";

const tick = () => new Promise((resolve) => setImmediate(resolve));
async function until(predicate) {
  for (let i = 0; i < 100; i++) {if (predicate()) return; await tick();}
  throw new Error("Condition did not occur");
}

function fixture(overrides = {}) {
  const events = [];
  const statuses = [];
  const io = {
    attach: async () => events.push(["attach"]),
    prepare: async () => events.push(["prepare"]),
    guard: async () => events.push(["guard"]),
    key: async (tabId, event) => events.push(["key", tabId, event]),
    next: async () => null,
    detach: async () => events.push(["detach"]),
    sleep: async (ms, signal) => {
      await tick();
      if (signal.aborted) throw new DOMException("Stopped", "AbortError");
    },
    status: (status) => statuses.push(structuredClone(status)),
    ...overrides
  };
  return {runner: new Runner(io), io, events, statuses};
}
const config = {tabId: 7, frameId: 0, text: "aäÖ\n1!", speed: 360, autoNext: false};

test("all characters use keydown, keypress-compatible char and keyup", async () => {
  const {runner, events, statuses} = fixture();
  runner.start(config);
  await runner.current.done;
  const keys = events.filter((event) => event[0] === "key");
  assert.equal(keys.length, Array.from(config.text).length * 3);
  assert.equal(keys.filter((event) => event[2].type === "char").map((event) => event[2].text).join(""), "aäÖ\r1!");
  assert.ok(keys.every((event) => event[1] === 7));
  assert.equal(runner.status.state, "done");
  assert.equal(runner.status.sent, 6);
  assert.equal(runner.status.rounds, 1);
  assert.equal(events.at(-1)[0], "detach");
  assert.ok(statuses.every((status) => !("text" in status)));
});

test("NFC normalization, FI letter mapping and speed limits", () => {
  assert.equal(normalizedText("a\u0308\r\nÖ\u00a0"), "ä\nÖ ");
  assert.equal(keyEvents("Ö")[0].code, "Semicolon");
  assert.equal(keyEvents("Ö")[0].modifiers, 8);
  assert.equal(keyEvents("ä")[1].windowsVirtualKeyCode, 228);
  assert.equal(keyEvents("Ä")[1].text, "Ä");
  assert.equal(keyEvents(" ")[0].code, "Space");
  assert.equal(keyEvents("+")[1].text, "+");
  assert.equal(characterDelay(120), 500);
  assert.equal(characterDelay(1800), 60_000 / 1800);
  assert.equal(characterDelay(999999), 60_000 / 1800);
  assert.equal(characterDelay(-10), 500);
  assert.equal(characterDelay("bad"), 60_000 / 360);
});

test("rejects control characters before attaching", () => {
  const {runner, events} = fixture();
  for (const text of ["", "a\tb", "a\u0000", "x".repeat(50_001)]) {
    assert.throws(() => runner.start({...config, text}));
  }
  assert.equal(events.length, 0);
});

test("stop during setup sends no keys", async () => {
  let release;
  const {runner, events} = fixture({attach: () => new Promise((resolve) => {release = resolve;})});
  runner.start(config);
  const stopped = runner.stop();
  release();
  await stopped;
  assert.equal(events.filter((event) => event[0] === "key").length, 0);
  assert.equal(events.at(-1)[0], "detach");
  assert.equal(runner.current, null);
  assert.equal(runner.status.state, "stopped");
});

test("stop completes keyup and sends no next character", async () => {
  let stopped;
  const {runner, io, events} = fixture();
  const originalKey = io.key;
  io.key = async (tabId, event) => {
    await originalKey(tabId, event);
    if (event.type === "rawKeyDown") stopped = runner.stop();
  };
  runner.start(config);
  await until(() => !!stopped);
  await stopped;
  assert.deepEqual(events.filter((event) => event[0] === "key").map((event) => event[2].type), ["rawKeyDown", "char", "keyUp"]);
  assert.equal(runner.status.state, "stopped");
});

test("a failed character still releases the key and preserves the original error", async () => {
  const events = [];
  const {runner} = fixture({key: async (tabId, event) => {
    events.push(event.type);
    if (event.type === "char") throw new Error("Character transport failed");
    if (event.type === "keyUp") throw new Error("Release transport failed");
  }});
  runner.start(config);
  await runner.current.done;
  assert.deepEqual(events, ["rawKeyDown", "char", "keyUp"]);
  assert.equal(runner.status.state, "error");
  assert.equal(runner.status.message, "Character transport failed");
  assert.equal(runner.status.sent, 0);
});

test("pause survives popup independence and resume completes", async () => {
  const {runner, events} = fixture();
  runner.start({...config, text: "abcdefghijk"});
  await until(() => runner.status.sent === 1);
  runner.pause();
  const count = events.filter((event) => event[0] === "key").length;
  await tick(); await tick(); await tick();
  assert.equal(events.filter((event) => event[0] === "key").length, count);
  assert.equal(runner.status.state, "paused");
  runner.resume();
  await runner.current.done;
  assert.equal(runner.status.state, "done");
  assert.equal(runner.status.sent, 11);
});

test("lost target or changed page halts before the next key", async () => {
  let checks = 0;
  const {runner, events} = fixture({guard: async () => {if (++checks === 2) throw new Error("Page changed.");}});
  runner.start(config);
  await runner.current.done;
  assert.equal(events.filter((event) => event[0] === "key").length, 3);
  assert.equal(runner.status.state, "error");
  assert.equal(runner.status.message, "Page changed.");
  assert.equal(events.at(-1)[0], "detach");
});

test("sequential tasks use fresh text without parallel runs", async () => {
  const queue = [{text: "Ö2"}, {text: "x"}, null];
  const {runner, events} = fixture({next: async () => queue.shift()});
  runner.start({...config, text: "a", autoNext: true});
  assert.throws(() => runner.start(config), /already running/);
  await runner.current.done;
  assert.equal(runner.status.rounds, 3);
  assert.equal(events.filter((event) => event[0] === "key" && event[2].type === "char").map((event) => event[2].text).join(""), "aÖ2x");
  assert.equal(runner.status.state, "done");
});

test("stop cancels next-task waiting", async () => {
  const {runner} = fixture({next: async (tabId, frameId, signal) => {await sleep(10_000, signal); return {text: "b"};}});
  runner.start({...config, text: "a", autoNext: true});
  await until(() => runner.status.state === "waiting");
  await runner.stop();
  assert.equal(runner.status.state, "stopped");
  assert.equal(runner.status.rounds, 1);
});

test("invalid next-task text stops before entering that task", async () => {
  const {runner, events} = fixture({next: async () => ({text: "a\tb"})});
  runner.start({...config, text: "x", autoNext: true});
  await runner.current.done;
  assert.equal(runner.status.state, "error");
  assert.equal(runner.status.rounds, 1);
  assert.deepEqual(events.filter((event) => event[0] === "key").map((event) => event[2].type), ["rawKeyDown", "char", "keyUp"]);
});

test("cannot restart until the preceding detach has finished", async () => {
  let release;
  const {runner} = fixture({detach: () => new Promise((resolve) => {release = resolve;})});
  runner.start({...config, text: "a"});
  await until(() => !!release);
  assert.throws(() => runner.start(config));
  const done = runner.current.done;
  release(); await done;
  assert.equal(runner.current, null);
});

test("hostname checks reject lookalikes and unrelated pages", () => {
  for (const url of ["https://koulu.nappistaituri.fi/study", "https://nappistaituri.fi/"]) {
    assert.equal(allowedPage(url), true, url);
  }
  for (const url of ["http://localhost:8765/demo/index.html", "https://127.0.0.1/", "https://[::1]/", "file:///C:/nappis-afk/demo/index.html", "https://nappistaituri.fi:444/", "https://nappistaituri.fi.evil.example/", "https://evilnappistaituri.fi/", "http://koulu.nappistaituri.fi/", "https://example.com/", "chrome://extensions", "file:///C:/other/index.html", "nonsense"]) {
    assert.equal(allowedPage(url), false, url);
  }
  assert.deepEqual(publicStatus({state: "running", text: "private", sent: 2}), {state: "running", sent: 2});
});

test("abortable timer rejects promptly", async () => {
  const controller = new AbortController();
  const pending = sleep(100_000, controller.signal);
  controller.abort();
  await assert.rejects(pending, {name: "AbortError"});
});
