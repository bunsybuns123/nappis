import vm from "node:vm";
import {readGame, focusGame} from "../../extension/lib/game-reader.js";

let nextId = 1;
export class DisplayNode {
  constructor(props = {}) {Object.assign(this, {id: nextId++, x: 0, y: 0, scaleX: 1, scaleY: 1, alpha: 1, visible: true, children: []}, props);}
  add(...children) {for (const child of children) {child.parent = this; this.children.push(child);} return this;}
  getBounds() {return this.bounds ?? null;}
  getConcatenatedMatrix() {
    const chain = [];
    for (let p = this; p; p = p.parent) chain.unshift(p);
    let a = 1, d = 1, tx = 0, ty = 0;
    for (const n of chain) {tx += n.x * a; ty += n.y * d; a *= n.scaleX; d *= n.scaleY;}
    return {a, b: 0, c: 0, d, tx, ty};
  }
}
export const textNode = (text, x, y, props = {}) => new DisplayNode({text, x, y, bounds: {x: 0, y: 0, width: Math.max(24, text.length * 22), height: 40}, ...props});
export function bubble(key, x = 320, y = 225, radius = 60, props = {}) {
  return new DisplayNode({x, y, ...props}).add(
    new DisplayNode({graphics: {_instructions: [{x: 0, y: 0, radius}], _activeInstructions: []}}),
    textNode(key, -15, -20));
}
export function button(label, props = {}) {
  return new DisplayNode({x: 350, y: 230, cursor: "pointer", bounds: {x: 0, y: 0, width: 240, height: 75}, ...props}).add(textNode(label, 10, 10, {bounds: {x: 0, y: 0, width: 200, height: 40}}));
}

export function gameFixture({iframe = false, nodes = [], canvas = true} = {}) {
  const document = () => ({activeElement: null, documentElement: {}, buttons: [], elements: {},
    querySelector(selector) {return this.elements[selector] ?? null;}, querySelectorAll() {return this.buttons;}});
  const host = {document: document(), location: new URL("https://koulu.nappistaituri.fi/applet/TMIT3-fin-0058/A001"),
    performance: {timeOrigin: 123}, innerWidth: 1500, innerHeight: 1000,
    getComputedStyle: () => ({display: "block", visibility: "visible"})};
  host.window = host; host.parent = host; host.document.defaultView = host;
  const view = iframe ? {...host, document: document()} : host;
  view.document.defaultView = view;
  const el = (doc, rect, patch = {}) => ({ownerDocument: doc, getClientRects: () => [rect], getBoundingClientRect: () => rect,
    getAttribute: () => null, focus() {doc.activeElement = this; if (view.frameElement && doc === view.document) host.document.activeElement = view.frameElement;}, ...patch});
  const rect = {left: 0, top: 0, width: 940, height: 550};
  const gameCanvas = el(view.document, rect, {width: 940, height: 550, scrollIntoView() {}});
  const input = el(view.document, rect, {type: "text", disabled: false});
  if (canvas) {view.document.elements["#canvasNav"] = gameCanvas; view.document.elements["#keysTaker"] = input;}
  if (iframe) {
    const frame = el(host.document, {left: 100, top: 120, width: 940, height: 550},
      {offsetWidth: 940, offsetHeight: 550, clientLeft: 0, clientTop: 0, contentWindow: view});
    host.document.elements["iframe#applet"] = frame;
    view.parent = host; view.frameElement = frame;
  }
  const stage = new DisplayNode({canvas: gameCanvas}).add(...nodes);
  view.stage = stage;
  input.focus();
  const context = vm.createContext({window: host, document: host.document, URL, options: {}});
  const read = (options = {}) => {context.options = options; return vm.runInContext(`(${readGame.toString()})(options)`, context);};
  const focus = () => vm.runInContext(`(${focusGame.toString()})()`, context);
  const domButton = (label, patch = {}, doc = view.document) => {
    const b = el(doc, {left: 40, top: 40, width: 180, height: 60},
      {innerText: label, textContent: label, className: "", disabled: false, ...patch});
    doc.buttons.push(b); return b;
  };
  return {read, focus, host, view, stage, input, gameCanvas, domButton, context};
}
