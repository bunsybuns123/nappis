import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {gameFixture} from '../tests/fixtures/game-fixture.js';
const enginePath = process.argv[2];
if (!enginePath) {console.error('Usage: node scripts/check-createjs.js /path/to/createjs.js'); process.exit(1);}
const f = gameFixture();
const ctx2d = {measureText: s => ({width: s.length * 30}), save() {}, restore() {}, setTransform() {},
  clearRect() {}, beginPath() {}, drawImage() {}, arc() {}, fill() {}, stroke() {}, rect() {},
  createLinearGradient() {return {addColorStop() {}};}, createRadialGradient() {return {addColorStop() {}};},
  getImageData() {return {data: [0, 0, 0, 0]};}};
f.host.document.createElement = (tag) => ({getContext: () => ctx2d, style: {}, addEventListener() {}, removeEventListener() {},
  canPlayType: () => '', load() {}, getAttribute: () => null});
f.host.document.getElementById = () => f.gameCanvas;
f.gameCanvas.addEventListener = () => {};
f.gameCanvas.removeEventListener = () => {};
f.gameCanvas.getContext = () => ctx2d;
f.host.addEventListener = () => {};
f.host.removeEventListener = () => {};
f.host.navigator = {userAgent: 'Node fixture'};
Object.assign(f.context, {navigator: f.host.navigator, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, console,
  location: f.host.location, performance: {now: () => 0}, HTMLCanvasElement: function() {}, Image: function() {}, Audio: function() {}});
Object.assign(f.host, vm.runInContext('({Object, Number, String, Boolean, Date, Array, JSON, Math, RegExp, TypeError, SyntaxError})', f.context));
try {vm.runInContext(fs.readFileSync(enginePath, 'utf8'), f.context, {timeout: 3000});} catch (e) {console.error(e.message); const m=e.stack.match(/at evalmachine\.<anonymous>:(\d+):(\d+)/); if(m){const line=fs.readFileSync(enginePath,'utf8').split('\n')[Number(m[1])-1]; console.error(line.slice(Number(m[2])-110,Number(m[2])+110));} process.exit(1);}
const c = f.context.createjs;
f.host.createjs = c;
const stage = new c.Stage(f.gameCanvas);
f.host.stage = stage;
function bubble(key, x, y, radius) {
  const group = new c.Container(); group.x=x; group.y=y;
  const shape = new c.Shape(); shape.graphics.beginFill('#6aade1').drawCircle(0, 0, radius);
  const text = new c.Text(key, '50px Arial', '#000'); text.x=-15; text.y=-25;
  group.addChild(shape, text); stage.addChild(group);
}
bubble('F', 320, 225, 60); bubble('S', 160, 205, 36);
const value=f.read();
assert.equal(value.cue?.key, 'f');
assert.equal(value.source, 'createjs');
console.log(JSON.stringify({engine: 'supplied CreateJS 2015.11.26', state: value.state, key: value.cue.key,
  confidence: value.cue.confidence, note: 'Node VM with mock DOM and canvas; not the missing game bundle or an installed Chrome extension.'}));
