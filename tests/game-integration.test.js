import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {gameFixture} from "./fixtures/game-fixture.js";
import {AutoRunner} from "../extension/lib/auto-runner.js";

test("the game fixture, detector and runner complete and repeat real scene transitions", async () => {
  const f = gameFixture();
  let now = 0, lastTimer = 0, timer;
  const ctx = {font: "", measureText: (s) => ({width: s.length * 25}),
    save() {}, restore() {}, translate() {}, beginPath() {}, arc() {}, fill() {}, fillRect() {}, fillText() {}, clearRect() {}};
  const listeners = {canvas: {}, input: {}};
  f.gameCanvas.getContext = () => ctx;
  f.gameCanvas.addEventListener = (name, fn) => {listeners.canvas[name] = fn;};
  f.input.addEventListener = (name, fn) => {listeners.input[name] = fn;};
  f.view.document.elements["#results"] = {textContent: ""};
  Object.assign(f.context, {performance: {now: () => now}, setInterval: (fn) => {timer = fn;}});
  const demo = fs.readFileSync(new URL("./fixtures/game-scene.js", import.meta.url), "utf8");
  vm.runInContext(demo, f.context);
  let clicks = 0;
  const io = {
    now: () => now, status() {}, attach: async () => {}, detach: async () => {},
    prepare: async () => f.focus(), guard: async () => {}, snapshot: async () => f.read(),
    sleep: async (ms, signal) => {
      if (signal.aborted) throw new DOMException("Stopped", "AbortError");
      now += ms;
      if (now - lastTimer >= 1000) {lastTimer = now; timer();}
    },
    key: async (tabId, event) => {
      if (event.type === "rawKeyDown") listeners.input.keydown({key: event.key, isTrusted: false, preventDefault() {}});
    },
    click: async (tabId, action) => {
      clicks++;
      listeners.canvas.click({clientX: action.point.x, clientY: action.point.y});
      return true;
    }
  };
  const runner = new AutoRunner(io);
  runner.start({tabId: 7, speed: 120, targetMs: 35_000});
  await runner.current.done;
  const result = f.host.demoGameResult();
  assert.equal(runner.status.state, "done", runner.status.message);
  assert.equal(result.errors, 0);
  assert.equal(result.trusted, 0, "This is a Node event stub, not a trusted Chrome input test");
  assert.ok(result.untrusted > 50);
  assert.ok(result.completed > 3);
  assert.ok(clicks > 4);
  assert.equal(result.phase, "end");
  assert.ok(runner.status.activeMs >= 35_000);
});
