const byId = (id) => document.getElementById(id);
const ui = Object.fromEntries(["site", "status", "dot", "sent", "total", "progress", "text", "speed", "speed-value", "auto-next", "error", "start", "stop", "pick-source", "pick-target", "target-check", "pick-next", "diagnostics", "manual-counter", "automatic-panel", "session-time", "auto-sent", "rounds", "current-key", "manual-fields", "manual-next", "manual-mode"].map((id) => [id, byId(id)]));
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
  if (!result?.ok) throw new Error(result?.error || "Lisäosaan ei saatu yhteyttä.");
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
  ui["automatic-panel"].hidden = !auto;
  for (const id of ["manual-counter", "manual-fields", "manual-next", "pick-next"]) ui[id].hidden = auto;
  ui["manual-mode"].disabled = isBusy;
  ui["session-time"].textContent = clock(status.mode === "auto" && belongsHere ? status.activeMs : 0);
  ui["auto-sent"].textContent = String(status.mode === "auto" && belongsHere ? status.sent ?? 0 : 0);
  ui.rounds.textContent = String(status.mode === "auto" && belongsHere ? status.rounds ?? 0 : 0);
  ui["current-key"].textContent = status.currentKey && isBusy && belongsHere ? `${status.currentKey}` : "";
  ui.dot.className = `dot${status.state === "paused" ? " paused" : status.state === "error" ? " failed" : isBusy ? " active" : ""}`;
  let text = status.message || "Valmiina";
  if (!isBusy && status.state === "idle") {
    text = !canUse ? "Avaa Näppistaiturin harjoitus" : auto ? "Peli tunnistettu" : inspection.blockedFrame ? "Harjoituksen iframea ei tueta" :
      !inspection.targetReady ? "Valitse kirjoitusalue" : !ui.text.value.length ? "Lisää harjoituksen teksti" : "Valmiina";
  }
  if (isBusy && !belongsHere) text = "Kirjoitus toisessa välilehdessä";
  ui.status.textContent = text;
  const total = isBusy || status.state !== "idle" ? status.total : Array.from(ui.text.value).length;
  ui.sent.textContent = String(status.sent ?? 0);
  ui.total.textContent = String(total ?? 0);
  ui.progress.max = auto ? status.targetMs ?? 65 * 60_000 : Math.max(1, total ?? 0);
  ui.progress.value = auto ? status.activeMs ?? 0 : status.sent ?? 0;
  ui.text.disabled = isBusy;
  ui.speed.disabled = isBusy;
  ui["auto-next"].disabled = isBusy || !inspection.nextReady || !inspection.sourceReady;
  ui["target-check"].textContent = inspection.targetReady ? "✓" : "";
  for (const id of ["pick-source", "pick-target", "pick-next"]) ui[id].disabled = isBusy || !canUse || inspection.blockedFrame;
  ui.diagnostics.disabled = isBusy || !canUse;
  const canPause = status.state === "running" || status.state === "waiting" && status.mode === "auto";
  ui.start.textContent = status.state === "paused" ? "Jatka" : canPause ? "Tauko" : "Aloita";
  ui.start.disabled = isBusy ? !belongsHere || !(canPause || status.state === "paused") :
    !canUse || (auto ? !inspection.automatic : !inspection.targetReady || !ui.text.value.length);
  ui.stop.disabled = !isBusy;
}

function updateSpeed() {ui["speed-value"].textContent = `${ui.speed.value} ${automatic() ? "näppäintä" : "merkkiä"}/min`;}

ui["manual-mode"].addEventListener("change", () => {
  if (!busy()) status = {state: "idle", sent: 0, total: 0};
  render(); updateSpeed();
});

ui.text.addEventListener("input", () => {
  ui.error.hidden = true;
  if (!busy()) status = {state: "idle", sent: 0, total: 0};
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
      throw new Error("Tarkistustietoja ei saatu. Avaa harjoitus ja yritä uudelleen.");
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], {type: "application/json"}));
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = "nappis-tarkistus.json"; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {showError(error);}
});

async function init() {
  try {
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    if (!tab?.id) throw new Error("Avaa harjoitus selaimeen.");
    tabId = tab.id;
    const settings = await chrome.storage.local.get(["speed", "autoNext"]);
    if (settings.speed) ui.speed.value = String(settings.speed);
    updateSpeed();
    status = await message("getState");
    inspection = await message("inspect");
    updateSpeed();
    ui.site.textContent = inspection.hostname || "Näppistaituri";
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
    port.onDisconnect.addListener(() => {if (busy()) showError("Lisäosan yhteys katkesi.");});
  } catch (error) {ui.site.textContent = "Yhteys puuttuu"; showError(error); render();}
}

void init();
