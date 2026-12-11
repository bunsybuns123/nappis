import test from "node:test";
import assert from "node:assert/strict";

let instance = 0;
const internal = {id: "self", url: "chrome-extension://self/popup.html"};
const tick = () => new Promise((resolve) => setImmediate(resolve));

async function background({frames = {0: {text: "äÖ", sourceReady: true, targetReady: true, nextReady: true}}, attachError, initial = {}, game, navigation, onCommand, onScript, url} = {}) {
  const listeners = {};
  const operations = [];
  const storage = structuredClone(initial);
  const tab = {id: 7, url: url ?? "https://koulu.nappistaituri.fi/study", status: "complete", autoDiscardable: true};
  const event = (name) => ({addListener: (callback) => {listeners[name] = callback;}});
  globalThis.chrome = {
    runtime: {id: "self", getURL: (path) => `chrome-extension://self/${path}`,
      onMessage: event("message"), onConnect: event("connect")},
    storage: {session: {
      get: async () => storage,
      set: async (value) => Object.assign(storage, structuredClone(value)),
      remove: async (key) => {delete storage[key];}
    }},
    action: {setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {}},
    scripting: {executeScript: async (request) => {
      if (request.func) {
        operations.push({kind: "main", name: request.func.name, world: request.world, args: request.args});
        await onScript?.(request);
        return [{frameId: 0, result: request.func.name === "readGame" ? (typeof game === "function" ? game() : game) :
          request.func.name === "lessonNavigation" && navigation ? navigation(request.args[0]) : true}];
      }
      return Object.keys(frames).map((id) => ({frameId: Number(id)}));
    }},
    tabs: {
      get: async () => ({...tab}),
      update: async (tabId, update) => {Object.assign(tab, update); operations.push({kind: "navigate", ...update});},
      onRemoved: event("removed"), onUpdated: event("updated"),
      sendMessage: async (tabId, message, {frameId}) => {
        operations.push({kind: "page", action: message.action, tabId, frameId});
        return {ok: true, data: message.action === "inspect" ? frames[frameId] : {}};
      }
    },
    debugger: {
      onDetach: event("detachEvent"),
      attach: async (target) => {operations.push({kind: "attach", ...target}); if (attachError) throw new Error(attachError);},
      detach: async (target) => {operations.push({kind: "detach", ...target});},
      sendCommand: async (target, method, params) => {operations.push({kind: "command", ...target, method, params}); await onCommand?.(method, params);}
    },
    power: {requestKeepAwake: (level) => operations.push({kind: "awake", level}), releaseKeepAwake: () => operations.push({kind: "release-awake"})},
    commands: {onCommand: event("command")}
  };
  await import(`../extension/background.js?fixture=${++instance}`);
  const request = (message, sender = internal) => new Promise((resolve) => {
    const asyncReply = listeners.message({tabId: 7, frameId: 0, ...message}, sender, resolve);
    assert.equal(asyncReply, true);
  });
  async function terminal() {
    for (let i = 0; i < 200; i++) {
      const value = (await request({type: "getState"})).data;
      if (["done", "error", "stopped"].includes(value.state)) {await tick(); return value;}
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error("Background run did not finish");
  }
  return {request, terminal, listeners, operations, storage, tab};
}

test("page scripts and other extensions cannot start the writer", async () => {
  const p = await background();
  const page = {id: "self", url: p.tab.url};
  assert.equal((await p.request({type: "start", text: "x"}, page)).ok, false);
  assert.equal((await p.request({type: "diagnostics"}, page)).ok, false);
  assert.equal((await p.request({type: "getState"}, {id: "other"})).ok, false);
  assert.ok(p.operations.every((operation) => operation.kind === "release-awake"));
});

test("inspection selects the accessible exercise frame", async () => {
  const p = await background({frames: {0: {text: "", targetReady: false}, 9: {text: "Ö", targetReady: true, sourceReady: true}}});
  const result = await p.request({type: "inspect"});
  assert.equal(result.ok, true);
  assert.equal(result.data.frameId, 9);
  assert.equal(result.data.text, "Ö");
  assert.equal(result.data.blockedFrame, false);
});

test("an inaccessible foreign exercise frame is reported explicitly", async () => {
  const p = await background({frames: {0: {text: "", targetReady: false, foreignFrames: 1}}});
  const result = await p.request({type: "inspect"});
  assert.equal(result.data.blockedFrame, true);
});

test("the background connects the runner, page guard and CDP key transport", async () => {
  const p = await background();
  assert.equal((await p.request({type: "start", text: "äÖ", speed: 1800})).ok, true);
  const result = await p.terminal();
  assert.equal(result.state, "done");
  assert.equal(result.sent, 2);
  const keys = p.operations.filter((op) => op.method === "Input.dispatchKeyEvent");
  assert.equal(keys.length, 6);
  assert.equal(keys.filter((op) => op.params.type === "char").map((op) => op.params.text).join(""), "äÖ");
  assert.ok(keys.every((op) => op.tabId === 7));
  assert.equal(p.operations.filter((op) => op.kind === "attach").length, 1);
  assert.equal(p.operations.filter((op) => op.kind === "detach").length, 1);
  assert.ok(p.operations.some((op) => op.kind === "page" && op.action === "cleanup"));
  assert.ok(!JSON.stringify(p.storage).includes("äÖ"));
});

test("automatic progression requires a text source and a next-button selection", async () => {
  const p = await background({frames: {0: {targetReady: true, sourceReady: false, nextReady: false}}});
  const result = await p.request({type: "start", text: "x", autoNext: true});
  assert.equal(result.ok, false);
  assert.equal(p.operations.filter((op) => op.kind === "attach").length, 0);
});

test("navigation clears the draft and cancels startup before any character", async () => {
  const p = await background({initial: {"draft-7": {text: "vanha"}}});
  await p.request({type: "start", text: "äÖ", speed: 1800});
  p.listeners.updated(7, {status: "loading"});
  await p.request({type: "stop"});
  assert.equal(p.storage["draft-7"], undefined);
  assert.equal(p.operations.filter((op) => op.method === "Input.dispatchKeyEvent").length, 0);
  assert.equal((await p.request({type: "getState"})).data.state, "stopped");
});

test("a rejected debugger attachment reports the reason without sending keys", async () => {
  const p = await background({attachError: "Another debugger is already attached"});
  await p.request({type: "start", text: "x"});
  const result = await p.terminal();
  assert.equal(result.state, "error");
  assert.match(result.message, /DevTools/);
  assert.equal(p.operations.filter((op) => op.method === "Input.dispatchKeyEvent").length, 0);
});

test("a restarted worker reports an interrupted run without resuming it", async () => {
  const p = await background({initial: {status: {state: "running", tabId: 7, sent: 3, total: 10}}});
  const result = await p.request({type: "getState"});
  assert.equal(result.data.state, "stopped");
  assert.equal(result.data.sent, 3);
  assert.ok(p.operations.every((operation) => operation.kind === "release-awake"));
});

const autoUrl = "https://koulu.nappistaituri.fi/applet/TMIT3-fin-0058/A001";
const gamePage = (patch = {}) => ({detected: true, ready: true, state: "playing", focused: true, documentToken: "game-doc",
  cue: {key: "f", token: "game-doc:1"}, errors: "0", menu: [], button: null, ...patch});

test("automatic startup survives missing script results, context replacement and a focus navigation race",async()=>{
  let reads=0,focuses=0,focusMissing=false;
  const p=await background({url:autoUrl,
    onScript(request){
      if(request.func.name==="readGame" && ++reads===2)throw new Error("Cannot find context with specified id");
      if(request.func.name==="focusGame" && ++focuses===1){focusMissing=true;throw new Error("Game input not found.");}
    },
    game:()=>{
      if(focusMissing){focusMissing=false;return {detected:true,state:"loading"};}
      return reads===3?null:reads===4?{detected:false,state:"unavailable"}:gamePage();
    }});
  assert.equal((await p.request({type:"start",mode:"auto",speed:1800})).ok,true);
  for(let i=0;i<550&&!p.operations.some(x=>x.params?.type==="char"&&x.params.text==="f");i++)await new Promise(r=>setTimeout(r,10));
  const state=(await p.request({type:"getState"})).data;
  await p.request({type:"stop"});
  assert.ok(!["error","stopped"].includes(state.state),state.message);
  assert.ok(p.operations.some(x=>x.params?.type==="char"&&x.params.text==="f"));
  assert.equal(p.operations.filter(x=>x.kind==="attach").length,1);
  assert.deepEqual(p.operations.filter(x=>x.params?.type==="char").map(x=>x.params.text),[" ","f"]);
});

test("automatic game inspection does not require manual text or target selection", async () => {
  const p = await background({url: autoUrl, game: gamePage(), frames: {0: {text: "", targetReady: false}}});
  const result = await p.request({type: "inspect"});
  assert.equal(result.data.automatic.cue.key, "f");
  assert.ok(p.operations.some((operation) => operation.kind === "main" && operation.world === "MAIN"));
});

test("automatic transport presses the cue, clicks next and uses the fixed 65-minute target", async () => {
  let stage = 0;
  const p = await background({url: autoUrl, game: () => stage === 1 ? gamePage({cue: null, state: "complete", complete: true,
    button: {kind: "next", token: "next", point: {x: 100, y: 100}}}) : gamePage({cue: {key: stage === 0 ? "f" : "s", token: `key:${stage}`}}),
    onCommand(method, event) {
      if (method === "Input.dispatchKeyEvent" && event.type === "char" && event.text === "f" && stage === 0) stage = 1;
      if (method === "Input.dispatchMouseEvent" && event.type === "mouseReleased") stage = 2;
    }});
  const started = await p.request({type: "start", mode: "auto", speed: 1800, targetMs: 0});
  assert.equal(started.ok, true);
  assert.equal(started.data.targetMs, 3_900_000);
  for (let i = 0; i < 1000 && !(p.operations.some((x) => x.params?.type === "char" && x.params.text === "s")); i++) await new Promise((r) => setTimeout(r, 10));
  await p.request({type: "stop"});
  const chars = p.operations.filter((x) => x.params?.type === "char").map((x) => x.params.text);
  assert.deepEqual(chars, [" ", "f", " ", "s"]);
  assert.equal(p.operations.filter((x) => x.params?.type === "mousePressed").length, 1);
  assert.ok(p.operations.some((x) => x.kind === "awake" && x.level === "display"));
  assert.equal(p.operations.at(-1).kind, "release-awake");
});

test("automatic same-course navigation continues while a different course stops", async () => {
  const p = await background({url: autoUrl, game: gamePage()});
  await p.request({type: "start", mode: "auto"});
  p.tab.url = autoUrl.replace("A001", "A002");
  p.listeners.updated(7, {url: p.tab.url, status: "loading"});
  await tick();
  assert.equal((await p.request({type: "getState"})).data.state, "starting");
  p.tab.url = "https://koulu.nappistaituri.fi/applet/OTHER/A001";
  p.listeners.updated(7, {url: p.tab.url});
  await p.request({type: "stop"});
  assert.equal((await p.request({type: "getState"})).data.state, "stopped");
  assert.equal(p.operations.filter((x) => x.method === "Input.dispatchKeyEvent").length, 0);
});

test("manual and automatic writers cannot run in parallel", async () => {
  const p = await background({url: autoUrl, game: gamePage()});
  await p.request({type: "start", mode: "auto"});
  const result = await p.request({type: "start", mode: "manual", text: "x"});
  assert.equal(result.ok, false);
  assert.match(result.error, /already running/);
  await p.request({type: "stop"});
});

test("simultaneous manual and automatic start requests attach only one writer", async () => {
  const p = await background({url: autoUrl, game: gamePage()});
  const replies = await Promise.all([
    p.request({type: "start", mode: "manual", text: "x"}),
    p.request({type: "start", mode: "auto"})
  ]);
  assert.equal(replies.filter((reply) => reply.ok).length, 1);
  await p.request({type: "stop"});
  assert.equal(p.operations.filter((x) => x.kind === "attach").length, 1);
});

test("result Space, finished-lesson X and next unchecked lesson form one automatic chain", async () => {
  let stage = 0;
  const resultAction = {kind: "next", key: " ", token: "result-space"};
  const closeAction = {kind: "close", token: "finished-x", point: {x: 908, y: 33}};
  const card = (number, completed) => ({kind: "menu", token: `lesson:/applet/TMIT3-fin-0058/A00${number}`,
    number, completed, point: {x: number * 100, y: 150}, href: autoUrl.replace("A001", `A00${number}`)});
  const p = await background({url: autoUrl, game: () => {
    if (stage === 1) return gamePage({cue: null, state: "result", exerciseComplete: true, button: resultAction});
    if (stage === 2) return gamePage({cue: null, state: "lesson-complete", lessonComplete: true, complete: true, button: closeAction});
    if (stage === 3) return gamePage({cue: null, state: "menu", source: "dom", menuScope: "lessons", menu: [card(1,true),card(3,false),card(2,false)]});
    return gamePage({cue: {key: stage === 0 ? "f" : "s", token: `key:${stage}`}});
  }, onCommand(method, event) {
    if (method === "Input.dispatchKeyEvent" && event.type === "char") {
      if (stage === 0 && event.text === "f") stage = 1;
      else if (stage === 1 && event.text === " ") stage = 2;
    }
    if (method === "Input.dispatchMouseEvent" && event.type === "mouseReleased") {
      if (stage === 2 && event.x === 908) stage = 3;
      else if (stage === 3 && event.x === 200) stage = 4;
    }
  }});
  assert.equal((await p.request({type: "start", mode: "auto", speed: 1800})).ok, true);
  for (let i=0;i<1000 && !p.operations.some((x)=>x.params?.type === "char" && x.params.text === "s");i++) await new Promise((r)=>setTimeout(r,10));
  await p.request({type: "stop"});
  assert.deepEqual(p.operations.filter((x)=>x.params?.type === "char").map((x)=>x.params.text), [" ","f"," "," ","s"]);
  assert.deepEqual(p.operations.filter((x)=>x.params?.type === "mousePressed").map((x)=>x.params.x), [908,200]);
  assert.equal(stage,4);
});

test("instruction Space repeats for distinct screens and a non-active tab keeps its attachment", async () => {
  let stage = 0;
  const p = await background({url: autoUrl, game: () => stage < 2 ? gamePage({cue: null, state: "instruction",
    button: {kind: "next", key: " ", token: `instruction:${stage}`}}) : gamePage(),
    onCommand(method, event) {if (method === "Input.dispatchKeyEvent" && event.type === "char" && event.text === " ") stage++;}});
  p.tab.active = false;
  assert.equal((await p.request({type: "start", mode: "auto", speed: 1800})).ok, true);
  for (let i=0;i<1000 && !p.operations.some(x=>x.params?.type === "char" && x.params.text === "f");i++) await new Promise(r=>setTimeout(r,10));
  assert.deepEqual(p.operations.filter(x=>x.params?.type === "char").map(x=>x.params.text), [" "," ","f"]);
  assert.equal(p.tab.autoDiscardable, false);
  assert.equal(p.operations.filter(x=>x.kind === "attach").length, 1);
  assert.equal(p.operations.filter(x=>x.kind === "detach").length, 0);
  assert.ok(p.operations.some(x=>x.method === "Emulation.setFocusEmulationEnabled" && x.params.enabled));
  assert.ok(p.operations.some(x=>x.kind === "awake"));
  await p.request({type: "stop"});
  assert.equal(p.tab.autoDiscardable, true);
  assert.equal(p.operations.filter(x=>x.kind === "detach").length, 1);
});

test("lesson navigation sends nine Tabs and Enter only when the intended unfinished card has focus",async()=>{
  let tabs=0,stage=0;
  const card={kind:"menu",number:2,token:"lesson2",completed:false,href:autoUrl.replace("A001","A002"),point:{x:200,y:150}};
  const p=await background({url:autoUrl,game:()=>stage===0?gamePage({cue:null,state:"menu",source:"dom",menuScope:"lessons",menu:[card]}):gamePage(),
    navigation:({reset})=>{if(reset)tabs=0;return {found:true,tabs:9,focused:tabs===9};},
    onCommand(method,event){if(method!=="Input.dispatchKeyEvent"||event.type!=="rawKeyDown")return;
      if(event.key==="Tab")tabs++;
      if(event.key==="Enter"){assert.equal(tabs,9);stage=1;}}
  });
  await p.request({type:"start",mode:"auto",speed:1800});
  for(let i=0;i<1000 && !p.operations.some(x=>x.params?.type==="char"&&x.params.text==="f");i++)await new Promise(r=>setTimeout(r,10));
  await p.request({type:"stop"});
  const presses=p.operations.filter(x=>x.params?.type==="rawKeyDown").map(x=>x.params.key);
  assert.deepEqual(presses,[...Array(9).fill("Tab"),"Enter"," ","f"]);
  assert.equal(p.operations.filter(x=>x.method==="Input.dispatchMouseEvent").length,0);
});

test("highlighted lesson exercise, first-time information, level and missing start banner form one chain",async()=>{
  let stage=0;
  const p=await background({url:autoUrl.replace("A001","A003"),game:()=>{
    if(stage<3)return gamePage({cue:null,state:stage===0?"lesson-overview":"instruction",highlightedExercise:stage===0?1:null,
      button:{kind:"next",key:" ",token:`screen:${stage}`}});
    if(stage===3)return gamePage({cue:null,state:"level-menu",menuScope:"levels",exerciseToken:"exercise",recommendedLevel:2,
      menu:[{kind:"level",number:2,token:"level2",point:{x:422,y:285}}]});
    return gamePage();
  },onCommand(method,event){
    if(method==="Input.dispatchKeyEvent"&&event.type==="char"&&event.text===" "&&stage<3)stage++;
    if(method==="Input.dispatchMouseEvent"&&event.type==="mouseReleased"&&stage===3)stage=4;
  }});
  await p.request({type:"start",mode:"auto",speed:1800});
  for(let i=0;i<1000&&!p.operations.some(x=>x.params?.type==="char"&&x.params.text==="f");i++)await new Promise(r=>setTimeout(r,10));
  await p.request({type:"stop"});
  assert.deepEqual(p.operations.filter(x=>x.params?.type==="char").map(x=>x.params.text),[" "," "," "," ","f"]);
  assert.equal(p.operations.filter(x=>x.params?.type==="mousePressed").length,1);assert.equal(stage,4);
});

test("instruction Space survives token changes between snapshot, focus and confirmation",async()=>{
  let stage=0,reads=0;
  const p=await background({url:autoUrl,game:()=>stage===0?gamePage({cue:null,state:"instruction",button:{kind:"next",key:" ",token:`intro:${++reads}`}}):gamePage(),
    onCommand(method,event){if(method==="Input.dispatchKeyEvent"&&event.type==="char"&&event.text===" ")stage=1;}});
  await p.request({type:"start",mode:"auto",speed:1800});
  for(let i=0;i<500&&!p.operations.some(x=>x.params?.type==="char"&&x.params.text==="f");i++)await new Promise(r=>setTimeout(r,10));
  await p.request({type:"stop"});
  assert.deepEqual(p.operations.filter(x=>x.params?.type==="char").map(x=>x.params.text),[" ","f"]);
  assert.equal(stage,1);
});
