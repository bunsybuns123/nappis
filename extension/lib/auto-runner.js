import {Runner} from "./runner.js";
import {characterDelay} from "./keys.js";
import {publicStatus} from "./policy.js";
import {RareMistakes} from "./rare-mistakes.js";

export const SESSION_TARGET_MS = 65 * 60_000;

/** Read, recheck, press once, then wait for the visible scene to acknowledge. */
export class AutoRunner extends Runner {
  start(config) {
    if (this.current) throw new Error("Kirjoitus on jo käynnissä.");
    const now = this.io.now();
    const run = {config: {...config, mode: "auto"}, paused: false, controller: new AbortController(),
      sentToken: null, documentToken: null, visited: new Set(config.initialLesson ? [`lesson:${config.initialLesson}`] : []),
      lastActivity: now, lastSample: now, previousActive: false, activeMs: 0,
      targetMs: config.targetMs ?? SESSION_TARGET_MS, errors: null, awaitingFocus: true,
      pendingAction: null, actionCandidate: null, levels: new Map(), hasPlayed: false, acknowledgedAt: now, completedRound: false, cycle: 1,
      startSpacePending: !!config.startSpace, startSpaceSince: null,
      starSent:new Map(), starPending:null,
      mistakes: config.rareMistakes ? new RareMistakes(this.io.random ?? Math.random) : null, mistakeAllowance: null};
    this.current = run;
    this.publish({state: "starting", mode: "auto", tabId: config.tabId, sent: 0, total: 0, rounds: 0,
      activeMs: 0, targetMs: run.targetMs, cycle: 1, currentKey: null, message: "Tunnistetaan peliä", error: null});
    run.done = this.execute(run);
    return publicStatus(this.status);
  }

  pause() {
    if (!this.current || !["running", "waiting"].includes(this.status.state)) return publicStatus(this.status);
    this.current.paused = true;
    this.current.pausedAt = this.io.now();
    this.current.previousActive = false;
    this.publish({state: "paused", message: "Tauolla"});
    return publicStatus(this.status);
  }

  resume() {
    if (this.current?.paused) {
      const pausedMs=this.io.now()-this.current.pausedAt;
      if (this.current.mistakeAllowance) this.current.mistakeAllowance.expires += pausedMs;
      if(this.current.starPending)this.current.starPending.at+=pausedMs;
      for(const sent of this.current.starSent.values()) {
        sent.at+=pausedMs;
        if(sent.acknowledgedAt!==null)sent.acknowledgedAt+=pausedMs;
        if(sent.missingSince!==null)sent.missingSince+=pausedMs;
      }
      this.current.pausedAt = null;
      this.current.lastSample = this.io.now();
      this.current.lastActivity = this.io.now();
      this.current.previousActive = false;
    }
    return super.resume();
  }

  async execute(run) {
    const signal = run.controller.signal;
    const live = () => {if (signal.aborted) throw new DOMException("Pysäytetty", "AbortError");};
    const waitForResume = async () => {
      while (run.paused) {await this.io.sleep(60, signal); run.lastActivity = this.io.now();}
      live();
    };
    const show = (state, message, extra = {}) => {
      if (this.status.state !== state || this.status.message !== message || Object.entries(extra).some(([k, v]) => this.status[k] !== v)) {
        this.publish({state, message, ...extra});
      }
    };
    const sample = (page) => {
      const now = this.io.now();
      const cue=page.layout==="keyboard-stars" ? page.cues?.find(c=>run.starPending ? c.token===run.starPending.token : !run.starSent.has(c.token)) : page.cue;
      const active = !run.paused && !run.startSpacePending && run.hasPlayed && page.documentToken === run.documentToken && !!cue && !!page.focused &&
        (!run.sentToken || cue.token !== run.sentToken || now - run.acknowledgedAt <= 2000);
      const delta = now - run.lastSample;
      // Long suspensions, menus, pauses and a stuck cue never count as practice.
      if (active && run.previousActive && delta >= 0 && delta < 5000) run.activeMs += delta;
      run.previousActive = active;
      run.lastSample = now;
      if (run.activeMs - (this.status.activeMs ?? 0) >= 1000) this.publish({activeMs: Math.floor(run.activeMs)});
    };
    const sameAction = (page, action) => page.button?.token === action.token || page.menu?.some((item) => item.token === action.token && !item.completed);
    const armStart = () => {
      run.startSpacePending=!!run.config.startSpace;
      run.startSpaceSince=null;
      run.blankBoardSeen=false;
      run.blankRecoveryAllowed=true;
      run.startConfirmation=null;
    };
    const gameplay = page => page.detected && page.ready && page.documentToken && !page.button && !page.menu?.length &&
      (page.state === "playing" && page.cue || page.state === "ambiguous" || page.state === "round-ready");
    const commitAction = () => {
      if (run.pendingAction?.kind === "menu") run.visited.add(run.pendingAction.token);
      if (run.pendingAction?.kind === "level") run.levels.set(run.pendingAction.exerciseToken, run.pendingAction.number);
      if (run.pendingAction?.sourceState === "instruction" && run.pendingAction.key === " ") {
        // A prompt supplies its own Space. Arm a fallback only for a later blank board.
        armStart();
        run.startSpacePending=false; run.startSpaceSince=null;
      } else if (["level","menu","start","replay","next"].includes(run.pendingAction?.kind) || run.pendingAction?.key === " ") armStart();
      run.pendingAction = null;
      run.awaitingFocus = true;
      run.sentToken = null;
      run.starSent.clear();run.starPending=null;
      run.errors = null;
      run.mistakeAllowance = null;
      run.actionCandidate = null;
      run.lastActivity = this.io.now();
    };
    const observeErrors = (page) => {
      if (!page.cue || page.errors == null || page.errors === "") return;
      const errors=String(page.errors);
      if (run.mistakeAllowance && this.io.now()>run.mistakeAllowance.expires) run.mistakeAllowance=null;
      if (run.errors !== null && errors !== run.errors && (run.sentToken || run.mistakeAllowance)) {
        if (/^\d+$/.test(errors) && /^\d+$/.test(run.errors) && Number(errors)<Number(run.errors)) {
          // A new round can reset the HUD without replacing the iframe or
          // showing a menu between reads. A decrease is not a wrong key.
          run.sentToken=null;run.mistakeAllowance=null;
          run.starSent.clear();run.starPending=null;
          run.errors=errors;
          return;
        }
        // Only one known injected error may increment the visible counter.
        // A real detection error, or a second increase, still stops the run.
        if (run.mistakeAllowance && /^\d+$/.test(errors) && Number(errors)===run.mistakeAllowance.baseline+1) run.mistakeAllowance=null;
        else throw new Error("Peli ilmoitti väärästä näppäimestä. Tunnistus pysäytettiin.");
      }
      run.errors=errors;
    };
    const selectStar = (page) => {
      if(page.layout!=="keyboard-stars") {
        // A temporary unreadable frame does not create a new exercise.
        if(page.ready && (page.button || page.menu?.length || page.complete || page.cue)){run.starSent.clear();run.starPending=null;}
        return page;
      }
      const now=this.io.now(),cues=page.cues??[],visible=new Set(cues.map(c=>c.token));
      for(const [token,sent] of run.starSent) {
        if(visible.has(token)){sent.missingSince=null;continue;}
        sent.missingSince??=now;
        // A single animation frame can briefly hide a consumed star. Do not
        // immediately resend it when the same pixels return on the next read.
        if(now-sent.missingSince>=120) {
          run.starSent.delete(token);
          if(run.sentToken===token)run.sentToken=null;
        }
      }
      if(run.starPending) {
        const pending=run.starPending;
        const progressed=/^\d+$/.test(page.progress??"") && /^\d+$/.test(pending.progress??"") && Number(page.progress)>Number(pending.progress);
        if(!visible.has(pending.token) || progressed) {
          const sent=run.starSent.get(pending.token);
          if(sent)sent.acknowledgedAt=now;
          run.starPending=null;run.lastActivity=run.acknowledgedAt=now;
        } else if(now-pending.at<1500) return {...page,cue:null};
        else {
          // A bitmap counter or an immediate pooled refill can hide the
          // acknowledgment. Try other untouched targets before retrying this
          // position; otherwise an unreadable score locks the queue to it.
          run.starPending=null;
        }
      }
      let cue=cues.find(c=>!run.starSent.has(c.token));
      if(!cue) {
        // The applet may replace every star between reads while keeping the
        // same object IDs and positions. Sent markers must expire rather than
        // permanently blocking the next batch. Recheck one oldest position
        // after a settling window; never clear the entire visible batch.
        cue=cues.filter(c=>{
          const sent=run.starSent.get(c.token);
          return sent && now-(sent.acknowledgedAt??sent.at)>=1500;
        }).sort((a,b)=>run.starSent.get(a.token).at-run.starSent.get(b.token).at)[0];
        if(cue) {
          run.starSent.delete(cue.token);
          run.sentToken=null;run.awaitingFocus=true;
        }
      }
      return {...page,cue:cue??null};
    };
    let attached = false;
    try {
      await this.io.attach(run.config.tabId); attached = true; live();
      await this.io.sleep(700, signal);
      for (;;) {
        await waitForResume();
        let page = await this.io.snapshot(run.config.tabId, run.config); live();
        sample(page);
        if (!page.detected) {
          if (!run.config.continuous) throw new Error("Näppistaiturin peliä ei löytynyt.");
          // The same-course SPA may replace its body/iframe after the browser
          // already reports 'complete'. Keep this run and send no input while
          // the new lesson mounts. The IO guard still checks the course URL.
          run.awaitingFocus=true;run.startSpaceSince=null;run.actionCandidate=null;
          show("waiting","Odottaa oppitunnin latautumista",{currentKey:null});
          await this.io.sleep(200,signal);
          continue;
        }
        if (page.state === "unavailable") throw new Error(page.reason || "Peliin ei saada yhteyttä.");
        if (page.documentToken && page.documentToken !== run.documentToken) {
          run.documentToken = page.documentToken;
          run.awaitingFocus = true; run.sentToken = null; run.errors = null;
          run.mistakeAllowance = null;
          run.starSent.clear();run.starPending=null;
          armStart();
        }
        if (this.io.now() - run.lastActivity > (run.config.idleTimeout ?? 120_000)) {
          if (!run.config.continuous) throw new Error(page.reason || "Pelin näppäintä tai seuraavaa painiketta ei tunnistettu.");
          run.awaitingFocus = true;
          run.lastActivity = this.io.now();
        }
        if (run.pendingAction) {
          if (page.ready && !sameAction(page, run.pendingAction)) commitAction();
          else if (this.io.now() - run.pendingAction.at > (run.pendingAction.sourceState === "instruction" && run.pendingAction.key === " " ? 1500 : 8000)) {
            if (run.pendingAction.attempts >= 3) {
              if (!run.config.continuous) throw new Error("Seuraava tehtävä ei avautunut painalluksen jälkeen.");
              commitAction();
              show("waiting", "Odottaa seuraavaa tehtävää, yrittää uudelleen");
              await this.io.sleep(1000, signal);
              continue;
            }
            if (sameAction(page, run.pendingAction)) {
              await this.io.click(run.config.tabId, run.pendingAction, run.config, signal); live();
              run.pendingAction.at = this.io.now(); run.pendingAction.attempts++;
            }
          }
          if (run.pendingAction) {show("waiting", "Odottaa tehtävän avautumista"); await this.io.sleep(120, signal); continue;}
        }
        if (page.state === "round-ready" && run.blankRecoveryAllowed && run.config.startSpace) {
          run.blankBoardSeen=true;
          run.startSpacePending=true;
        }
        if (page.cue && run.blankBoardSeen) {
          run.startSpacePending=false;
          run.blankBoardSeen=false;
        }
        if (page.cue) {
          run.blankRecoveryAllowed=false;
          run.startConfirmation=null;
        }
        const confirmation=run.startConfirmation;
        if (confirmation && page.state==="round-ready" && page.timerToken &&
            page.documentToken===confirmation.documentToken) {
          if (page.timerToken!==confirmation.timerToken) {
            confirmation.timerToken=page.timerToken;
            confirmation.since=this.io.now();
          } else if (this.io.now()-confirmation.since>=6000) {
            await this.io.prepare(run.config.tabId,0); live();
            await this.io.guard(run.config.tabId,0); live();
            const check=await this.io.snapshot(run.config.tabId,run.config); live();
            if (!run.paused && check.focused && check.state==="round-ready" &&
                check.documentToken===page.documentToken && check.timerToken===page.timerToken) {
              await this.io.retryStart(run.config.tabId,signal); live();
              run.startConfirmation=null;
            }
            continue;
          }
        }
        if (run.startSpacePending) {
          if (!gameplay(page)) run.startSpaceSince=null;
          else {
            if (run.startSpaceSince === null) run.startSpaceSince=this.io.now();
            show("waiting", "Aloitetaan kierros välilyönnillä", {currentKey:null});
            if (this.io.now()-run.startSpaceSince < 1200) {await this.io.sleep(page.state === "round-ready" ? 300 : 80,signal);continue;}
            await waitForResume();
            await this.io.prepare(run.config.tabId,0); live();
            await this.io.guard(run.config.tabId,0); live();
            await waitForResume();
            const fresh=await this.io.snapshot(run.config.tabId,run.config); live();
            if (run.paused) continue;
            if (!gameplay(fresh) || fresh.documentToken!==page.documentToken) {run.startSpaceSince=null;continue;}
            if (!fresh.focused) {run.awaitingFocus=true;await this.io.sleep(80,signal);continue;}
            if (run.blankBoardSeen && fresh.cue) continue;
            run.blankRecoveryAllowed=false;
            run.blankBoardSeen=false;
            run.startSpacePending=false; run.startSpaceSince=null;
            await this.sendCharacter(run.config.tabId," "); live();
            run.startConfirmation={documentToken:fresh.documentToken,timerToken:fresh.timerToken,since:this.io.now()};
            run.awaitingFocus=false; run.lastActivity=this.io.now(); run.previousActive=false;
            await this.io.sleep(400,signal);
            // The start key can reveal a different letter. Read it next loop.
            continue;
          }
        }
        observeErrors(page);
        page=selectStar(page);
        if (page.cue) {
          run.actionCandidate = null;
          if (run.sentToken && page.cue.token !== run.sentToken) {
            run.acknowledgedAt = this.io.now(); run.lastActivity = this.io.now();
          }
          run.completedRound = false;
          if (run.awaitingFocus) {
            await this.io.prepare(run.config.tabId, 0); live(); run.awaitingFocus = false;
          } else if (!page.focused) {
            if (!run.config.continuous) throw new Error("Kohdistus vaihtui. Kirjoitus pysäytettiin.");
            await this.io.prepare(run.config.tabId, 0); live();
            continue;
          }
          if (page.cue.token !== run.sentToken) {
            const key = page.cue.key;
            const physical=page.cue.kind==="keyboard-star" && ["Tab","CapsLock","ShiftLeft","ShiftRight","BracketRight"].includes(page.cue.code);
            if (!physical && (typeof key !== "string" || Array.from(key).length !== 1 || !/^[a-zåäö0-9 .,;:!?+\-*/=()'"<>\n]$/iu.test(key))) {
              throw new Error("Tunnistettu näppäin ei kuulu tuettuihin näppäimiin.");
            }
            show("running", run.activeMs >= run.targetMs ? run.config.continuous ? "Aikatavoite täynnä, jatketaan" : "Aikatavoite täynnä, viimeistellään tehtävä" : "Kirjoittaa",
              {currentKey: key === " " ? "Välilyönti" : key === "\n" ? "Enter" : key.toUpperCase()});
            await this.io.sleep(characterDelay(run.config.speed), signal);
            await waitForResume();
            await this.io.guard(run.config.tabId, 0); live();
            await waitForResume();
            // Recheck AFTER every await that may have paused or changed the cue.
            const rawFresh = await this.io.snapshot(run.config.tabId, run.config); live();
            if (run.paused) continue;
            if(rawFresh.documentToken===page.documentToken)observeErrors(rawFresh);
            const fresh=selectStar(rawFresh);
            sample(fresh);
            if (!fresh.cue || fresh.cue.token !== page.cue.token || fresh.cue.key!==key || fresh.cue.code!==page.cue.code || fresh.documentToken !== page.documentToken) continue;
            if (!fresh.focused) {
              if (!run.config.continuous) throw new Error("Kohdistus vaihtui. Kirjoitus pysäytettiin.");
              run.awaitingFocus = true;
              continue;
            }
            observeErrors(fresh);
            const wrong = !run.mistakeAllowance && /^\d+$/.test(run.errors ?? "") ? run.mistakes?.choose(fresh.cue) : null;
            if (wrong) {
              run.mistakeAllowance={baseline:Number(run.errors),expires:this.io.now()+8000};
              run.mistakes.reset();
              await this.sendCharacter(run.config.tabId,wrong); live();
              run.lastActivity=this.io.now();
              this.publish({sent:this.status.sent+1});
              await this.io.sleep(240,signal);
              // Read again: a wrong letter may leave the cue in place, advance
              // it, or end the round. Never blindly send the old correct key.
              continue;
            }
            if(physical)await this.sendPhysicalKey(run.config.tabId,fresh.cue.code);
            else await this.sendCharacter(run.config.tabId, key);
            live();
            run.sentToken = fresh.cue.token;
            if(fresh.cue.kind==="keyboard-star") {
              run.starSent.set(fresh.cue.token,{at:this.io.now(),acknowledgedAt:null,missingSince:null});
              run.starPending={token:fresh.cue.token,progress:fresh.progress,at:this.io.now()};
            }
            run.mistakes?.correct();
            run.hasPlayed = true;
            run.lastActivity = this.io.now();
            this.publish({sent: this.status.sent + 1});
          } else show("waiting", "Odottaa uutta näppäintä");
        } else {
          const ended = page.complete || page.exerciseComplete || page.menu?.length || ["next", "replay", "lessons", "close"].includes(page.button?.kind);
          if (ended && run.hasPlayed && !run.completedRound) {
            run.completedRound = true;
            this.publish({rounds: this.status.rounds + 1, currentKey: null});
          }
          // Finish the current exercise before stopping at the time target.
          if (!run.config.continuous && ended && run.hasPlayed && run.activeMs >= run.targetMs && page.state !== "result" && !page.lessonComplete) break;
          let action = page.button;
          if (!action && page.menuScope === "levels" && page.menu?.length) {
            const last = run.levels.get(page.exerciseToken);
            const wanted = last ? last + 1 : page.recommendedLevel || 1;
            const chosen = page.menu.find(item => item.number === wanted) || page.menu[0];
            action = {...chosen, exerciseToken: page.exerciseToken, delayMs: 600};
          }
          if (!action && page.menu?.length) {
            const unfinished = page.menu.filter((item) => !item.completed).sort((a, b) => (a.number || Infinity) - (b.number || Infinity));
            if (page.menuScope === "lessons" && !unfinished.length) {
              if (run.config.continuous) {
                show("waiting", "Kaikki oppitunnit suoritettu, odotetaan uusia", {currentKey: null});
                run.lastActivity = this.io.now();
                await this.io.sleep(1000, signal);
                continue;
              }
              run.completionReason = "course";
              break;
            }
            action = (page.menuScope === "lessons" ? unfinished[0] : unfinished.find((item) => !run.visited.has(item.token))) || unfinished[0] ||
              page.menu.find((item) => !run.visited.has(item.token));
            if (!action) {
              run.visited.clear(); run.cycle++;
              this.publish({cycle: run.cycle});
              action = page.menu.find((item) => !item.completed) || page.menu[0];
            }
          }
          if (action) {
            const delay = action.delayMs ?? (action.key === " " ? 1200 : 0);
            const candidateToken=page.state === "instruction" && action.key === " " ? `${page.documentToken}:instruction-space` : action.token;
            if (run.actionCandidate?.token !== candidateToken) run.actionCandidate = {token: candidateToken, since: this.io.now()};
            if (this.io.now() - run.actionCandidate.since < delay) {
              show("waiting", "Odottaa näkymän latautumista");
              await this.io.sleep(80, signal);
              continue;
            }
            show("waiting", action.kind === "close" ? "Palataan oppitunteihin" : action.key === " " ? "Jatketaan harjoitusta" :
              action.kind === "level" ? `Aloitetaan pelitaso ${action.number}` : action.kind === "start" ? "Aloitetaan harjoitus" : action.kind === "replay" ? "Aloitetaan harjoitus uudelleen" : "Siirrytään seuraavaan");
            await waitForResume();
            const requested={...action,sourceState:page.state,documentToken:page.documentToken};
            const clicked = await this.io.click(run.config.tabId, requested, run.config, signal); live();
            if (clicked !== false) {
              run.pendingAction = {...requested, at: this.io.now(), attempts: 1};
              run.lastActivity = this.io.now();
            }
            run.awaitingFocus = true;
          } else if (page.state === "round-ready") {
            show("waiting", this.io.now()-run.lastActivity > 6000 ? "Kierros ei edennyt käynnistyksen jälkeen" : "Odottaa seuraavaa näppäintä", {currentKey:null});
            await this.io.sleep(300,signal);
            continue;
          } else {run.actionCandidate = null; show("waiting", page.state === "loading" ? "Peli latautuu" : page.state === "ambiguous" ? "Odottaa selvää näppäintä" : "Odottaa peliä");}
        }
        await this.io.sleep(80, signal);
      }
      this.publish({state: "done", activeMs: Math.floor(run.activeMs), message: run.completionReason === "course" ? "Kaikki oppitunnit suoritettu" : "Harjoittelutavoite täynnä", currentKey: null});
    } catch (error) {
      this.publish(signal.aborted || error.name === "AbortError" ? {state: "stopped", activeMs: Math.floor(run.activeMs), message: "Pysäytetty", currentKey: null} :
        {state: "error", activeMs: Math.floor(run.activeMs), message: error.message || "Automaattinen kirjoitus keskeytyi.", error: true, currentKey: null});
    } finally {
      if (attached) await this.io.detach(run.config.tabId).catch(() => {});
      if (this.current === run) this.current = null;
    }
  }
}
