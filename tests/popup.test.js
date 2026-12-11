import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";

const code = fs.readFileSync(new URL("../extension/popup.js", import.meta.url), "utf8");
const html = fs.readFileSync(new URL("../extension/popup.html", import.meta.url), "utf8");
const tick = () => new Promise((resolve) => setImmediate(resolve));

async function popup({saved = {}, inspection: patch = {}, status = {state: "idle", total: 0, sent: 0}, settings = {}} = {}) {
  const elements = Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [id, {
    value: id === "speed" ? "360" : "", textContent: "", disabled: false, checked: false, hidden: true,
    listeners: {}, addEventListener(name, listener) {this.listeners[name] = listener;}
  }]));
  const session = structuredClone(saved);
  const operations = [];
  const messages = [];
  const inspection = {supported: true, hostname: "koulu.nappistaituri.fi", frameId: 0,
    targetReady: true, sourceReady: false, nextReady: false, text: "", documentId: "doc-a", signature: ":", ...patch};
  let closed = false;
  let connected = false;
  let statusListener;
  const context = vm.createContext({
    document: {getElementById: (id) => elements[id]},
    window: {close: () => {closed = true; operations.push("close");}},
    chrome: {
      tabs: {query: async () => [{id: 7}]},
      storage: {
        local: {get: async () => settings, set: async (value) => Object.assign(settings, value)},
        session: {
          get: async () => session,
          set: async (value) => {operations.push("draft"); Object.assign(session, structuredClone(value));}
        }
      },
      runtime: {
        getManifest: () => ({version: "0.2.15"}),
        sendMessage: async (message) => {
          messages.push(structuredClone(message));
          operations.push(message.type);
          return {ok: true, data: message.type === "getState" ? status : message.type === "inspect" ? inspection : {}};
        },
        connect: () => {
          connected = true;
          return {onMessage: {addListener: (fn) => {statusListener = fn;}}, onDisconnect: {addListener() {}}};
        }
      }
    }
  });
  vm.runInContext(code, context);
  for (let i = 0; i < 30 && !connected; i++) await tick();
  assert.ok(connected, "Popup init completes");
  return {elements, session, operations, messages, isClosed: () => closed, updateStatus: (value) => statusListener(value)};
}

test("manual text survives reopening the popup on the same document", async () => {
  const p = await popup({saved: {"draft-7": {text: "Ääkköset ja välit. ", documentId: "doc-a", signature: ":"}}});
  assert.equal(p.elements.text.value, "Ääkköset ja välit. ");
  p.elements["manual-mode"].checked = true;
  p.elements["manual-mode"].listeners.change();
  assert.equal(p.elements.start.disabled, false);
  assert.equal(p.elements["manual-fields"].hidden, false);
});

test("a detected game starts automatically without text and displays the time target", async () => {
  const p = await popup({inspection: {targetReady: false, automatic: {detected: true, ready: true}}});
  assert.equal(p.elements.start.disabled, false);
  assert.equal(p.elements["manual-fields"].hidden, true);
  assert.equal(p.elements.stop.hidden, true);
  assert.equal(p.elements.status.hidden, true);
  await p.elements.start.listeners.click();
  assert.equal(p.messages.find((m) => m.type === "start").mode, "auto");
});

test("automatic waiting can be paused and the live timer excludes supplied pause status", async () => {
  const p = await popup({inspection: {automatic: {detected: true}}});
  p.updateStatus({state: "waiting", mode: "auto", tabId: 7, activeMs: 3_600_000, sent: 123, rounds: 15, message: "Waiting for the next exercise"});
  assert.equal(p.elements["session-time"].textContent, "60:00");
  assert.equal(p.elements["auto-sent"].textContent, "123");
  assert.equal(p.elements.start.textContent, "Pause");
  assert.equal(p.elements.start.disabled, false);
  await p.elements.start.listeners.click();
  assert.ok(p.messages.some((m) => m.type === "pause"));
});

test("a draft from another document does not enter the exercise", async () => {
  const p = await popup({saved: {"draft-7": {text: "vanha", documentId: "doc-old", signature: ":"}}});
  assert.equal(p.elements.text.value, "");
  assert.equal(p.elements.start.disabled, true);
});

test("a changed exercise uses fresh page text instead of a stale draft", async () => {
  const p = await popup({inspection: {text: "uusi", signature: "2:uusi", sourceReady: true},
    saved: {"draft-7": {text: "vanha", documentId: "doc-a", signature: "1:vanha"}}});
  assert.equal(p.elements.text.value, "uusi");
});

test("choosing a writing target saves manually entered text before closing", async () => {
  const p = await popup();
  p.elements.text.value = "teksti äÖ";
  p.elements.text.listeners.input();
  await p.elements["pick-target"].listeners.click();
  assert.equal(p.session["draft-7"].text, "teksti äÖ");
  assert.ok(p.isClosed());
  assert.ok(p.operations.lastIndexOf("draft") < p.operations.lastIndexOf("pick"));
  assert.ok(p.operations.lastIndexOf("pick") < p.operations.lastIndexOf("close"));
});

test("unsupported foreign frames prevent picking and starting but allow diagnostics", async () => {
  const p = await popup({inspection: {blockedFrame: true, targetReady: false}});
  assert.equal(p.elements.status.textContent, "This exercise frame is unsupported.");
  assert.equal(p.elements["pick-target"].disabled, true);
  assert.equal(p.elements.start.disabled, true);
  assert.equal(p.elements.diagnostics.disabled, false);
});

test("auto-next preference is enabled only when both page selections exist", async () => {
  const p = await popup({settings: {autoNext: true}});
  assert.equal(p.elements["auto-next"].checked, false);
  assert.equal(p.elements["auto-next"].disabled, true);
  const configured = await popup({settings: {autoNext: true}, inspection: {sourceReady: true, nextReady: true, text: "x"}});
  assert.equal(configured.elements["auto-next"].checked, true);
  assert.equal(configured.elements["auto-next"].disabled, false);
});

test("live status reconnects the pause, resume and stop controls", async () => {
  const p = await popup();
  p.updateStatus({state: "running", tabId: 7, sent: 2, total: 5, message: "Typing"});
  assert.equal(p.elements.start.textContent, "Pause");
  assert.equal(p.elements.stop.disabled, false);
  assert.equal(p.elements.text.disabled, true);
  p.updateStatus({state: "paused", tabId: 7, sent: 2, total: 5, message: "Paused"});
  assert.equal(p.elements.start.textContent, "Resume");
});

test("an empty diagnostic response displays a recovery action", async () => {
  const p = await popup();
  await p.elements.diagnostics.listeners.click();
  assert.equal(p.elements.error.hidden, false);
  assert.match(p.elements.error.textContent, /Open an exercise/);
});
