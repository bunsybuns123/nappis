import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";

const code = fs.readFileSync(new URL("../extension/content.js", import.meta.url), "utf8");

// Lightweight page API fixture. These test the content bridge's decisions,
// not Chrome's rendering, isTrusted behavior or the real Näppistaituri page.
function page({withSelection = true, passwordInForm = false, passwordInTarget = false} = {}) {
  let listener;
  const document = {activeElement: null};
  const handlers = {};
  class Element {}
  const source = {tagName: "P", innerText: "ä\u00a0Ö\r\n1"};
  const target = {
    tagName: "TEXTAREA", disabled: false, readOnly: false, isContentEditable: false,
    closest: selector => selector === "form" && passwordInForm ? {querySelector: () => ({})} : null,
    querySelector: () => passwordInTarget ? {} : null,
    getClientRects: () => [{}], hasAttribute: () => false,
    focus: () => {document.activeElement = target;},
    getAttribute: () => null, setAttribute: () => {}, removeAttribute: () => {}
  };
  Object.assign(document, {
    createElement: () => ({dataset: {}, style: {}, remove() {}}),
    documentElement: {append() {}},
    addEventListener: (name, fn) => {handlers[name] = fn;},
    removeEventListener: name => {delete handlers[name];}
  });
  for (const [id, element] of Object.entries({source, target})) {
    Object.setPrototypeOf(element, Element.prototype);
    element.id = id;
    element.closest ??= () => null;
    element.getBoundingClientRect = () => ({});
  }
  const mapping = {"#target": target, "#source": source};
  document.querySelector = (selector) => mapping[selector] ?? null;
  document.querySelectorAll = (selector) => selector === "canvas" ? [] : selector === "iframe" ? [] : [];
  const context = vm.createContext({
    document, Element,
    chrome: {runtime: {id: "self", sendMessage: async () => {}, onMessage: {addListener: (callback) => {listener = callback;}}}},
    getComputedStyle: () => ({visibility: "visible", display: "block"}),
    location: {hostname: "koulu.nappistaituri.fi"},
    window: {}, CSS: {escape: (value) => value}
  });
  vm.runInContext(code, context);
  const result = {source, target, document, context, request(action, extra = {}, id = "self") {
    let response;
    listener({channel: "nappis", action, ...extra}, {id}, (value) => {response = JSON.parse(JSON.stringify(value));});
    return response;
  }};
  if (withSelection) {
    for (const [kind, element] of Object.entries({source, target})) {
      result.request("pick", {kind});
      handlers.click({target: element, preventDefault() {}, stopImmediatePropagation() {}});
    }
  }
  return result;
}

test("selected exercise reads exact spaces, newlines and task signatures", () => {
  const p = page();
  const first = p.request("inspect").data;
  assert.equal(first.text, "ä Ö\n1");
  assert.equal(first.targetReady, true);
  p.source.innerText = "next";
  assert.notEqual(p.request("inspect").data.signature, first.signature);
});

test("requires a selected writing target", () => {
  const p = page({withSelection: false});
  const result = p.request("inspect").data;
  assert.equal(result.text, "");
  assert.equal(result.targetReady, false);
  assert.equal(p.request("focus").ok, false);
});

test("focus guard stops on a changed or disabled target", () => {
  const p = page();
  assert.equal(p.request("focus").ok, true);
  assert.equal(p.request("guard").ok, true);
  p.document.activeElement = {};
  assert.equal(p.request("guard").ok, false);
  p.document.activeElement = p.target;
  p.target.disabled = true;
  assert.equal(p.request("guard").ok, false);
});

test("rejects password forms and containers with password fields", () => {
  for (const settings of [{passwordInForm: true}, {passwordInTarget: true}]) {
    const p = page(settings);
    assert.equal(p.request("inspect").data.targetReady, false);
    assert.equal(p.request("focus").ok, false);
  }
});

test("ignores messages from another extension", () => {
  assert.equal(page().request("focus", {}, "other"), undefined);
});

test("diagnostics contain structure without exercise or input contents", () => {
  const p = page();
  const data = p.request("diagnostics").data;
  assert.equal(data.hostname, "koulu.nappistaituri.fi");
  assert.ok(!("text" in data));
  assert.ok(!("html" in data));
  assert.ok(!("value" in data));
  assert.ok(!JSON.stringify(data).includes("Ö"));
});

test("reinjecting content does not register a second bridge", () => {
  const p = page();
  vm.runInContext(code, p.context);
  assert.equal(p.request("inspect").ok, true);
});
