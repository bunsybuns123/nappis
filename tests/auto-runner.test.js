import test from "node:test";
import assert from "node:assert/strict";
import {AutoRunner, SESSION_TARGET_MS} from "../extension/lib/auto-runner.js";

const tick = () => new Promise((resolve) => setImmediate(resolve));
async function until(predicate) {
  for (let i = 0; i < 200; i++) {if (predicate()) return; await tick();}
  throw new Error("Condition did not occur");
}

function fixture({keys = ["f", "s", "f"], menu = false, stuck = false, overrides = {}} = {}) {
  const state = {now: 0, phase: "playing", index: 0, round: 0, errors: "0", focused: true};
  const events = [];
  const statuses = [];
  const page = () => ({detected: true, ready: true, focused: state.focused, documentToken: "doc", errors: state.errors,
    state: state.phase === "playing" ? "playing" : menu ? "menu" : "complete", complete: state.phase === "end",
    cue: state.phase === "playing" ? {key: keys[state.index], token: `doc:${state.round}:${state.index}`} : null,
    button: !menu && state.phase === "end" ? {kind: "next", token: `next:${state.round}`, point: {x: 100, y: 100}} : null,
    menu: menu && state.phase === "end" ? ["A", "B"].map((x) => ({kind: "menu", token: `tile:${x}`, label: x, completed: true, point: {x: 100, y: 100}})) : []});
  let sleepCount = 0;
  const io = {
    now: () => state.now,
    attach: async () => events.push("attach"), detach: async () => events.push("detach"),
    prepare: async () => {state.focused = true; events.push("focus");},
    guard: async () => {},
    snapshot: async () => page(),
    sleep: async (ms, signal) => {
      state.now += ms;
      if (++sleepCount % 40 === 0) await tick();
      if (signal.aborted) throw new DOMException("Stopped", "AbortError");
    },
    key: async (tabId, event) => {
      events.push(event);
      if (event.type === "char") {
        assert.equal(event.text, keys[state.index]);
        if (!stuck && ++state.index === keys.length) state.phase = "end";
      }
    },
    click: async (tabId, action) => {
      events.push({click: action.token}); state.round++; state.index = 0; state.phase = "playing"; return true;
    },
    status: (s) => statuses.push(structuredClone(s)), ...overrides
  };
  return {runner: new AutoRunner(io), io, state, page, events, statuses};
}
const config = {tabId: 7, speed: 120, targetMs: 0};
const chars = (f) => f.events.filter((event) => event.type === "char").map((event) => event.text);

test("reads new cues and finishes the current task before stopping", async () => {
  const f = fixture();
  f.runner.start(config);
  await f.runner.current.done;
  assert.deepEqual(chars(f), ["f", "s", "f"]);
  assert.equal(f.runner.status.state, "done");
  assert.equal(f.runner.status.rounds, 1);
  assert.equal(f.events.at(-1), "detach");
});

test("default session completes at least 65 active minutes across automatic next tasks", async () => {
  const f = fixture({keys: ["f", "f", "s", "ö"]});
  f.runner.start({tabId: 7, speed: 120});
  await f.runner.current.done;
  assert.equal(SESSION_TARGET_MS, 3_900_000);
  assert.equal(f.runner.status.state, "done");
  assert.ok(f.runner.status.activeMs >= SESSION_TARGET_MS);
  assert.ok(f.runner.status.activeMs > 60 * 60_000);
  assert.ok(f.runner.status.rounds > 100);
  assert.equal(f.events.filter((x) => x.click).length, f.runner.status.rounds - 1);
  assert.ok(chars(f).length > 6000);
  assert.equal(f.state.phase, "end");
  assert.ok(f.state.now > f.runner.status.activeMs, "Menu time does not count");
});

test("completed menu tasks are cycled when the time target is not yet met", async () => {
  const f = fixture({menu: true});
  f.runner.start({...config, targetMs: 5000});
  await f.runner.current.done;
  const clicks = f.events.filter((x) => x.click).map((x) => x.click);
  assert.deepEqual(clicks.slice(0, 3), ["tile:A", "tile:B", "tile:A"]);
  assert.ok(f.runner.status.cycle >= 2);
  assert.ok(f.runner.status.activeMs >= 5000);
});

test("consecutive identical keys work because each cue token is acknowledged", async () => {
  const f = fixture({keys: ["f", "f", "f"]});
  f.runner.start(config);
  await f.runner.current.done;
  assert.deepEqual(chars(f), ["f", "f", "f"]);
});

test("a stuck cue is never spammed and cannot accrue an hour of idle time", async () => {
  const f = fixture({keys: ["f"], stuck: true});
  f.runner.start({...config, targetMs: SESSION_TARGET_MS, idleTimeout: 8000});
  await f.runner.current.done;
  assert.deepEqual(chars(f), ["f"]);
  assert.equal(f.runner.status.state, "error");
  assert.ok(f.runner.status.activeMs <= 2000);
});

test("a cue expiring during reaction delay is re-read before input", async () => {
  const f = fixture({keys: ["f", "s"]});
  const original = f.io.sleep;
  let changed = false;
  f.io.sleep = async (ms, signal) => {
    await original(ms, signal);
    if (ms === 500 && !changed) {changed = true; f.state.index = 1;}
  };
  f.runner.start(config);
  await f.runner.current.done;
  assert.deepEqual(chars(f), ["s"]);
});

test("a pause during guard cannot send a stale key or count paused minutes", async () => {
  const f = fixture({keys: ["f", "s", "j"]});
  let paused = false;
  f.io.guard = async () => {
    if (!paused) {
      paused = true; f.runner.pause(); f.state.now += 60 * 60_000; f.state.index = 1;
      f.runner.resume();
    }
  };
  f.runner.start(config);
  await f.runner.current.done;
  assert.deepEqual(chars(f), ["s", "j"]);
  assert.ok(f.runner.status.activeMs < 5000);
});

test("waiting can be paused and stopped without further keys", async () => {
  const f = fixture({keys: ["f"], stuck: true});
  f.runner.start({...config, targetMs: SESSION_TARGET_MS, idleTimeout: 1200000});
  await until(() => f.runner.status.state === "waiting");
  f.runner.pause();
  const count = chars(f).length;
  await tick(); await tick();
  assert.equal(f.runner.status.state, "paused");
  assert.equal(chars(f).length, count);
  await f.runner.stop();
  assert.equal(f.runner.status.state, "stopped");
});

test("lost focus stops before another key", async () => {
  const f = fixture();
  const original = f.io.key;
  f.io.key = async (tabId, event) => {await original(tabId, event); if (event.type === "keyUp") f.state.focused = false;};
  f.runner.start(config);
  await f.runner.current.done;
  assert.equal(f.runner.status.state, "error");
  assert.deepEqual(chars(f), ["f"]);
});

test("a displayed error increase stops automatic progression", async () => {
  const f = fixture();
  const original = f.io.key;
  f.io.key = async (tabId, event) => {await original(tabId, event); if (event.type === "keyUp") f.state.errors = "1";};
  f.runner.start(config);
  await f.runner.current.done;
  assert.equal(f.runner.status.state, "error");
  assert.deepEqual(chars(f), ["f"]);
});

test("failed next action is retried only three times before reporting the failure", async () => {
  const f = fixture();
  f.io.click = async () => {f.events.push("failed-click"); return true;};
  f.runner.start({...config, targetMs: 5000});
  await f.runner.current.done;
  assert.equal(f.runner.status.state, "error");
  assert.equal(f.events.filter((x) => x === "failed-click").length, 3);
  assert.match(f.runner.status.message, /did not open/);
});

test("a missing next button never reports the time goal as completed", async () => {
  const f = fixture();
  f.io.snapshot = async () => ({...f.page(), button: null});
  f.runner.start({...config, targetMs: SESSION_TARGET_MS, idleTimeout: 3000});
  await f.runner.current.done;
  assert.equal(f.runner.status.state, "error");
  assert.ok(f.runner.status.activeMs < SESSION_TARGET_MS);
});

test("stop after keydown still releases the key and stops the session", async () => {
  const f = fixture();
  const original = f.io.key;
  let stopped;
  f.io.key = async (tabId, event) => {await original(tabId, event); if (event.type === "rawKeyDown") stopped = f.runner.stop();};
  f.runner.start(config);
  const done = f.runner.current.done;
  await done; await stopped;
  assert.deepEqual(f.events.filter((x) => x.type).map((x) => x.type), ["rawKeyDown", "char", "keyUp"]);
  assert.equal(f.runner.status.state, "stopped");
  assert.equal(f.events.at(-1), "detach");
});
