import {Runner, sleep} from "./lib/runner.js";
import {AutoRunner, SESSION_TARGET_MS} from "./lib/auto-runner.js";
import {readGame, focusGame, lessonNavigation} from "./lib/game-reader.js";
import {allowedPage, publicStatus, gameScope, inGameScope} from "./lib/policy.js";

let lockedUrl = null;
let originalDiscardable = null;
let saving = Promise.resolve();
let lastSave = 0;
let lastState = null;
let latestStatus = {state: "idle", sent: 0, total: 0, rounds: 0, message: "Valmiina"};
const ports = new Set();
const send = (tabId, method, params) => chrome.debugger.sendCommand({tabId}, method, params);
const transientContext = error => /frame.*removed|frame.*not found|(?:execution )?context.*destroyed|no frame with id|cannot find context|document.*unloaded/i.test(error.message ?? "");
const activeRunner = () => autoRunner.current ? autoRunner : runner;
async function main(tabId, func, args = []) {
  const result = await chrome.scripting.executeScript({target: {tabId}, world: "MAIN", func, args});
  return result.find((frame) => frame.frameId === 0)?.result;
}

async function pageMessage(tabId, action, frameId = 0, extra = {}) {
  const result = await chrome.tabs.sendMessage(tabId, {channel: "nappis", action, ...extra}, {frameId});
  if (!result?.ok) throw new Error(result?.error || "Sivuun ei saatu yhteyttä.");
  return result.data;
}

async function checkUrl(tabId) {
  const tab = await chrome.tabs.get(tabId);
  const scope = autoRunner.current?.config.scope;
  if (!allowedPage(tab.url) || (scope ? !inGameScope(tab.url, scope) : lockedUrl && tab.url !== lockedUrl)) {
    throw new Error("Sivu vaihtui. Kirjoitus pysäytettiin.");
  }
  return tab;
}

function statusChanged(status) {
  const now = Date.now();
  latestStatus = status;
  for (const port of ports) {try {port.postMessage(status);} catch {ports.delete(port);}}
  // Persist state changes and at most one progress update per second.
  if (status.state !== lastState || now - lastSave >= 1000) {
    lastState = status.state;
    lastSave = now;
    saving = saving.then(() => chrome.storage.session.set({status})).catch(() => {});
    const active = ["starting", "running", "paused", "waiting"].includes(status.state);
    chrome.action.setBadgeText({text: active ? (status.state === "paused" ? "II" : "ON") : ""}).catch(() => {});
    chrome.action.setBadgeBackgroundColor({color: "#212121"}).catch(() => {});
  }
}

const commonIO = {
  async attach(tabId) {
    const tab = await checkUrl(tabId);
    lockedUrl = tab.url;
    let attached = false;
    try {
      await chrome.debugger.attach({tabId}, "1.3");
      attached = true;
      if (autoRunner.current) {
        chrome.power.requestKeepAwake("display");
        originalDiscardable = typeof tab.autoDiscardable === "boolean" ? tab.autoDiscardable : true;
        await chrome.tabs.update(tabId, {autoDiscardable: false});
        // Keep the game active even when its window is minimized. The debugger
        // session also keeps this MV3 worker alive on Chrome 118 and later.
        await send(tabId, "Emulation.setFocusEmulationEnabled", {enabled: true});
      }
    }
    catch (error) {
      if (attached) await chrome.debugger.detach({tabId}).catch(() => {});
      if (originalDiscardable !== null) await chrome.tabs.update(tabId, {autoDiscardable: originalDiscardable}).catch(() => {});
      originalDiscardable = null;
      chrome.power?.releaseKeepAwake();
      lockedUrl = null;
      throw new Error(/another debugger|already attached/i.test(error.message)
        ? "Sulje tämän välilehden DevTools ja yritä uudelleen."
        : "Selain ei salli kirjoitusyhteyttä.");
    }
  },
  async key(tabId, event) {await send(tabId, "Input.dispatchKeyEvent", event);},
  async detach(tabId) {
    try {
      await chrome.tabs.sendMessage(tabId, {channel: "nappis", action: "cleanup"}, {frameId: activeRunner().current?.config.frameId ?? 0}).catch(() => {});
      await send(tabId, "Emulation.setFocusEmulationEnabled", {enabled: false}).catch(() => {});
      await chrome.debugger.detach({tabId});
    } finally {
      if (originalDiscardable !== null) await chrome.tabs.update(tabId, {autoDiscardable: originalDiscardable}).catch(() => {});
      originalDiscardable = null;
      lockedUrl = null; chrome.power?.releaseKeepAwake();
    }
  },
  now: () => performance.now(),
  sleep,
  status: statusChanged
};

const runner = new Runner({
  ...commonIO,
  async prepare(tabId, frameId) {
    await checkUrl(tabId);
    await send(tabId, "Emulation.setFocusEmulationEnabled", {enabled: true});
    await pageMessage(tabId, "focus", frameId);
  },
  async guard(tabId, frameId) {
    await checkUrl(tabId);
    await pageMessage(tabId, "guard", frameId);
  },
  async next(tabId, frameId, signal) {
    const before = await pageMessage(tabId, "inspect", frameId);
    let point = null;
    for (let i = 0; i < 50 && !point; i++) {
      await sleep(200, signal);
      await checkUrl(tabId);
      point = await pageMessage(tabId, "nextPoint", frameId);
    }
    if (!point) throw new Error("Seuraavaa painiketta ei löytynyt.");
    if (signal.aborted) throw new DOMException("Pysäytetty", "AbortError");
    await send(tabId, "Input.dispatchMouseEvent", {type: "mousePressed", button: "left", clickCount: 1, ...point});
    await send(tabId, "Input.dispatchMouseEvent", {type: "mouseReleased", button: "left", clickCount: 1, ...point});
    for (let i = 0; i < 50; i++) {
      await sleep(200, signal);
      await checkUrl(tabId);
      const after = await pageMessage(tabId, "inspect", frameId);
      if (after.text && after.signature !== before.signature && after.targetReady) return after;
    }
    throw new Error("Seuraavan tehtävän teksti ei vaihtunut.");
  }
});

const autoRunner = new AutoRunner({
  ...commonIO,
  async retryStart(tabId, signal) {
    const key={key:" ",code:"Space",windowsVirtualKeyCode:32,nativeVirtualKeyCode:32};
    try {
      await send(tabId,"Input.dispatchKeyEvent",{...key,type:"keyDown",text:" ",unmodifiedText:" "});
      await commonIO.sleep(100,signal);
    } finally {
      await send(tabId,"Input.dispatchKeyEvent",{...key,type:"keyUp"});
    }
  },
  async snapshot(tabId, config) {
    const tab = await checkUrl(tabId);
    try {
      const result = await main(tabId, readGame, [{course: config.scope.course}]);
      if (!result && config.continuous) return {detected:true,state:"loading"};
      if (!result) throw new Error("Pelin tunnistin ei vastannut.");
      if (!result.detected && tab.status === "loading") return {detected: true, state: "loading"};
      return result;
    } catch (error) {
      const fresh = await checkUrl(tabId);
      if (fresh.status === "loading" || transientContext(error)) {
        return {detected: true, state: "loading"};
      }
      throw error;
    }
  },
  async prepare(tabId) {
    await checkUrl(tabId);
    await send(tabId, "Emulation.setFocusEmulationEnabled", {enabled: true});
    try {await main(tabId, focusGame);}
    catch(error) {
      // Navigation may remove the receiver between snapshot and focus. The
      // caller re-reads before sending any key, so retry on the next loop.
      await checkUrl(tabId);
      if (transientContext(error)) return false;
      if (/Pelin kirjoituskenttää ei löytynyt/.test(error.message)) {
        const page=await autoRunner.io.snapshot(tabId,autoRunner.current.config);
        if(!page.detected || !page.ready || page.state==="loading") return false;
      }
      throw error;
    }
  },
  async guard(tabId) {await checkUrl(tabId);},
  async click(tabId, action, config, signal) {
    const page = await autoRunner.io.snapshot(tabId, config);
    const instructionSpace=action.sourceState === "instruction" && action.key === " " && page.state === "instruction" &&
      page.documentToken===action.documentToken && page.button?.kind === "next" && page.button.key === " ";
    const fresh = page.button?.token === action.token || instructionSpace ? page.button : page.menu?.find((item) => item.token === action.token && !item.completed);
    if (!fresh || page.cue || autoRunner.current?.paused) return false;
    if (fresh.key === " " && fresh.kind === "next" && ["result", "instruction", "lesson-overview", "round-complete"].includes(page.state)) {
      await autoRunner.io.prepare(tabId);
      const confirmed = await autoRunner.io.snapshot(tabId, config);
      if (confirmed.state !== page.state || !confirmed.focused || autoRunner.current?.paused ||
          (instructionSpace ? confirmed.documentToken!==action.documentToken || confirmed.button?.kind!=="next" || confirmed.button.key!==" " : confirmed.button?.token!==fresh.token)) return false;
      if (signal.aborted) throw new DOMException("Pysäytetty", "AbortError");
      await autoRunner.sendCharacter(tabId, " ");
      return true;
    }
    if (fresh.href && !inGameScope(fresh.href, config.scope)) throw new Error("Seuraava tehtävä on valitun kurssin ulkopuolella.");
    if (fresh.kind === "menu" && page.menuScope === "lessons" && fresh.href) {
      await send(tabId, "Emulation.setFocusEmulationEnabled", {enabled: true});
      const plan = await main(tabId, lessonNavigation, [{course:config.scope.course,href:fresh.href,reset:true}]);
      if (plan?.found && plan.tabs > 0 && plan.tabs <= 80) {
        const press = async (key, code, vk) => {
          await checkUrl(tabId);
          if (signal.aborted) throw new DOMException("Pysäytetty", "AbortError");
          if (autoRunner.current?.paused) return false;
          try {await send(tabId,"Input.dispatchKeyEvent",{type:"rawKeyDown",key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});}
          finally {await send(tabId,"Input.dispatchKeyEvent",{type:"keyUp",key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});}
          return true;
        };
        for (let i=0;i<plan.tabs+3;i++) {
          if (!await press("Tab","Tab",9)) return false;
          await sleep(70,signal);
          const focused = await main(tabId,lessonNavigation,[{course:config.scope.course,href:fresh.href}]);
          if (!focused?.found || autoRunner.current?.paused) return false;
          if (focused.focused) return press("Enter","Enter",13);
        }
        // Never press Enter on an unverified target.
        return false;
      }
    }
    if (fresh.navigate && fresh.kind === "lessons" && page.complete) {
      if (signal.aborted) throw new DOMException("Pysäytetty", "AbortError");
      await chrome.tabs.update(tabId, {url: fresh.href});
      return true;
    }
    const point = fresh.point;
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) throw new Error("Seuraavan painikkeen sijaintia ei tunnistettu.");
    const {width, height} = page.viewport ?? {};
    if (Number.isFinite(height) && (point.y < 8 || point.y > height - 8 || point.x < 8 || point.x > width - 8)) {
      const clamp = (v, max) => Math.min(max - 8, Math.max(8, v));
      await send(tabId, "Input.dispatchMouseEvent", {type: "mouseWheel", x: clamp(point.x, width), y: clamp(point.y, height),
        deltaX: point.x < 8 || point.x > width - 8 ? point.x - width / 2 : 0, deltaY: point.y - height / 2});
      return false;
    }
    await checkUrl(tabId);
    if (signal.aborted) throw new DOMException("Pysäytetty", "AbortError");
    if (autoRunner.current?.paused) return false;
    // Release the mouse even if cancellation arrives after mousePressed.
    try {await send(tabId, "Input.dispatchMouseEvent", {type: "mousePressed", button: "left", clickCount: 1, ...point});}
    finally {await send(tabId, "Input.dispatchMouseEvent", {type: "mouseReleased", button: "left", clickCount: 1, ...point});}
    return true;
  }
});

const ready = (async () => {
  const {status} = await chrome.storage.session.get("status");
  if (status) {
    const interrupted = ["starting", "running", "paused", "waiting"].includes(status.state);
    latestStatus = interrupted ? {...status, state: "stopped", message: "Keskeytynyt. Aloita uudelleen."} : status;
    runner.status = latestStatus;
  }
  await chrome.action.setBadgeText({text: ""});
  chrome.power?.releaseKeepAwake();
})();

async function inspectTab(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!allowedPage(tab.url)) return {supported: false, message: "Avaa Näppistaiturin harjoitus."};
  // activeTab is granted by opening the extension. No permanent host access.
  let frames;
  try {frames = await chrome.scripting.executeScript({target: {tabId, allFrames: true}, files: ["content.js"]});}
  catch {frames = await chrome.scripting.executeScript({target: {tabId}, files: ["content.js"]});}
  const inspections = await Promise.all(frames.map(async ({frameId}) => {
    try {return {...await pageMessage(tabId, "inspect", frameId), frameId};} catch {return null;}
  }));
  const chosen = inspections.find((frame) => frame?.targetReady && frame?.text) ||
    inspections.find((frame) => frame?.targetReady) ||
    inspections.find((frame) => frame?.text) || inspections.find(Boolean);
  const blockedFrame = !chosen?.targetReady && !chosen?.text &&
    !!inspections.find((frame) => frame?.foreignFrames > 0);
  let automatic = null;
  try {gameScope(tab.url); automatic = await main(tabId, readGame);} catch {}
  return {supported: true, hostname: new URL(tab.url).hostname, ...chosen, blockedFrame,
    automatic: automatic?.detected && automatic.state !== "unavailable" ? automatic : null};
}

async function handle(message, sender) {
  await ready;
  if (sender.id !== chrome.runtime.id) throw new Error("Tuntematon pyyntö.");
  const internalPage = sender.url?.startsWith(chrome.runtime.getURL(""));
  if (message.type === "selectionChanged") return {ok: true};
  // Only our extension pages can start, stop or export diagnostics.
  if (!internalPage) throw new Error("Pyyntö ei ole lisäosan käyttöliittymästä.");
  switch (message.type) {
    case "getState": return publicStatus(latestStatus);
    case "inspect": return inspectTab(message.tabId);
    case "pick": {
      if (runner.current || autoRunner.current) throw new Error("Pysäytä kirjoitus ennen valintaa.");
      await checkUrl(message.tabId);
      if (!["source", "target", "next"].includes(message.kind)) throw new Error("Virheellinen valinta.");
      return pageMessage(message.tabId, "pick", message.frameId ?? 0, {kind: message.kind});
    }
    case "start": {
      if (runner.current || autoRunner.current) throw new Error("Kirjoitus on jo käynnissä.");
      const tab = await checkUrl(message.tabId);
      if (message.mode === "auto") {
        const scope = gameScope(tab.url);
        const page = await main(message.tabId, readGame, [{course: scope.course}]);
        if (!page?.detected || page.state === "unavailable") throw new Error(page?.reason || "Peliä ei tunnistettu.");
        if (runner.current || autoRunner.current) throw new Error("Kirjoitus on jo käynnissä.");
        return autoRunner.start({tabId: message.tabId, scope, initialLesson: scope.initialLesson,
          speed: message.speed, targetMs: SESSION_TARGET_MS, continuous: true, rareMistakes: true, startSpace: true});
      }
      const inspection = await pageMessage(message.tabId, "inspect", message.frameId ?? 0);
      if (!inspection.targetReady) throw new Error("Valitse kirjoitusalue.");
      if (message.autoNext && (!inspection.sourceReady || !inspection.nextReady)) {
        throw new Error("Valitse tekstialue ja seuraava painike.");
      }
      if (runner.current || autoRunner.current) throw new Error("Kirjoitus on jo käynnissä.");
      return runner.start({tabId: message.tabId, frameId: message.frameId ?? 0,
        text: message.text, speed: message.speed, autoNext: !!message.autoNext});
    }
    case "pause": return activeRunner().pause();
    case "resume": return activeRunner().resume();
    case "stop": return activeRunner().stop();
    case "diagnostics": {
      await checkUrl(message.tabId);
      const data = await pageMessage(message.tabId, "diagnostics", message.frameId ?? 0);
      let game;
      try {game = await main(message.tabId, readGame);} catch {}
      if (game?.detected) data.game = {state: game.state, source: game.source, reason: game.reason,
        currentKey: game.cue?.label, confidence: game.cue?.confidence,
        button: game.button?.label, menuCount: game.menu?.length ?? 0};
      return data;
    }
    default: throw new Error("Tuntematon toiminto.");
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  handle(message, sender).then((data) => respond({ok: true, data}), (error) => respond({ok: false, error: error.message}));
  return true;
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "status" || !port.sender?.url?.startsWith(chrome.runtime.getURL(""))) return;
  ports.add(port);
  ready.then(() => {try {port.postMessage(publicStatus(latestStatus));} catch {ports.delete(port);}});
  port.onDisconnect.addListener(() => ports.delete(port));
});

chrome.commands.onCommand.addListener((command) => {if (command === "stop") void activeRunner().stop();});
chrome.debugger.onDetach.addListener((source) => {
  const active = activeRunner();
  if (source.tabId === active.current?.config.tabId && !["done", "stopped", "error"].includes(active.status.state)) {
    void active.stop("Selaimen yhteys katkesi.");
  }
});
chrome.tabs.onRemoved.addListener((tabId) => {
  void chrome.storage.session.remove(`draft-${tabId}`).catch(() => {});
  const active = activeRunner();
  if (tabId === active.current?.config.tabId) void active.stop("Välilehti suljettiin.");
});
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === "loading") void chrome.storage.session.remove(`draft-${tabId}`).catch(() => {});
  const active = activeRunner();
  if (tabId !== active.current?.config.tabId) return;
  if (active === autoRunner) {
    const scope = active.current.config.scope;
    if (change.url && !inGameScope(change.url, scope)) void active.stop("Sivu vaihtui valitun kurssin ulkopuolelle.");
    else if (change.status === "loading") void checkUrl(tabId).catch(() => active.stop("Sivu vaihtui."));
  } else if (change.status === "loading" || (change.url && change.url !== lockedUrl)) {
    void active.stop("Sivu vaihtui.");
  }
});
