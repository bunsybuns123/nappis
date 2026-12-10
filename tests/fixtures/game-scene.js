// An original canvas fixture with the uploaded applet's two DOM identifiers.
// It mimics the public display-list interface without bundling site code.
const canvas = document.querySelector("#canvasNav");
const input = document.querySelector("#keysTaker");
const ctx = canvas.getContext("2d");
const results = document.querySelector("#results");
let id = 1;
class DisplayNode {
  constructor(props = {}) {Object.assign(this, {id: id++, x: 0, y: 0, visible: true, alpha: 1, scaleX: 1, scaleY: 1, children: []}, props);}
  add(...nodes) {for (const n of nodes) {n.parent = this; this.children.push(n);} return this;}
  getBounds() {return this.bounds ?? null;}
  getConcatenatedMatrix() {
    let tx = 0, ty = 0;
    for (let n = this; n; n = n.parent) {tx += n.x; ty += n.y;}
    return {a: 1, b: 0, c: 0, d: 1, tx, ty};
  }
}
const text = (label, x, y, size = 28) => {
  ctx.font = `${size}px Arial`;
  return new DisplayNode({text: label, x, y, size, bounds: {x: 0, y: 0, width: ctx.measureText(label).width, height: size * 1.2}});
};
const bubble = (key, x, y, radius, color) => new DisplayNode({x, y}).add(
  new DisplayNode({color, graphics: {_instructions: [{x: 0, y: 0, radius}], _activeInstructions: []}}), text(key.toUpperCase(), -18, -30, 50));
const button = (label, x, y, action) => new DisplayNode({x, y, cursor: "pointer", action,
  bounds: {x: 0, y: 0, width: 330, height: 70}, color: "#212121"}).add(text(label, 24, 17, 26));
const stage = window.stage = new DisplayNode({canvas});
const tasks = ["fsdfjklasdfjkl", "jjffddsskkllaa", "ööääjjffllööää"].map((s) => [...s]);
const stats = {trusted: 0, untrusted: 0, errors: 0, completed: 0, playedMs: 0};
let task = 0, index = 0, phase = "start", lastTick = performance.now();
function start(t) {task = t; index = 0; phase = "playing"; scene(); input.focus({preventScroll: true});}
function scene() {
  stage.children = [];
  if (phase === "playing") {
    stage.add(text(`Harjoitus ${task + 1}`, 30, 25, 22),
      bubble(tasks[task][index], 400, 240, 60, "#71aada"),
      text(String(index), 850, 220, 32), text(String(stats.errors), 850, 325, 32));
    if (tasks[task][index + 1]) stage.add(bubble(tasks[task][index + 1], 210, 215, 36, "#8cbc74"));
    [..."ASDFJKLÖ"].forEach((k, i) => stage.add(text(k, 175 + i * 65, 445, 28)));
  } else if (phase === "start") stage.add(button("Aloita", 305, 230, () => start(0)));
  else if (phase === "end") {
    stage.add(text("Harjoitus suoritettu", 290, 135, 30), button("Seuraava", 305, 270, () => {
      if (task < tasks.length - 1) start(task + 1); else {phase = "menu"; scene();}
    }));
  } else {
    stage.add(text("Oppitunti suoritettu", 290, 70, 30));
    ["1 Kotirivi", "2 Toisto", "3 Ääkköset"].forEach((s, t) => stage.add(button(s, 305, 155 + t * 100, () => start(t))));
  }
  draw();
}
function drawNode(n) {
  ctx.save(); ctx.translate(n.x, n.y);
  if (n.graphics) for (const circle of n.graphics._instructions) {
    ctx.beginPath(); ctx.arc(circle.x, circle.y, circle.radius + (circle.radius > 40 ? 12 : 0), 0, 2 * Math.PI);
    ctx.fillStyle = "#fff"; ctx.fill(); ctx.beginPath(); ctx.arc(circle.x, circle.y, circle.radius, 0, 2 * Math.PI);
    ctx.fillStyle = n.color; ctx.fill();
  }
  if (n.cursor && n.bounds) {ctx.fillStyle = n.color; ctx.fillRect(0, 0, n.bounds.width, n.bounds.height);}
  if (n.text) {ctx.font = `${n.size}px Arial`; ctx.textBaseline = "top"; ctx.fillStyle = n.parent?.cursor ? "#fff" : "#212121"; ctx.fillText(n.text, 0, 0);}
  n.children.forEach(drawNode); ctx.restore();
}
function draw() {ctx.clearRect(0, 0, canvas.width, canvas.height); stage.children.forEach(drawNode);}
canvas.addEventListener("click", (event) => {
  const rect = canvas.getBoundingClientRect(), x = (event.clientX - rect.left) * canvas.width / rect.width,
    y = (event.clientY - rect.top) * canvas.height / rect.height;
  for (const n of stage.children) if (n.action && x >= n.x && x <= n.x + n.bounds.width && y >= n.y && y <= n.y + n.bounds.height) {n.action(); break;}
  input.focus({preventScroll: true});
});
input.addEventListener("keydown", (event) => {
  if (phase !== "playing" || event.key.length !== 1) return;
  event.preventDefault();
  stats[event.isTrusted ? "trusted" : "untrusted"]++;
  if (event.key.toLowerCase() !== tasks[task][index]) stats.errors++;
  else if (++index === tasks[task].length) {stats.completed++; phase = "end";}
  input.value = ""; scene(); updateStats();
});
function updateStats() {results.textContent = `${stats.trusted} selaimen näppäintä · ${stats.errors} virhettä · ${stats.completed} tehtävää · ${Math.floor(stats.playedMs / 1000)} s harjoittelua`;}
setInterval(() => {
  const now = performance.now();
  if (phase === "playing" && now - lastTick < 3000) stats.playedMs += now - lastTick;
  lastTick = now; updateStats();
}, 1000);
window.demoGameResult = () => ({...stats, task: task + 1, phase});
scene();
