const byId = (id) => document.getElementById(id);
const ui = Object.fromEntries(["session-time", "rounds", "status", "error", "start", "stop", "speed-value", "speed", "current-key", "auto-sent", "version", "manual-mode", "manual-fields", "text", "pick-source", "pick-target", "pick-next", "auto-next", "diagnostics"].map((id) => [id, byId(id)]));
let tabId;
let inspection = {};
let status = {state: "idle", total: 0, sent: 0};
let port;
let draftWrite = Promise.resolve();
const busy = () => ["starting", "running", "paused", "waiting"].includes(status.state);
const automatic = () => !ui["manual-mode"].checked && (!!inspection.automatic ||
  status.mode === "auto" && status.tabId === tabId && status.state !== "idle");
const clock = (ms) => `${Math.floor((ms ?? 0) / 60_000)}:${String(Math.floor((ms ?? 0) / 1000) % 60).padStart(2, "0")}`;


async function message(type, extra = {}) {
  const result = await chrome.runtime.sendMessage({type, tabId, frameId: inspection.frameId ?? 0, ...extra});
  if (!result?.ok) throw new Error(result?.error || "Could not connect to nappis.");
  return result.data;
}

function showError(error) {
  ui.error.textContent = error.message ?? error;
  ui.error.hidden = false;
}

function saveDraft() {
  if (!tabId || !inspection.documentId) return Promise.resolve();
  const draft = {text: ui.text.value, documentId: inspection.documentId, signature: inspection.signature};
  draftWrite = draftWrite.catch(() => {}).then(() => chrome.storage.session.set({[`draft-${tabId}`]: draft}));
  return draftWrite;
}

function render(nextStatus = status) {
  status = nextStatus;
  const isBusy = busy();
  const canUse = inspection.supported;
  const belongsHere = !status.tabId || status.tabId === tabId;
  const auto = automatic();
  ui["manual-fields"].hidden = !ui["manual-mode"].checked;
  ui["manual-mode"].disabled = isBusy;
  ui["session-time"].textContent = clock(status.activeMs);
  ui["auto-sent"].textContent = String(status.sent ?? 0);
  ui.rounds.textContent = String(status.rounds ?? 0);
  ui["current-key"].textContent = isBusy && status.currentKey || "None";
  let notice = "";
  if (isBusy && !belongsHere) notice = "Session running in another tab.";
  else if (status.state === "error" || status.state === "waiting") notice = status.message;
  else if (!canUse) notice = "Open a NäppisTaituri exercise.";
  else if (!isBusy && !auto) {
    if (inspection.blockedFrame) notice = "This exercise frame is unsupported.";
    else if (!ui["manual-mode"].checked) notice = "Waiting for a practice game.";
    else if (!inspection.targetReady) notice = "Select the typing area in Advanced.";
    else if (!ui.text.value.length) notice = "Enter the exercise text in Advanced.";
  }
  ui.status.textContent = notice || "";
  ui.status.hidden = !notice;
  ui.text.disabled = isBusy;
  ui.speed.disabled = isBusy;
  ui["auto-next"].disabled = isBusy || !inspection.nextReady || !inspection.sourceReady;
  for (const id of ["pick-source", "pick-target", "pick-next"]) ui[id].disabled = isBusy || !canUse || inspection.blockedFrame;
  ui.diagnostics.disabled = isBusy || !canUse;
  const canPause = status.state === "running" || status.state === "waiting" && status.mode === "auto";
  ui.start.textContent = status.state === "paused" ? "Resume" : canPause ? "Pause" : "Start";
  ui.start.disabled = isBusy ? !belongsHere || !(canPause || status.state === "paused") :
    !canUse || (!auto && !ui["manual-mode"].checked) || (auto ? !inspection.automatic : !inspection.targetReady || !ui.text.value.length);
  ui.stop.hidden = !isBusy;
  ui.stop.disabled = !belongsHere || !isBusy;
}

function updateSpeed() {ui["speed-value"].textContent = `${ui.speed.value} ${automatic() ? "keys" : "characters"}/min`;}

ui["manual-mode"].addEventListener("change", () => {
  render(); updateSpeed();
});

ui.text.addEventListener("input", () => {
  ui.error.hidden = true;
  render();
  void saveDraft().catch(showError);
});
ui["auto-next"].addEventListener("change", () => {
  chrome.storage.local.set({autoNext: ui["auto-next"].checked}).catch(showError);
});
ui.speed.addEventListener("input", () => {
  updateSpeed();
  chrome.storage.local.set({speed: Number(ui.speed.value)}).catch(showError);
});

for (const kind of ["source", "target", "next"]) {
  ui[`pick-${kind}`].addEventListener("click", async () => {
    try {await saveDraft(); await message("pick", {kind}); window.close();} catch (error) {showError(error);}
  });
}

ui.start.addEventListener("click", async () => {
  ui.error.hidden = true;
  try {
    if (status.state === "paused") return render(await message("resume"));
    if (status.state === "running" || status.state === "waiting" && status.mode === "auto") return render(await message("pause"));
    await saveDraft();
    await message("start", {mode: automatic() ? "auto" : "manual", text: ui.text.value, speed: Number(ui.speed.value), autoNext: ui["auto-next"].checked});
    window.close();
  } catch (error) {showError(error);}
});
ui.stop.addEventListener("click", async () => {
  try {render(await message("stop"));} catch (error) {showError(error);}
});
ui.diagnostics.addEventListener("click", async () => {
  try {
    const data = await message("diagnostics");
    if (!data || typeof data !== "object" || Object.keys(data).length === 0) {
      throw new Error("Open an exercise and try exporting again.");
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], {type: "application/json"}));
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = "nappis-diagnostics.json"; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {showError(error);}
});

async function init() {
  try {
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    if (!tab?.id) throw new Error("Open an exercise in Chrome.");
    tabId = tab.id;
    const settings = await chrome.storage.local.get(["speed", "autoNext"]);
    if (settings.speed) ui.speed.value = String(settings.speed);
    updateSpeed();
    status = await message("getState");
    inspection = await message("inspect");
    updateSpeed();
    ui.version.textContent = chrome.runtime.getManifest().version;
    ui["manual-mode"].checked = busy() && status.mode === "manual";
    if (inspection.text) ui.text.value = inspection.text;
    const key = `draft-${tabId}`;
    const saved = (await chrome.storage.session.get(key))[key];
    if (saved?.documentId === inspection.documentId && saved?.signature === inspection.signature) {
      ui.text.value = saved.text;
    }
    ui["auto-next"].checked = !!settings.autoNext && !!inspection.nextReady && !!inspection.sourceReady;
    // Drafts survive closing the popup, but stay in browser-session storage only.
    render();
    port = chrome.runtime.connect({name: "status"});
    port.onMessage.addListener((value) => render(value));
    port.onDisconnect.addListener(() => {if (busy()) showError("Connection lost. Reopen nappis.");});
  } catch (error) {showError(error); render();}
}

void init();
