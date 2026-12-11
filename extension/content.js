(() => {
  if (globalThis.__nappisAfkContent) return;
  globalThis.__nappisAfkContent = true;

  const selected = {source: null, target: null, next: null};
  const documentId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  let cancelPicker = null;
  let previousTabIndex = null;
  const normalize = (value) => String(value ?? "").replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").normalize("NFC");
  const query = (selector) => {
    try {return selector ? document.querySelector(selector) : null;} catch {return null;}
  };
  const visible = (element) => !!element && element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility !== "hidden" && getComputedStyle(element).display !== "none";
  const targetElement = () => query(selected.target);
  const sourceElement = () => query(selected.source);
  const nextElement = () => query(selected.next);

  function editableSafe(element) {
    if (!element || ["HTML", "BODY"].includes(element.tagName)) return false;
    const form = element.closest("form");
    if (form?.querySelector('input[type="password"]')) return false;
    if (element.querySelector('input[type="password"]')) return false;
    if (element.tagName === "INPUT" && !["text", "search"].includes(element.type)) return false;
    if (element.disabled || element.readOnly) return false;
    return visible(element);
  }

  function textFrom(element) {
    if (!element || ["INPUT", "TEXTAREA", "CANVAS"].includes(element.tagName)) return "";
    // Read only the chosen text block. Do not strip spaces or line breaks.
    return normalize(element.innerText ?? element.textContent);
  }

  function signature() {
    return `:${textFrom(sourceElement())}`;
  }

  function inspect() {
    const source = sourceElement();
    const target = targetElement();
    return {
      text: textFrom(source),
      targetReady: editableSafe(target),
      sourceReady: !!source,
      nextReady: !!nextElement(),
      canvas: document.querySelectorAll("canvas").length > 0 && !source,
      documentId,
      foreignFrames: Array.from(document.querySelectorAll("iframe")).filter((frame) => {
        try {return new URL(frame.src, location.href).origin !== location.origin;} catch {return false;}
      }).length,
      signature: signature()
    };
  }

  function selectorFor(element) {
    if (element.id && query(`#${CSS.escape(element.id)}`) === element) return `#${CSS.escape(element.id)}`;
    const parts = [];
    while (element && element.tagName !== "HTML") {
      const siblings = Array.from(element.parentElement?.children ?? []).filter((sibling) => sibling.tagName === element.tagName);
      parts.unshift(`${element.tagName.toLowerCase()}:nth-of-type(${siblings.indexOf(element) + 1})`);
      if (element.parentElement?.id) {
        parts.unshift(`#${CSS.escape(element.parentElement.id)}`);
        break;
      }
      element = element.parentElement;
    }
    return parts.join(" > ");
  }

  function pick(kind) {
    cancelPicker?.();
    const box = document.createElement("div");
    box.dataset.naPicker = "1";
    Object.assign(box.style, {position: "fixed", pointerEvents: "none", border: "2px solid #212121", borderRadius: "8px", zIndex: "2147483646"});
    const hint = document.createElement("div");
    hint.dataset.naPicker = "1";
    hint.textContent = {source: "Select the exercise text. Press Esc to cancel.", target: "Select the typing area. Press Esc to cancel.", next: "Select the next exercise button. Press Esc to cancel."}[kind];
    Object.assign(hint.style, {position: "fixed", bottom: "24px", left: "50%", transform: "translateX(-50%)", padding: "14px 20px", background: "#212121", color: "#fff", borderRadius: "18px", font: "14px system-ui", zIndex: "2147483647", pointerEvents: "none", boxShadow: "0 8px 30px #0003"});
    document.documentElement.append(box, hint);
    let current = null;
    const cleanup = () => {
      document.removeEventListener("pointermove", move, true);
      document.removeEventListener("click", click, true);
      document.removeEventListener("keydown", key, true);
      box.remove(); hint.remove(); current = null; cancelPicker = null;
    };
    const move = (event) => {
      let element = event.target;
      if (!(element instanceof Element) || element.closest("[data-na-picker]")) return;
      if (kind === "next") element = element.closest('button, a, [role="button"]') || element;
      if (kind === "source" && (element.innerText ?? "").length <= 1 && element.parentElement) element = element.parentElement;
      current = element;
      const rect = element.getBoundingClientRect();
      Object.assign(box.style, {left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`});
    };
    const click = (event) => {
      event.preventDefault(); event.stopImmediatePropagation();
      move(event);
      if (!current) return;
      if (kind === "target" && !editableSafe(current)) {
        hint.textContent = "Select the exercise typing area."; return;
      }
      if (kind === "source" && !textFrom(current).length) {
        hint.textContent = "Cannot read text from this area."; return;
      }
      selected[kind] = selectorFor(current);
      cleanup();
      chrome.runtime.sendMessage({type: "selectionChanged"}).catch(() => {});
    };
    const key = (event) => {if (event.key === "Escape") {event.preventDefault(); event.stopImmediatePropagation(); cleanup();}};
    document.addEventListener("pointermove", move, true);
    document.addEventListener("click", click, true);
    document.addEventListener("keydown", key, true);
    cancelPicker = cleanup;
    return {ok: true};
  }

  function restoreTarget() {
    if (previousTabIndex) {
      const {element, value} = previousTabIndex;
      if (value === null) element.removeAttribute("tabindex"); else element.setAttribute("tabindex", value);
      previousTabIndex = null;
    }
  }

  function focusTarget() {
    const target = targetElement();
    if (!editableSafe(target)) throw new Error("Select the typing area.");
    restoreTarget();
    if (!["INPUT", "TEXTAREA"].includes(target.tagName) && !target.isContentEditable && !target.hasAttribute("tabindex")) {
      previousTabIndex = {element: target, value: target.getAttribute("tabindex")};
      target.setAttribute("tabindex", "-1");
    }
    target.focus({preventScroll: true});
    if (document.activeElement !== target) {
      throw new Error("Could not focus the typing area.");
    }
    return {ok: true};
  }

  function guard() {
    const target = targetElement();
    if (!editableSafe(target)) throw new Error("Typing area removed. Select it again.");
    if (document.activeElement !== target) {
      throw new Error("Focus changed. Session stopped.");
    }
    return {ok: true};
  }

  function nextPoint() {
    const button = nextElement();
    if (!visible(button) || button.disabled || button.getAttribute("aria-disabled") === "true") return null;
    button.scrollIntoView({block: "center", behavior: "instant"});
    const rect = button.getBoundingClientRect();
    let x = rect.left + rect.width / 2;
    let y = rect.top + rect.height / 2;
    let context = window;
    try {
      while (context !== context.top) {
        const frame = context.frameElement;
        if (!frame) throw new Error();
        const outer = frame.getBoundingClientRect();
        x += outer.left + frame.clientLeft; y += outer.top + frame.clientTop;
        context = context.parent;
      }
    } catch {throw new Error("The next button is in an unsupported frame.");}
    return {x, y};
  }

  function diagnostics() {
    // No text, input values, IDs, hrefs, cookies, account details or page HTML.
    const counts = {};
    document.querySelectorAll("*").forEach((element) => {counts[element.tagName.toLowerCase()] = (counts[element.tagName.toLowerCase()] || 0) + 1;});
    return {
      version: "0.1.1",
      hostname: location.hostname || "local-file",
      tags: counts,
      canvases: Array.from(document.querySelectorAll("canvas")).map((canvas) => ({width: canvas.width, height: canvas.height})),
      iframeCount: document.querySelectorAll("iframe").length,
      iframeOrigins: Array.from(document.querySelectorAll("iframe")).map((frame) => {
        try {return new URL(frame.src, location.href).origin;} catch {return "unknown";}
      }),
      sourceSelected: !!selected.source,
      targetSelected: !!selected.target,
      nextSelected: !!selected.next,
    };
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || message.channel !== "nappis") return;
    try {
      const actions = {inspect, focus: focusTarget, guard, nextPoint, diagnostics,
        cleanup: () => {restoreTarget(); cancelPicker?.(); return {ok: true};},
        pick: () => pick(message.kind)};
      const action = actions[message.action];
      if (!action) return;
      respond({ok: true, data: action()});
    } catch (error) {respond({ok: false, error: error.message});}
  });
})();
