/**
 * Executed in MAIN, using the applet DOM confirmed by the uploaded index.html.
 * Reads the visible display list and its displayed counters only.
 * Keep this function self-contained: Chrome serializes it for executeScript.
 */
export function readGame(options = {}) {
  const host = window;
  const result = {detected: false, ready: false, source: null, cue: null, button: null, menu: [], complete: false};
  const norm = (s) => String(s ?? "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim().normalize("NFC");
  const isVisible = (el) => {
    if (!el || !el.getClientRects().length) return false;
    const style = el.ownerDocument.defaultView.getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden";
  };
  const allowedLabel = (s) => /^[a-zåäö0-9.,;:!?+\-*/=()'"<>]$/i.test(s) || /^(välilyönti|space|enter|↵)$/i.test(s);
  const keyOf = (s) => /^(välilyönti|space)$/i.test(s) ? " " : /^(enter|↵)$/i.test(s) ? "\n" : s.toLowerCase();
  const offset = (view) => {
    let x = 0, y = 0, scaleX = 1, scaleY = 1;
    while (view !== host) {
      const frame = view.frameElement;
      if (!frame) return null;
      const r = frame.getBoundingClientRect();
      const sx = r.width / (frame.offsetWidth || r.width);
      const sy = r.height / (frame.offsetHeight || r.height);
      x = r.left + frame.clientLeft * sx + x * sx;
      y = r.top + frame.clientTop * sy + y * sy;
      scaleX *= sx; scaleY *= sy;
      view = view.parent;
    }
    return {x, y, scaleX, scaleY};
  };
  const pointFor = (rect, view) => {
    const o = offset(view);
    return o ? {x: o.x + (rect.left + rect.width / 2) * o.scaleX,
      y: o.y + (rect.top + rect.height / 2) * o.scaleY} : null;
  };
  const findDOMButtons = (doc) => Array.from(doc.querySelectorAll('button, a, [role="button"]')).filter((el) =>
    isVisible(el) && !el.disabled && el.getAttribute("aria-disabled") !== "true");
  const actionKind = (label) => /^(uudelleen|yritä uudelleen|harjoittele uudelleen|pelaa uudelleen|restart|retry|try again|play again)(\s|$)/i.test(label) ? "replay" :
    /^(aloita|pelaa|start|play)(\s|$)/i.test(label) ? "start" :
    /^(jatka|seuraava|continue|next)(\s|$)/i.test(label) ? "next" :
    /^(oppitunnit|takaisin oppitunteihin|lessons|back to lessons)$/i.test(label) ? "lessons" : null;
  const viewport = {width: host.innerWidth, height: host.innerHeight};
  result.viewport = viewport;

  let applet = host.document.querySelector("iframe#applet");
  let view = host;
  if (applet) {
    if (!isVisible(applet)) return {...result, detected: true, state: "loading"};
    result.detected = true;
    try {view = applet.contentWindow; void view.document.documentElement;} catch {
      return {...result, state: "unavailable", reason: "Pelin iframe ei ole samassa domainissa."};
    }
  }
  const doc = view.document;
  const canvas = doc.querySelector("#canvasNav");
  const input = doc.querySelector("#keysTaker");
  if (!canvas || !input || !isVisible(canvas)) {
    // Parent lesson links are followed only inside the course chosen at start.
    if (options.course) {
      const prefix = `/applet/${options.course}/`;
      for (const el of findDOMButtons(host.document)) {
        if (/(^|\s)(locked|disabled)(\s|$)/i.test(el.className) || /lukittu|locked/i.test(norm(el.textContent))) continue;
        let pathname = null;
        let number = Number.parseInt(norm(el.querySelector?.(".num")?.textContent ?? el.textContent), 10);
        if (el.href) {
          try {const u = new URL(el.href, host.location.href);
            if (u.origin === host.location.origin && u.pathname.startsWith(prefix)) pathname = u.pathname;
          } catch {}
        } else if (el.matches?.(".lesson-box")) {
          // The uploaded Vue bundle confirms Lesson's course_key and lesson_key
          // props. Read these two display identifiers, never getUser/flashvars.
          const component = el.closest(".lesson-card-item")?.__vue__;
          if (component?.$options?.name === "Lesson" && component.course_key === options.course &&
              /^[a-z0-9_-]+$/i.test(component.lesson?.lesson_key ?? "")) {
            pathname = prefix + component.lesson.lesson_key;
            number = Number.parseInt(component.lesson.num ?? component.lesson.lesson_num, 10) || number;
          }
        }
        if (pathname) result.menu.push({token: `lesson:${pathname}`, label: norm(el.textContent), kind: "menu", number,
          point: pointFor(el.getBoundingClientRect(), host), href: new URL(pathname, host.location.href).href,
          completed: /(^|\s)(completed|done)(\s|$)/i.test(el.className) ||
            !!el.querySelector?.('[src*="lesson-done"], [href*="lesson-done"], [data-completed="true"]')});
      }
      result.menu.sort((a, b) => Number(a.completed) - Number(b.completed) || (a.number || Infinity) - (b.number || Infinity));
      if (result.menu.length) return {...result, detected: true, ready: true, state: "menu", source: "dom", menuScope: "lessons"};
      if (host.location.pathname === "/studying") return {...result, detected: true, state: "loading", reason: "Tämän kurssin avointa oppituntia ei löytynyt."};
    }
    return {...result, state: result.detected ? "loading" : "unavailable"};
  }
  result.detected = result.ready = true;
  result.profile = "CreateJS-näppäinpeli";
  result.focused = doc.activeElement === input && (view === host || host.document.activeElement === applet);
  result.documentToken = `${view.location.href}:${view.performance?.timeOrigin ?? 0}`;
  const canvasRect = canvas.getBoundingClientRect();
  if (canvasRect.width < 200 || canvasRect.height < 100 || !canvas.width || !canvas.height) return {...result, state: "loading"};
  const toPoint = (r) => pointFor({left: canvasRect.left + r.x * canvasRect.width / canvas.width,
    top: canvasRect.top + r.y * canvasRect.height / canvas.height,
    width: r.width * canvasRect.width / canvas.width, height: r.height * canvasRect.height / canvas.height}, view);

  const dataSlot = (object, name) => {
    if (!object || !["object", "function"].includes(typeof object)) return undefined;
    try {return Object.getOwnPropertyDescriptor(object, name)?.value;} catch {return undefined;}
  };
  const isStage = (object) => dataSlot(object, "canvas") === canvas && Array.isArray(dataSlot(object, "children"));
  let stage = null;
  const pending = [];
  const seen = new WeakSet();
  for (const name of ["stage", "stageNav", "_stage", "exportRoot", "_model"]) {
    const d = Object.getOwnPropertyDescriptor(view, name);
    if (d && "value" in d && d.value && typeof d.value === "object") pending.push([d.value, 0]);
  }
  const ticker = dataSlot(dataSlot(view, "createjs"), "Ticker");
  const ticks = dataSlot(dataSlot(ticker, "_listeners"), "tick");
  if (ticks) pending.push([ticks, 0]);
  // A Stage may be exported under another global name; inspect data slots only.
  for (const name of Object.getOwnPropertyNames(view)) {
    let d;
    try {d = Object.getOwnPropertyDescriptor(view, name);} catch {continue;}
    const v = d?.value;
    if (v && typeof v === "object" && v !== view && isStage(v)) {stage = v; break;}
  }
  for (let visited = 0; !stage && pending.length && visited < 2500; visited++) {
    const [value, depth] = pending.shift();
    if (!value || typeof value !== "object" || seen.has(value) || value === view || value === doc || dataSlot(value, "nodeType")) continue;
    seen.add(value);
    if (isStage(value)) {stage = value; break;}
    if (depth >= 5) continue;
    const slots = Object.getOwnPropertyDescriptors(value);
    for (const [name, slot] of Object.entries(slots)) {
      if (/parent|ownerDocument|window|document|flashvars|request|token|storage|account|user/i.test(name)) continue;
      if ("value" in slot && slot.value && typeof slot.value === "object") pending.push([slot.value, depth + 1]);
    }
  }

  result.source = stage ? "createjs" : "canvas";
  const nodes = [];
  const texts = [];
  const visibleNodes = new WeakSet();
  const stack = stage ? [[stage, 1]] : [];
  for (let visited = 0; stack.length && visited < 6000; visited++) {
    const [node, alpha] = stack.pop();
    if (!node || typeof node !== "object" || visibleNodes.has(node) || node.visible === false) continue;
    visibleNodes.add(node);
    const opacity = alpha * (typeof node.alpha === "number" ? node.alpha : 1);
    if (opacity < 0.15 || node.scaleX === 0 || node.scaleY === 0) continue;
    nodes.push(node);
    if (typeof node.text === "string" && norm(node.text)) texts.push({node, label: norm(node.text)});
    for (const child of node.children ?? []) stack.push([child, opacity]);
  }
  const boundsMemo = new WeakMap();
  const union = (a, b) => {
    if (!a) return b; if (!b) return a;
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return {x, y, width: Math.max(a.x + a.width, b.x + b.width) - x,
      height: Math.max(a.y + a.height, b.y + b.height) - y};
  };
  const transformed = (node, r) => {
    if (!r || ![r.x, r.y, r.width, r.height].every(Number.isFinite)) return null;
    let m;
    try {m = node.getConcatenatedMatrix();} catch {return null;}
    if (!m || ![m.a, m.b, m.c, m.d, m.tx, m.ty].every(Number.isFinite)) return null;
    const points = [[r.x, r.y], [r.x + r.width, r.y], [r.x, r.y + r.height], [r.x + r.width, r.y + r.height]]
      .map(([x, y]) => [m.a * x + m.c * y + m.tx, m.b * x + m.d * y + m.ty]);
    const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    return {x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y};
  };
  const boundsOf = (node, depth = 0) => {
    if (!visibleNodes.has(node) || depth > 12) return null;
    if (boundsMemo.has(node)) return boundsMemo.get(node);
    let r = null;
    try {const own = node.getBounds?.(); if (own) r = transformed(node, own);} catch {}
    if (node.graphics) {
      const commands = [...(node.graphics._instructions ?? []), ...(node.graphics._activeInstructions ?? [])];
      for (const c of commands) {
        if (Number.isFinite(c.radius) && Number.isFinite(c.x) && Number.isFinite(c.y)) {
          r = union(r, transformed(node, {x: c.x - c.radius, y: c.y - c.radius, width: c.radius * 2, height: c.radius * 2}));
        } else if ([c.x, c.y, c.w, c.h].every(Number.isFinite)) {
          r = union(r, transformed(node, {x: c.x, y: c.y, width: c.w, height: c.h}));
        }
      }
    }
    for (const child of node.children ?? []) r = union(r, boundsOf(child, depth + 1));
    boundsMemo.set(node, r);
    return r;
  };
  const textBounds = (node) => {try {return transformed(node, node.getBounds());} catch {return null;}};
  // The supplied screenshots have stable result/finished-lesson headers.
  // Tiny foreground masks also recognize headers drawn as bitmaps. They do
  // not include account data and are never used to choose a gameplay key.
  const motorProfile = /^TMIT3-/i.test(options.course ?? "") || /\/applet\/TMIT3-/i.test(host.location.pathname);
  const startCaptionMask="000000000000000000000000000000000000000000000000000000000000000002100000300000023471032012350000035608596576434565964758784900000369067aa567719595a75755757a2000037709698456607674837754467842200610040000000000000530000000000000000000000000000000000000000000";
  const screenMask = (kind) => {
    if (!motorProfile) return false;
    const templates = {
      results: {rect: [380, 54, 92, 44], grid: [16, 8], mask: "00000000000000000242210143000000015284260652452000334235234324200042462450625360002332156246423000212444225145000000000000000000"},
      lessonDone: {rect: [656, 4, 72, 74], grid: [12, 12], mask: "00000000222000222223565002000037ff402004317ffc60258a89cfb5004abfd9fbc5005fcaffccf5005ffebeaff5004fffd9fff4000cffffffc000002222220000000000000000"},
      instruction: {rect: [276, 232, 265, 38], grid: [32, 8], mask: "0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000008971200031101111000200024322132072657866985689890878757889888740ab9255345425544436444345583444403620000000000000000000000000000000000000000000000000000000000000"},
      levels: {rect: [352, 202, 152, 38], grid: [20, 6], mask: "000001100000000000000426465a2240b22423000194a667689065897700005173355260454735000000000000000000000000000000000000000000"},
      overview: {rect: [10, 8, 80, 76], grid: [10, 10], mask: "0001510000014bfc400029fffffa104ffc6cff404ffeb7ff404ffe4dff404ffa69ff4029fffffa10014bfc40000001410000"},
      roundsDone: {rect: [306, 120, 246, 36], grid: [30, 6], mask: "000000000000000000000000000000000000000000000000000000000000044224422331111241113041314110091a396647577677756a6058855620025726352353323634564145324700000000000000000000000000000300"},
      startPrompt: {rect: [140, 196, 282, 43], grid: [32, 8], mask: "000000000000000000000000000000000000000000000000000000000000000000200000030000003467005004223000005732a577969165668757a6a974800000596259a766b3559887684858479000005642957444822475646274345562320050012000000000000000060000000000000000000000000000000000000000000"},
      startPromptRight: {rect: [110, 215, 282, 43], grid: [32, 8], mask: startCaptionMask}
    };
    const t = templates[kind], sx = canvas.width / 940, sy = canvas.height / 550;
    const [cols, rows] = t.grid;
    let ctx;
    try {ctx = canvas.getContext("2d");} catch {return false;}
    if (!ctx?.getImageData) return false;
    const expected = Array.from(t.mask, (c) => Number.parseInt(c, 16) / 15);
    const expectedMass = expected.reduce((a, b) => a + b, 0);
    const width = Math.round(t.rect[2] * sx), height = Math.round(t.rect[3] * sy);
    if (width < cols || height < rows) return false;
    const padX = Math.ceil(3 * sx), padY = Math.ceil(3 * sy);
    const left = Math.round(t.rect[0] * sx) - padX, top = Math.round(t.rect[1] * sy) - padY;
    const scanWidth = width + padX * 2, scanHeight = height + padY * 2;
    let data;
    try {data = ctx.getImageData(left, top, scanWidth, scanHeight).data;} catch {return false;}
    for (const dy of [0, -3, 3]) for (const dx of [0, -3, 3]) {
      const offsetX = Math.round((t.rect[0] + dx) * sx) - left;
      const offsetY = Math.round((t.rect[1] + dy) * sy) - top;
      let difference = 0, mass = 0;
      for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
        let hits = 0, count = 0;
        for (let y = Math.floor(row * height / rows); y < Math.floor((row + 1) * height / rows); y++) {
          for (let x = Math.floor(col * width / cols); x < Math.floor((col + 1) * width / cols); x++) {
            const i = ((y + offsetY) * scanWidth + x + offsetX) * 4, r = data[i], g = data[i + 1], b = data[i + 2];
            if (data[i + 3] > 70 && (kind.startsWith("startPrompt") ? Math.min(r,g,b)>210 : ["results", "levels", "roundsDone"].includes(kind) ? r * .299 + g * .587 + b * .114 < 145 :
                g > (["instruction", "overview"].includes(kind) ? 65 : 90) && g > r * 1.15 && r < 190 && b < 190)) hits++;
            count++;
          }
        }
        const value = hits / count;
        mass += value; difference += Math.abs(value - expected[row * cols + col]);
      }
      if (mass > expectedMass * .65 && mass < expectedMass * 1.5 && difference / expected.length < .085) return true;
    }
    return false;
  };
  const labels = texts.map(({label}) => label);
  const has = (pattern) => labels.some((label) => pattern.test(label));
  const pixels = (x, y, w, h) => {
    try {return canvas.getContext("2d").getImageData(Math.round(x * canvas.width / 940), Math.round(y * canvas.height / 550),
      Math.max(1, Math.round(w * canvas.width / 940)), Math.max(1, Math.round(h * canvas.height / 550)));} catch {return null;}
  };
  const fingerprint = (rect) => {
    const image = pixels(...rect);
    if (!image) return labels.join("|");
    let hash = 2166136261;
    for (let i = 0; i < image.data.length; i += 64) hash = Math.imul(hash ^ (image.data[i] >> 4) ^ ((image.data[i + 1] >> 4) << 4), 16777619);
    return String(hash >>> 0);
  };
  const colourFraction = (rect, predicate) => {
    const image = pixels(...rect);
    if (!image) return null;
    let count = 0;
    for (let i = 0; i < image.data.length; i += 4) if (image.data[i + 3] > 70 && predicate(image.data[i], image.data[i + 1], image.data[i + 2])) count++;
    return count / (image.data.length / 4);
  };
  const components = (image, predicate) => {
    if (!image?.data || !image.width || !image.height) return [];
    const {width,height,data}=image,mask=new Uint8Array(width*height),queue=new Int32Array(mask.length),found=[];
    for(let i=0;i<mask.length;i++) mask[i]=data[i*4+3]>70 && predicate(data[i*4],data[i*4+1],data[i*4+2]) ? 1 : 0;
    for(let seed=0;seed<mask.length;seed++) {
      if(!mask[seed])continue;
      let head=0,end=1,left=width,right=0,top=height,bottom=0;
      queue[0]=seed;mask[seed]=0;
      while(head<end) {
        const p=queue[head++],x=p%width,y=Math.floor(p/width);
        left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        for(const n of [x>0?p-1:-1,x+1<width?p+1:-1,y>0?p-width:-1,y+1<height?p+width:-1]) {
          if(n>=0 && mask[n]){mask[n]=0;queue[end++]=n;}
        }
      }
      if(end>=40*canvas.width/940*canvas.height/550)found.push({x:left,y:top,width:right-left+1,height:bottom-top+1,count:end});
    }
    return found;
  };
  const matchesShape = (image, rect, predicate, mask) => {
    if(rect.width<12 || rect.height<12)return false;
    let difference=0,mass=0,expectedMass=0;
    for(let row=0;row<12;row++)for(let col=0;col<12;col++) {
      let hits=0,count=0;
      for(let y=rect.y+Math.floor(row*rect.height/12);y<rect.y+Math.floor((row+1)*rect.height/12);y++) {
        for(let x=rect.x+Math.floor(col*rect.width/12);x<rect.x+Math.floor((col+1)*rect.width/12);x++) {
          const i=(y*image.width+x)*4;
          if(image.data[i+3]>70 && predicate(image.data[i],image.data[i+1],image.data[i+2]))hits++;
          count++;
        }
      }
      const value=hits/count,expected=parseInt(mask[row*12+col],16)/15;
      difference+=Math.abs(value-expected);mass+=value;expectedMass+=expected;
    }
    return difference/144<.12 && mass>expectedMass*.65 && mass<expectedMass*1.45;
  };
  const resultText = has(/^pisteet$/i) && (has(/^tulos$/i) || has(/^osumaa$/i) && has(/^virhettä$/i));
  // Used balloons may still be red on the "Mahtavaa!" card. Its explicit
  // completed-rounds message wins over balloon counts and replay controls.
  if (/kaikki\s+kierrokset\s+tehty/i.test(labels.join(" ")) || screenMask("roundsDone")) {
    return {...result,state:"round-complete",exerciseComplete:true,roundsRemaining:0,
      button:{kind:"next",key:" ",label:"Kaikki kierrokset tehty, jatka",token:`${result.documentToken}:rounds-done:${fingerprint([306,120,246,36])}`,delayMs:1200}};
  }
  const headerLabels = texts.filter(({node}) => {const b = textBounds(node); return b && b.x > canvas.width * .66 && b.y < canvas.height * .18;})
    .sort((a, b) => textBounds(a.node).y - textBounds(b.node).y).map(({label}) => label).join(" ");
  const lessonFinished = /oppitunti\s+suoritettu/i.test(headerLabels) || screenMask("lessonDone");
  if (lessonFinished) {
    const close = nodes.map((node) => ({node, bounds: boundsOf(node)})).filter(({node, bounds: b}) =>
      b && node.mouseEnabled !== false && (node.cursor === "pointer" || node._listeners?.click?.length || /^(btn[_-]?)?(close|exit)(button)?$/i.test(node.name ?? "")) &&
      b.width >= 15 && b.width < canvas.width * .12 && b.height >= 15 && b.height < canvas.height * .18 &&
      b.x + b.width / 2 > canvas.width * .90 && b.y + b.height / 2 < canvas.height * .15)
      .sort((a, b) => Math.abs(a.bounds.x + a.bounds.width / 2 - canvas.width * .966) - Math.abs(b.bounds.x + b.bounds.width / 2 - canvas.width * .966))[0];
    result.lessonComplete = result.complete = true;
    result.button = {kind: "close", label: "Sulje valmis oppitunti", token: `${result.documentToken}:lesson-complete`,
      point: toPoint(close?.bounds ?? {x: canvas.width * .966, y: canvas.height * .060, width: 0, height: 0})};
    return {...result, state: "lesson-complete"};
  }
  const levelChooser = has(/^valitse\s+taso$/i) || screenMask("levels");
  if (levelChooser) {
    const remainingText = labels.join(" ").match(/(\d+)\s+kierro(?:sta|s)\s+jäljellä/i);
    let remaining = remainingText ? Number(remainingText[1]) : null;
    if (remaining === null) {
      // Red balloon columns form distinct runs. Grey used balloons do not count.
      const image = pixels(328, 140, 200, 55);
      if (image) {
        remaining = 0;
        let run = 0;
        for (let x = 0; x <= image.width; x++) {
          let red = 0;
          if (x < image.width) for (let y = 0; y < image.height; y++) {
            const i = (y * image.width + x) * 4, r = image.data[i], g = image.data[i + 1], b = image.data[i + 2];
            if (r > 140 && r > g * 1.5 && r > b * 1.2) red++;
          }
          if (red > image.height * .12) run++;
          else {if (run >= Math.max(4, image.width * .025)) remaining++; run = 0;}
        }
      }
    }
    const exerciseToken = `${result.documentToken}:exercise:${fingerprint([265, 45, 345, 52])}`;
    const scene = `${exerciseToken}:remaining:${remaining ?? "unknown"}`;
    if (remaining === 0) return {...result, state: "round-complete", roundsRemaining: 0, exerciseComplete: true,
      button: {kind: "next", key: " ", label: "Kaikki kierrokset tehty, jatka", token: `${scene}:space`, delayMs: 1200}};
    const positions = [[310,285],[422,285],[534,285],[534,385],[422,385],[310,385]];
    const levelNodes = nodes.filter(node => node.mouseEnabled !== false && (node.cursor === "pointer" || node._listeners?.click?.length))
      .map(node => ({node, bounds: boundsOf(node)})).filter(({bounds:b}) => b && b.width >= 30 && b.width < canvas.width * .12 && b.y > canvas.height * .40);
    const recommended = positions.findIndex(([x,y]) => (colourFraction([x-32,y-32,64,64], (r,g,b) => r>180 && g>90 && g<220 && b<110) ?? 0) > .055) + 1;
    result.menu = positions.map(([x,y], index) => {
      const closest = levelNodes.find(({bounds:b}) => Math.hypot(b.x+b.width/2-x*canvas.width/940,b.y+b.height/2-y*canvas.height/550) < canvas.width*.035);
      return {kind: "level", number: index+1, label: `Pelitaso ${index+1}`, token: `${scene}:level:${index+1}`,
        point: toPoint(closest?.bounds ?? {x:x*canvas.width/940,y:y*canvas.height/550,width:0,height:0})};
    });
    return {...result, state: "level-menu", menuScope: "levels", exerciseToken, roundsRemaining: remaining, recommendedLevel: recommended || 1};
  }
  const overviewText = texts.filter(({node}) => {const b=textBounds(node);return b && b.x<canvas.width*.65;})
    .map(({label})=>label).join(" ");
  const markers = motorProfile ? [[115,169],[108,240],[120,311],[135,382]].map(([x,y]) => {
      const rect=[x-18,y-18,36,36];
      const green=colourFraction(rect,(r,g,b)=>g>90 && g>r*1.15 && r<190 && b<190);
      const grey=colourFraction(rect,(r,g,b)=>Math.min(r,g,b)>85 && Math.max(r,g,b)<200 && Math.max(r,g,b)-Math.min(r,g,b)<24);
      const orange=colourFraction(rect,(r,g,b)=>r>180 && g>65 && g<200 && b<105);
      return green>.15 ? "done" : orange>.08 ? "active" : grey>.2 ? "pending" : "empty";
    }) : [];
  const highlightedExercise=markers.indexOf("active")+1;
  const highlightedOverview = highlightedExercise>0 && markers.some(marker=>marker==="pending"||marker==="done") &&
    (colourFraction([30,15,35,55],(r,g,b)=>g>90&&g>r*1.15&&r<190&&b<190)??0)>.3;
  const overview = /(?:kotirivi|ylärivi|alarivi|etusormet)/i.test(overviewText) && /(?:oikean käden|vasemman käden|molemmat kädet)/i.test(overviewText) || highlightedOverview || screenMask("overview");
  if (overview) {
    const allDone = markers.includes("done") && !markers.includes("pending") && !highlightedExercise;
    if (allDone) return {...result, state:"lesson-complete", lessonComplete:true, complete:true,
      button:{kind:"close", label:"Sulje valmis oppitunti",token:`${result.documentToken}:lesson-complete`,
        point:toPoint({x:canvas.width*.966,y:canvas.height*.060,width:0,height:0}),delayMs:1200}};
    return {...result,state:"lesson-overview",highlightedExercise:highlightedExercise||null,button:{kind:"next",key:" ",label:"Aloita korostettu harjoitus",
      token:`${result.documentToken}:overview:${markers.join("-")}:${fingerprint([92,130,75,285])}`,delayMs:1200}};
  }
  if (resultText || screenMask("results")) {
    const numbers = labels.filter((label) => /^\d+$/.test(label)).join("|");
    result.button = {kind: "next", label: "Jatka välilyönnillä", key: " ", token: `${result.documentToken}:results:${numbers}`, delayMs: 1200};
    return {...result, state: "result", exerciseComplete: true};
  }
  // Instruction screens contain static keyboard letters. Read their explicit
  // Space prompt before looking for a gameplay cue. Bitmap prompts are matched
  // only against the verified Motoriset taidot instruction banner.
  const spacePrompt = /(?:paina|painamalla|press)[^.]{0,80}(?:välilyönti|välilyönni|space)/i.test(labels.join(" "));
  const greenSpaceCaption = () => {
    if (!motorProfile) return false;
    // The verified green "Kun olet valmis, paina välilyöntiä" caption can
    // move vertically as the instruction text grows. Match its glyphs after
    // locating a short green text line, instead of relying on one fixed y.
    const image=pixels(300,180,260,170);
    if(!image?.width||!image?.data)return false;
    const {width,height,data}=image,sx=canvas.width/940,sy=canvas.height/550;
    const green=(x,y)=>{const i=(y*width+x)*4;return data[i+3]>70&&data[i+1]>65&&data[i+1]>data[i]*1.15&&data[i]<190&&data[i+2]<190;};
    const groups=[];
    for(let y=0;y<height;y++) {
      let count=0;for(let x=0;x<width;x++)if(green(x,y))count++;
      if(count<5*sx)continue;
      const last=groups.at(-1);
      if(last && y-last.end<=3*sy)last.end=y;else groups.push({start:y,end:y});
    }
    const mask="4100060200040400004000026b244159a2533848235663505445412658453665b4b44b8543998850559655559b68a666b4b44b95398949804a6665859ba5966899b45a8926a94984969685669b85659a00000000000000034000000000500000";
    const expected=[...mask].map(c=>parseInt(c,16)/15),expectedMass=expected.reduce((a,b)=>a+b,0);
    for(const group of groups) {
      const h=group.end-group.start+1;
      if(h<8*sy||h>25*sy)continue;
      let left=width,right=-1;
      for(let y=group.start;y<=group.end;y++)for(let x=0;x<width;x++)if(green(x,y)){left=Math.min(left,x);right=Math.max(right,x);}
      const w=right-left+1;if(w<180*sx||w>250*sx)continue;
      let difference=0,mass=0;
      for(let row=0;row<6;row++)for(let col=0;col<32;col++) {
        let hits=0,count=0;
        for(let y=group.start+Math.floor(row*h/6);y<group.start+Math.floor((row+1)*h/6);y++)
          for(let x=left+Math.floor(col*w/32);x<left+Math.floor((col+1)*w/32);x++){count++;if(green(x,y))hits++;}
        const value=hits/count;mass+=value;difference+=Math.abs(value-expected[row*32+col]);
      }
      if(mass>expectedMass*.7&&mass<expectedMass*1.4&&difference/expected.length<.11)return true;
    }
    return false;
  };
  const greenNextArrow = () => {
    if(!motorProfile)return false;
    const image=pixels(780,420,153,125),sx=canvas.width/940,sy=canvas.height/550;
    const green=(r,g,b)=>g>70 && g>r*1.15 && r<200 && b<170;
    const white=(r,g,b)=>Math.min(r,g,b)>220 && Math.max(r,g,b)-Math.min(r,g,b)<30;
    const mask="000004440000000008ff80000000009ff40000bbbbbffe2000ffffffffa000bbbbcffe200000009ff400000008ff8000000004440000000000000000000000000002000000000122";
    return components(image,green).some(b=>b.width>40*sx && b.width<100*sx && b.height>35*sy && b.height<100*sy &&
      b.width/sx/(b.height/sy)>.7 && b.width/sx/(b.height/sy)<1.65 && matchesShape(image,b,white,mask)) ||
      nodes.some(node=>/^(?:btn[_-]?)?(?:next|continue)(?:button)?$/i.test(node.name??"") && node.mouseEnabled!==false &&
        (node.cursor==="pointer" || node._listeners?.click?.length) && (()=>{
          const b=boundsOf(node);return b && b.x>canvas.width*.86 && b.y>canvas.height*.80 &&
            b.width>canvas.width*.04 && b.width<canvas.width*.12 && b.height>canvas.height*.06 && b.height<canvas.height*.20;
        })());
  };
  const bitmapStartCaption = () => {
    if(!motorProfile)return false;
    if(screenMask("startPrompt") || screenMask("startPromptRight"))return true;
    // The same white Space caption moves with the width/position of the
    // hand-placement overlay. Search the playfield instead of adding fixed
    // coordinates for each lesson. A summed-area table makes shifted glyph
    // comparisons cheap; empty text and bright background fail the mass test.
    const image=pixels(40,100,680,240);
    if(!image?.width || !image?.height || !image.data)return false;
    const w=680,h=240,stride=w+1,table=new Uint32Array(stride*(h+1));
    const {data,width,height}=image;
    for(let y=0;y<h;y++) {
      let sum=0;
      for(let x=0;x<w;x++) {
        const i=(Math.min(height-1,Math.floor((y+.5)*height/h))*width+Math.min(width-1,Math.floor((x+.5)*width/w)))*4;
        if(data[i+3]>70 && Math.min(data[i],data[i+1],data[i+2])>210)sum++;
        table[(y+1)*stride+x+1]=table[y*stride+x+1]+sum;
      }
    }
    const area=(x,y,r,b)=>table[b*stride+r]-table[y*stride+r]-table[b*stride+x]+table[y*stride+x];
    const expected=[...startCaptionMask].map(c=>parseInt(c,16)/15);
    const expectedMass=expected.reduce((a,b)=>a+b,0),cells=[];
    for(let row=0;row<8;row++)for(let col=0;col<32;col++) {
      const x=Math.floor(col*282/32),y=Math.floor(row*43/8),r=Math.floor((col+1)*282/32),b=Math.floor((row+1)*43/8);
      cells.push({x,y,r,b,size:(r-x)*(b-y)});
    }
    for(let y=12;y<=h-43;y+=3)for(let x=3;x<=w-282;x+=3) {
      const density=area(x,y,x+282,y+43)/(282*43),expectedDensity=expectedMass/expected.length;
      if(density<expectedDensity*.65 || density>expectedDensity*1.5)continue;
      let difference=0;
      for(let i=0;i<cells.length;i++) {
        const c=cells[i],value=area(x+c.x,y+c.y,x+c.r,y+c.b)/c.size;
        difference+=Math.abs(value-expected[i]);
        if(difference>=expected.length*.06)break;
      }
      if(difference/expected.length<.06)return true;
    }
    return false;
  };
  const arrowPrompt=greenNextArrow();
  const captionPrompt=!spacePrompt&&greenSpaceCaption();
  const startOverlay = !spacePrompt && !captionPrompt && bitmapStartCaption();
  if (spacePrompt || captionPrompt || startOverlay || arrowPrompt || screenMask("instruction")) {
    // Hidden gameplay texts can still exist behind the opaque instruction
    // bitmap. Their countdown and queued keys must never change its identity.
    let scene = texts.filter(({node,label})=>{
      const b=textBounds(node);
      return !allowedLabel(label) && !/^\d+$/.test(label) && b && b.x>canvas.width*.22 && b.x<canvas.width*.82 && b.y<canvas.height*.55;
    }).map(({label})=>label).join("|");
    if (startOverlay) {
      // Moving arrows, countdowns and caption position are not a new screen.
      // Keep retrying the recognized Space prompt until it visibly disappears.
      scene="start:space-caption";
    } else if (!spacePrompt) {
      try {
        const data = canvas.getContext("2d").getImageData(Math.round(canvas.width * .28), Math.round(canvas.height * .09),
          Math.round(canvas.width * .55), Math.round(canvas.height * .45)).data;
        let hash = 2166136261;
        for (let i = 0; i < data.length; i += 4) hash = Math.imul(hash ^ (data[i]*.299+data[i+1]*.587+data[i+2]*.114<145?1:0), 16777619);
        scene = `foreground:${hash >>> 0}`;
      } catch {scene += ":prompt";}
    }
    result.button = {kind: "next", key: " ", label: "Jatka ohjeesta välilyönnillä", token: `${result.documentToken}:instruction:${scene}`, delayMs: 1200};
    return {...result, state: "instruction", greenNextArrow:arrowPrompt};
  }
  const counterAt = (x1,x2,y1,y2) => [...new Set(texts.filter(entry=>/^\d{1,6}$/.test(entry.label)).filter(entry=>{
    const b=textBounds(entry.node);return b && b.x>canvas.width*x1 && b.x<canvas.width*x2 && b.y>canvas.height*y1 && b.y<canvas.height*y2;
  }).map(entry=>entry.label))].join("|");
  // The full, split Finnish keyboard in the two-hand task has no letter
  // labels. Verify its keycap edges, then map each gold star by position.
  // Colour does not restrict the map: grey keys and special keys are included.
  const keyboardStars = () => {
    if(!motorProfile)return null;
    const image=pixels(30,210,855,232),sx=canvas.width/940,sy=canvas.height/550;
    if(!image?.data)return null;
    let edges=0;
    for(const x of [145,202,259,316,373,444,501,558,615,669,727,783]) {
      let low=255,high=0;
      for(let y=2;y<=8;y++) {
        const i=(Math.round(y*sy)*image.width+Math.round((x-30)*sx))*4;
        const tone=image.data[i]*.299+image.data[i+1]*.587+image.data[i+2]*.114;
        low=Math.min(low,tone);high=Math.max(high,tone);
      }
      if(low<170 && high>200 && high-low>55)edges++;
    }
    if(edges<8)return null;
    const keys=[];
    const add=(key,code,x,y,width=54,height=52)=>keys.push({key,code,x,y,width,height});
    for(const [i,key] of [..."qwertyuiopå"].entries())add(key,key==="å"?"BracketLeft":`Key${key.toUpperCase()}`,[145,202,259,316,373,444,501,558,615,669,727][i],239);
    for(const [i,key] of [..."asdfghjklöä"].entries())add(key,key==="ö"?"Semicolon":key==="ä"?"Quote":`Key${key.toUpperCase()}`,[163,220,277,334,392,460,518,575,632,689,747][i],295);
    for(const [i,key] of [..."zxcvbnm,.-"].entries())add(key,key===","?"Comma":key==="."?"Period":key==="-"?"Slash":`Key${key.toUpperCase()}`,[188,244,301,356,415,486,543,600,656,713][i],351);
    add("Tab","Tab",75,239,80);add("CapsLock","CapsLock",83,295,96);
    add("Dead","BracketRight",783,239);add("'","Backslash",804,295);
    add("\n","Enter",855,295,54,106);add("<","IntlBackslash",132,351);
    add("Shift","ShiftLeft",68,351,66);add("Shift","ShiftRight",813,351,138);
    add(" ","Space",424,407,344,50);
    // Red keycaps also have high R and low B. Require the yellow/orange hue
    // of the star, otherwise a star on I/E merges with the entire red cap
    // into a rectangle and is rejected by the star-shape matcher.
    // The illustrated hands overlap some caps. Their warm shading must stay
    // outside the star component even where the illustration touches its rim.
    const gold=(r,g,b)=>r>185 && g>85 && g>r*.52 && r>g*1.05 && b<190 && g-b>60;
    // The shaded asset loses its darkest orange facets in the hue mask.
    // Keep the filled silhouette too, for solid stars and brighter rendering.
    const masks=[
      "000009b0000000002ff7000000008ffd00000052ffff6510cacffffffdac8ffffffffff905bdffffffa000503558fc00000002cff90000007ffffb00004dfccfff0001aa50029e11",
      "00000550000000000ef3000000005efc00000031cfff54008abffffffca9affffffffffb0affffffffd1008ffffffc10008ffffffa00009ffffffa0000bffccfff00009a40019c00"
    ];
    const found=[];
    for(const b of components(image,gold)) {
      if(b.width<25*sx || b.width>52*sx || b.height<24*sy || b.height>52*sy || !masks.some(mask=>matchesShape(image,b,gold,mask)))continue;
      const x=30+(b.x+b.width/2)/sx,y=210+(b.y+b.height/2)/sy;
      const key=keys.find(k=>Math.abs(x-k.x)<k.width/2-3 && Math.abs(y-k.y)<k.height/2-3);
      if(!key || found.some(c=>c.code===key.code))continue;
      const star=nodes.find(node=>[...(node.graphics?._instructions??[]),...(node.graphics?._activeInstructions??[])].some(c=>c.sides===5) && (()=>{
        const r=boundsOf(node);return r && r.width<65*sx && r.height<65*sy && Math.hypot((r.x+r.width/2)/sx-x,(r.y+r.height/2)/sy-y)<12;
      })());
      found.push({key:key.key,code:key.code,kind:"keyboard-star",label:key.key===" "?"Välilyönti":key.key==="\n"?"Enter":key.key.toUpperCase(),
        token:`${result.documentToken}:keyboard-star:${key.code}:${star?.id??"position"}`,confidence:"keyboard-position"});
    }
    found.sort((a,b)=>keys.findIndex(k=>k.code===a.code)-keys.findIndex(k=>k.code===b.code));
    const activeKeys=found.map(c=>c.key);
    return found.map(c=>({...c,activeKeys}));
  };
  const starCues=keyboardStars();
  if(starCues) return {...result,state:"playing",layout:"keyboard-stars",cues:starCues,cue:starCues[0]??null,
    errors:counterAt(.35,.43,.17,.31),progress:counterAt(.53,.63,.17,.31)};
  // The timer and close control stay fixed across the vertical and horizontal
  // boards. The score and error badges move together when the keyboard moves.
  const orange = (r,g,b) => r>210 && g>80 && g<205 && b<85;
  const red = (r,g,b) => r>185 && g<110 && b<110;
  const patch = (rect,match,min) => (colourFraction(rect,match) ?? 0)>min;
  const idleFallingBoard = () => motorProfile &&
    patch([884,12,42,38],(r,g,b)=>r>100 && r>g*1.35 && r>b*1.3,.14) &&
    patch([879,87,48,49],(r,g,b)=>b>90 && g>65 && b>r+55 && g>r+35,.08) &&
    ((patch([838,178,20,20],orange,.12) && patch([838,282,20,22],red,.12)) ||
     (patch([320,495,44,32],orange,.12) && patch([485,495,36,29],red,.08)));
  const readyBoard = () => ({...result, state:"round-ready", timerToken:fingerprint([884,95,40,33])});
  if (!stage && idleFallingBoard()) return readyBoard();
  if (!stage) return {...result, state: "loading", reason: "CreateJS-pelin piirtonäkymää ei vielä löydy."};
  const bottomProgress=counterAt(.385,.475,.86,.98),bottomErrors=counterAt(.565,.64,.86,.98);
  const bottomHUD=motorProfile && (!!bottomProgress && !!bottomErrors ||
    (colourFraction([312,475,62,68],(r,g,b)=>r>180&&g>65&&g<220&&b<110)??0)>.08 &&
    (colourFraction([480,490,40,40],(r,g,b)=>r>160&&r>g*1.5&&r>b*1.3)??0)>.025);
  result.layout=bottomHUD?"horizontal-arrows":"vertical-arrows";
  const hasGuideKey = (key,x,y) => texts.some(({label,node}) => {
    if (label.toUpperCase() !== key) return false;
    const b=textBounds(node);
    return b && Math.abs((b.x+b.width/2)/canvas.width-x)<.035 &&
      Math.abs((b.y+b.height/2)/canvas.height-y)<.065;
  });
  const leftGuide = bottomHUD && hasGuideKey("F",.12,.34) &&
    (hasGuideKey("G",.22,.34) || hasGuideKey("T",.19,.17));
  const inPlayfield = (r) => r && r.width > 2 && r.height > 3 && r.width < canvas.width * 0.16 &&
    r.height < canvas.height * 0.22 && r.x > canvas.width * (leftGuide ? .27 : .015) && r.x + r.width < canvas.width * (bottomHUD ? .62 : .855) &&
    r.y > canvas.height * (bottomHUD ? .055 : .12) && r.y + r.height < canvas.height * 0.70;
  const cues = [];
  const under = (node, parent) => {
    for (let p = node, depth = 0; p && depth < 12; p = p.parent, depth++) if (p === parent) return true;
    return false;
  };
  // Arrow containers can be just as large as the current key. Measure round
  // halos separately, including halos drawn as bitmaps around readable text.
  const circles = nodes.flatMap(node => [...(node.graphics?._instructions ?? []), ...(node.graphics?._activeInstructions ?? [])]
    .filter(c => Number.isFinite(c.radius) && c.radius > 0 && Number.isFinite(c.x) && Number.isFinite(c.y) &&
      !Number.isFinite(c.sides) && !Number.isFinite(c.pointSize) &&
      (!Number.isFinite(c.startAngle) || !Number.isFinite(c.endAngle) || Math.abs(c.endAngle-c.startAngle)>=Math.PI*2-.01))
    .map(c => ({node, bounds: transformed(node, {x:c.x-c.radius,y:c.y-c.radius,width:c.radius*2,height:c.radius*2})})));
  const circleAt = (parent, text) => circles.filter(({node,bounds:b}) => b && under(node,parent) &&
    b.width > canvas.width*.05 && b.width < canvas.width*.18 && b.width/b.height > .85 && b.width/b.height < 1.15 &&
    Math.hypot(b.x+b.width/2-text.x-text.width/2,b.y+b.height/2-text.y-text.height/2) < Math.min(b.width,b.height)*.2)
    .reduce((largest,{bounds:b}) => Math.max(largest,Math.min(b.width,b.height)),0);
  const ringDirections = Array.from({length:48},(_,i)=>[Math.cos(i*Math.PI/24),Math.sin(i*Math.PI/24)]);
  const bitmapHalo = (text) => {
    if (!motorProfile) return 0;
    const sx=canvas.width/940, sy=canvas.height/550;
    const cx=(text.x+text.width/2)/sx, cy=(text.y+text.height/2)/sy, pad=82;
    const image=pixels(cx-pad,cy-pad,pad*2,pad*2);
    if (!image?.data || !image.width) return 0;
    const white=(x,y)=>{
      x=Math.round(x*sx); y=Math.round(y*sy);
      if(x<0||y<0||x>=image.width||y>=image.height)return false;
      const i=(y*image.width+x)*4, d=image.data;
      return d[i+3]>200 && Math.min(d[i],d[i+1],d[i+2])>230 && Math.max(d[i],d[i+1],d[i+2])-Math.min(d[i],d[i+1],d[i+2])<24;
    };
    const tone=(x,y)=>{
      x=Math.round(x*sx);y=Math.round(y*sy);
      if(x<0||y<0||x>=image.width||y>=image.height)return 255;
      const i=(y*image.width+x)*4;return Math.min(image.data[i],image.data[i+1],image.data[i+2]);
    };
    for(let radius=76;radius>=30;radius-=2) for(const dx of [0,-4,4]) for(const dy of [0,-4,4]) {
      const sectors=Array(8).fill(0);
      for(let i=0;i<48;i++) {
        const [x,y]=ringDirections[i];
        for(let dr=-2;dr<=2;dr++) if(white(pad+dx+(radius+dr)*x,pad+dy+(radius+dr)*y)){sectors[Math.floor(i/6)]++;break;}
        if(i%6===5 && sectors[Math.floor(i/6)]<4) break;
      }
      // Require a closed ring, not a few white arrow edges or a bright backdrop.
      if(sectors.every(hits=>hits>=4) && sectors.reduce((a,b)=>a+b,0)>=40) {
        let edges=0;
        for(const [x,y] of ringDirections) {
          let ring=0,rim=255;
          for(let dr=-2;dr<=2;dr++)ring=Math.max(ring,tone(pad+dx+(radius+dr)*x,pad+dy+(radius+dr)*y));
          for(let dr=3;dr<=8;dr++)rim=Math.min(rim,tone(pad+dx+(radius+dr)*x,pad+dy+(radius+dr)*y));
          if(ring-rim>18)edges++;
        }
        // A star on a white background also has white pixels in a circle
        // around it, but lacks the actual circular rim or shadow.
        if(edges>=24) return radius*2*Math.min(sx,sy);
      }
    }
    return 0;
  };
  for (const entry of texts) {
    if (!allowedLabel(entry.label)) continue;
    const r = textBounds(entry.node);
    if (!inPlayfield(r)) continue;
    let menuLabel = false;
    for (let p = entry.node.parent, depth = 0; p && p !== stage && depth < 4; p = p.parent, depth++) {
      if (p.cursor === "pointer" || p._listeners?.click?.length || p._listeners?.mousedown?.length) {
        if (texts.some((other) => other.node !== entry.node && under(other.node, p) &&
            !allowedLabel(other.label) && /[a-zåäö]/i.test(other.label))) {menuLabel = true; break;}
      }
    }
    if (menuLabel) continue;
    let group = entry.node;
    let groupBounds = r;
    let explicit = false;
    let halo = 0;
    for (let p = entry.node, level = 0; p && p !== stage && level < 4; p = p.parent, level++) {
      // Do not combine two separate key bubbles through their common parent.
      if (texts.some((other) => {
        if (other.node === entry.node || !allowedLabel(other.label) || !under(other.node, p)) return false;
        const b = textBounds(other.node);
        return inPlayfield(b) && (other.label !== entry.label || Math.hypot(b.x - r.x, b.y - r.y) > 6);
      })) break;
      const label = String(p.name ?? "");
      if (/current|active|target/i.test(label) && !/inactive|keyboard|finger/i.test(label)) explicit = true;
      const b = boundsOf(p);
      const round = circleAt(p,r);
      if (round > halo) {halo=round; group=p;}
      if (b && b.width < canvas.width * 0.26 && b.height < canvas.height * 0.45 && b.width >= groupBounds.width) {
        group = p; groupBounds = b;
      }
    }
    const diameter = Math.min(groupBounds.width, groupBounds.height);
    const key = keyOf(entry.label);
    const same = cues.find((candidate) => candidate.group === group && candidate.key === key);
    if (!same) cues.push({...entry, bounds: r, group, diameter: halo || diameter, halo, explicit, key});
  }
  // A verified large vector halo already resolves the scene. Avoid scanning
  // pixels for every queued arrow on each snapshot in that common case.
  if(!cues.some(c=>c.explicit || c.halo>=canvas.width*.10)) for(const cue of cues) {
    if(!cue.halo) {
      cue.halo=bitmapHalo(cue.bounds);
      if(cue.halo)cue.diameter=cue.halo;
    }
  }
  cues.sort((a, b) => Number(b.explicit) - Number(a.explicit) || Number(!!b.halo)-Number(!!a.halo) || b.diameter - a.diameter);
  const first = cues[0];
  const second = cues[1];
  // A circular current-key halo wins over queued arrows. Two equally strong
  // circles remain ambiguous; their left-to-right order never chooses a key.
  const certain = first && (!bottomHUD || first.explicit || first.halo>=canvas.width*.08) && (first.explicit && !second?.explicit || cues.length === 1 ||
    first.halo && !second?.halo ||
    first.diameter > (second?.diameter ?? 0) * 1.28);
  result.progress = bottomHUD ? bottomProgress || fingerprint([385,478,54,55]) : counterAt(.87,1,.34,.48);
  result.errors = bottomHUD?bottomErrors:counterAt(.87,1,.55,.67);
  if (certain) {
    result.cue = {key: first.key, token: `${result.documentToken}:${first.group.id ?? first.node.id}:${first.key}:${result.progress}`,
      label: first.label, confidence: first.explicit ? "explicit" : "geometry",
      alternatives: [...new Set(cues.map(c=>c.key))]};
    return {...result, state: "playing"};
  }
  if (cues.length) return {...result, state: "ambiguous", reason: "Aktiivista näppäintä ei voi erottaa jonossa olevista näppäimistä."};

  const descendants = (parent) => texts.filter(({node}) => under(node, parent)).sort((a, b) => {
    const first = textBounds(a.node), second = textBounds(b.node);
    if (!first || !second) return 0;
    return Math.abs(first.y - second.y) > 5 ? first.y - second.y : first.x - second.x;
  });
  const clickable = (node) => node.mouseEnabled !== false &&
    (node._listeners?.click?.length > 0 || node._listeners?.mousedown?.length > 0 || node.cursor === "pointer");
  const namedAction = (name) => {
    const value = String(name ?? "").replace(/[_\s-]/g, "").toLowerCase();
    if (/^(?:(?:btn|button)?(?:next|continue)|(?:next|continue)button)$/.test(value)) return "next";
    if (/^(?:(?:btn|button)?(?:start|play)|(?:start|play)button)$/.test(value)) return "start";
    if (/^(?:(?:btn|button)?(?:replay|restart|retry)|(?:replay|restart|retry)button)$/.test(value)) return "replay";
    return null;
  };
  const actions = [];
  for (const node of nodes) {
    if (!clickable(node)) continue;
    const b = boundsOf(node);
    if (!b || b.width < 8 || b.height < 8 || b.width > canvas.width * 0.85 || b.height > canvas.height * 0.60) continue;
    const label = norm(descendants(node).map((t) => t.label).join(" "));
    if (/kirjaudu|poista|logout|delete/i.test(label)) continue;
    const kind = actionKind(label) || namedAction(node.name);
    if (!label && !kind) continue;
    const action = {token: `${result.documentToken}:${node.id}:${kind ?? label}`, label, kind, point: toPoint(b)};
    if (kind) actions.push(action);
    else if (/^\d{1,2}(?:\s|[.)])/u.test(label) && !/lukittu|locked/i.test(label)) {
      result.menu.push({...action, token: `tile:${label}`, kind: "menu", completed: /suoritettu|valmis|completed/i.test(label)});
    }
  }
  if (!actions.length) {
    for (const el of findDOMButtons(doc)) {
      const label = norm(el.innerText ?? el.textContent);
      const kind = actionKind(label);
      if (kind) actions.push({token: `${result.documentToken}:dom:${kind}:${label}`, label, kind, point: pointFor(el.getBoundingClientRect(), view)});
    }
  }
  const priority = {next: 0, start: 1, replay: 2, lessons: 3};
  actions.sort((a, b) => priority[a.kind] - priority[b.kind]);
  result.button = actions[0] ?? null;
  result.menu.sort((a, b) => Number.parseInt(a.label, 10) - Number.parseInt(b.label, 10));
  result.complete = texts.some(({label}) => /^(kaikki harjoitukset valmiit|oppitunti suoritettu|harjoitus (?:suoritettu|valmis)|tehtävä (?:suoritettu|valmis)|lesson completed|exercise completed|all exercises completed)/i.test(label));
  if (result.complete && !result.button && !result.menu.length && options.course &&
      host.location.pathname.startsWith(`/applet/${options.course}/`)) {
    result.button = {kind: "lessons", token: `${result.documentToken}:lessons`, label: "Oppitunnit",
      href: `${host.location.origin}/studying`, navigate: true};
  }
  if (!result.complete && !result.button && !result.menu.length && idleFallingBoard()) return readyBoard();
  return {...result, state: result.complete ? "complete" : result.button ? "action" : result.menu.length ? "menu" : "waiting"};
}

/** Focus only the applet's verified keyboard receiver. No arbitrary input. */
export function focusGame() {
  const frame = document.querySelector("iframe#applet");
  let view = window;
  try {if (frame) view = frame.contentWindow;} catch {throw new Error("Pelin iframeen ei saada yhteyttä.");}
  const input = view.document.querySelector("#keysTaker");
  const canvas = view.document.querySelector("#canvasNav");
  if (!input || !canvas || input.disabled || input.type !== "text") throw new Error("Pelin kirjoituskenttää ei löytynyt.");
  canvas.scrollIntoView?.({block: "center", inline: "nearest"});
  frame?.focus({preventScroll: true});
  input.focus({preventScroll: true});
  if (view.document.activeElement !== input) throw new Error("Pelin kirjoituskenttään ei saada kohdistusta.");
  return true;
}

/** Compute the real Tab order and verify the selected lesson before Enter. */
export function lessonNavigation({course, href, reset = false}) {
  let target;
  try {target = new URL(href, location.href); if (target.origin !== location.origin || !target.pathname.startsWith(`/applet/${course}/`)) return {found:false};}
  catch {return {found:false};}
  const visible = el => el.getClientRects().length && getComputedStyle(el).display !== "none" && getComputedStyle(el).visibility !== "hidden";
  const ordered = Array.from(document.querySelectorAll('a[href],button,input:not([type="hidden"]),select,textarea,[tabindex]'))
    .filter(el => visible(el) && !el.disabled && el.tabIndex >= 0 && !el.closest('[inert]') && !el.matches(':disabled'))
    .map((el,index)=>({el,index})).sort((a,b)=>(a.el.tabIndex>0?a.el.tabIndex:Infinity)-(b.el.tabIndex>0?b.el.tabIndex:Infinity)||a.index-b.index);
  const selected = ordered.findIndex(({el}) => {
    if (el.getAttribute("aria-disabled") === "true" || /(^|\s)(completed|done|disabled|locked)(\s|$)/i.test(el.className) ||
      el.querySelector('[src*="lesson-done"], [href*="lesson-done"], [data-completed="true"]')) return false;
    if (el.href) {try {return new URL(el.href,location.href).href === target.href;} catch {return false;}}
    if (!el.matches('.lesson-box')) return false;
    const component=el.closest('.lesson-card-item')?.__vue__;
    return component?.$options?.name === "Lesson" && component.course_key === course &&
      /^[a-z0-9_-]+$/i.test(component.lesson?.lesson_key ?? "") && target.pathname === `/applet/${course}/${component.lesson.lesson_key}`;
  });
  if (selected < 0) return {found:false};
  if (reset) {
    const old=document.body.getAttribute('tabindex');
    document.body.setAttribute('tabindex','-1');
    document.body.focus({preventScroll:true});
    if(old===null)document.body.removeAttribute('tabindex');else document.body.setAttribute('tabindex',old);
    if(document.activeElement !== document.body)return {found:false};
  }
  return {found:true,tabs:selected+1,focused:document.activeElement === ordered[selected].el};
}
