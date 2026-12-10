import {characterDelay, normalizedText, keyEvents, physicalKeyEvents} from "./keys.js";
import {publicStatus} from "./policy.js";

/**
 * One cancellable run. Page access, key transport and clock are injected so
 * cancellation and navigation can be checked without a browser account.
 */
export class Runner {
  constructor(io) {
    this.io = io;
    this.current = null;
    this.status = {state: "idle", sent: 0, total: 0, rounds: 0, message: "Valmiina"};
  }

  publish(patch) {
    this.status = {...this.status, ...patch};
    this.io.status(publicStatus(this.status));
  }

  start(config) {
    if (this.current) throw new Error("Kirjoitus on jo käynnissä.");
    const text = normalizedText(config.text);
    if (!text.length) throw new Error("Lisää harjoituksen teksti.");
    if (text.length > 50_000) throw new Error("Teksti on liian pitkä.");
    // Tabs move focus and are intentionally rejected in exercise payloads.
    if (/[\t\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(text)) {
      throw new Error("Poista tekstistä sarkaimet ja ohjausmerkit.");
    }
    const run = {config, text, index: 0, paused: false, controller: new AbortController()};
    this.current = run;
    this.publish({state: "starting", mode: "manual", tabId: config.tabId, sent: 0, total: Array.from(text).length,
      rounds: 0, message: "Aloitetaan", error: null});
    run.done = this.execute(run);
    return publicStatus(this.status);
  }

  pause() {
    const run = this.current;
    if (!run || this.status.state !== "running") return publicStatus(this.status);
    run.paused = true;
    this.publish({state: "paused", message: "Tauolla"});
    return publicStatus(this.status);
  }

  resume() {
    if (!this.current || !this.current.paused) return publicStatus(this.status);
    this.current.paused = false;
    this.publish({state: "running", message: "Kirjoittaa"});
    return publicStatus(this.status);
  }

  async stop(message = "Pysäytetty") {
    const run = this.current;
    if (!run) return publicStatus(this.status);
    run.controller.abort();
    run.paused = false;
    await run.done;
    if (this.status.state !== "error") this.publish({state: "stopped", message});
    return publicStatus(this.status);
  }

  async sendCharacter(tabId, character) {
    return this.sendEvents(tabId,keyEvents(character));
  }

  async sendPhysicalKey(tabId, code) {
    return this.sendEvents(tabId,physicalKeyEvents(code));
  }

  async sendEvents(tabId, sequence) {
    let failure;
    try {
      for (const event of sequence.slice(0, -1)) await this.io.key(tabId, event);
    } catch (error) {failure = error;}
    // Release the key even when the character transport failed halfway through.
    try {await this.io.key(tabId, sequence.at(-1));} catch (error) {failure ??= error;}
    if (failure) throw failure;
  }

  async execute(run) {
    const signal = run.controller.signal;
    const ensureLive = () => {
      if (signal.aborted) throw new DOMException("Pysäytetty", "AbortError");
    };
    let attached = false;
    try {
      await this.io.attach(run.config.tabId);
      attached = true;
      ensureLive();
      await this.io.prepare(run.config.tabId, run.config.frameId);
      ensureLive();
      // Close the popup and focus the selected exercise before any key is sent.
      await this.io.sleep(700, signal);
      this.publish({state: "running", message: "Kirjoittaa"});
      for (;;) {
        const chars = Array.from(run.text);
        this.publish({total: chars.length, sent: 0});
        for (run.index = 0; run.index < chars.length; run.index++) {
          ensureLive();
          while (run.paused) await this.io.sleep(60, signal);
          ensureLive();
          // Every character validates the selected target and current URL.
          await this.io.guard(run.config.tabId, run.config.frameId);
          while (run.paused) await this.io.sleep(60, signal);
          ensureLive();
          // Finish keyUp even if stop arrives mid-key, then observe cancellation.
          await this.sendCharacter(run.config.tabId, chars[run.index]);
          ensureLive();
          this.publish({sent: run.index + 1});
          await this.io.sleep(characterDelay(run.config.speed), signal);
        }
        ensureLive();
        this.publish({rounds: this.status.rounds + 1});
        if (!run.config.autoNext) break;
        this.publish({state: "waiting", message: "Odottaa seuraavaa"});
        const next = await this.io.next(run.config.tabId, run.config.frameId, signal);
        ensureLive();
        if (!next) break;
        run.text = normalizedText(next.text);
        if (!run.text.length || run.text.length > 50_000 || /[\t\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(run.text)) {
          throw new Error("Seuraavan tehtävän tekstiä ei tunnistettu.");
        }
        await this.io.prepare(run.config.tabId, run.config.frameId);
        this.publish({state: "running", message: "Kirjoittaa"});
      }
      this.publish({state: "done", message: "Teksti kirjoitettu"});
    } catch (error) {
      if (signal.aborted || error.name === "AbortError") {
        this.publish({state: "stopped", message: "Pysäytetty"});
      } else {
        this.publish({state: "error", message: error.message || "Kirjoitus keskeytyi.", error: true});
      }
    } finally {
      // Keep the run occupied until detach completes, avoiding start/stop races.
      if (attached) await this.io.detach(run.config.tabId).catch(() => {});
      if (this.current === run) this.current = null;
    }
  }
}

export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Pysäytetty", "AbortError"));
    const onAbort = () => {clearTimeout(timer); reject(new DOMException("Pysäytetty", "AbortError"));};
    const timer = setTimeout(() => {signal?.removeEventListener("abort", onAbort); resolve();}, ms);
    signal?.addEventListener("abort", onAbort, {once: true});
  });
}
