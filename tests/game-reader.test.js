import test from "node:test";
import assert from "node:assert/strict";
import {gameFixture, bubble, button, textNode, DisplayNode} from "./fixtures/game-fixture.js";
import {gameScope, inGameScope} from "../extension/lib/policy.js";
import {AutoRunner} from "../extension/lib/auto-runner.js";
import {paintRightHandPrompt} from "./fixtures/right-hand-prompt.js";

const course = "TMIT3-fin-0058";

test("right-hand bitmap start caption wins over keyboard letters, including without a stage",()=>{
  for(const scale of [1,2])for(const shift of [0,3,-3]) {
    const f=gameFixture({nodes:[bubble("J",226,225,60)]});
    paintRightHandPrompt(f,{scale,dx:shift,dy:shift});
    for(const stage of [true,false]) {
      if(!stage)delete f.view.stage;
      const page=f.read({course});
      assert.equal(page.state,"instruction");assert.equal(page.cue,null);assert.equal(page.button.key," ");
    }
  }
});

test("removing the bitmap start caption releases the game cue",()=>{
  let visible=true;
  const f=gameFixture({nodes:[bubble("J",226,225,60)]});
  paintRightHandPrompt(f,{visible:()=>visible});
  assert.equal(f.read({course}).state,"instruction");
  visible=false;
  assert.equal(f.read({course}).cue.key,"j");
});

test("a bitmap Space caption may move across the lesson start overlay",()=>{
  for(const {dx,dy,scale} of [{dx:50,dy:0,scale:1},{dx:50,dy:0,scale:2},{dx:170,dy:-60,scale:1},{dx:250,dy:40,scale:1}]) {
    const f=gameFixture({nodes:[bubble("A",226,225,60)]});
    paintRightHandPrompt(f,{dx,dy,scale});
    const page=f.read({course});
    assert.equal(page.state,"instruction",`caption offset ${dx},${dy}, scale ${scale}`);
    assert.equal(page.button.key," ");assert.equal(page.cue,null);
    delete f.view.stage;
    assert.equal(f.read({course}).button.key," ");
  }
});

test("moving a start caption does not change the retry identity",()=>{
  const f=gameFixture({nodes:[bubble("A",226,225,60)]});
  paintRightHandPrompt(f,{dx:50});
  const token=f.read({course}).button.token;
  paintRightHandPrompt(f,{dx:170,dy:-20});
  assert.equal(f.read({course}).button.token,token);
});

test("similar amounts of white text do not suffice without the Space glyph pattern",()=>{
  const f=gameFixture({nodes:[bubble("A",226,225,60)]});
  paintRightHandPrompt(f,{dx:50,mirrored:true});
  const page=f.read({course});
  assert.equal(page.state,"playing");assert.equal(page.button,null);assert.equal(page.cue.key,"a");
});

test("reads active F halo, ignores queued S, keyboard and score labels", () => {
  const f = gameFixture({iframe: true, nodes: [bubble("F"), bubble("S", 160, 205, 36),
    ...[..."ASDFJKLÖ"].map((key, i) => textNode(key, 170 + i * 58, 440)),
    textNode("2", 850, 220), textNode("0", 850, 325)]});
  const value = f.read();
  assert.equal(value.detected, true);
  assert.equal(value.cue.key, "f");
  assert.equal(value.cue.confidence, "geometry");
  assert.equal(value.progress, "2");
  assert.equal(value.errors, "0");
  assert.equal(value.focused, true);
});

test("an explicit current key wins over a larger queued key", () => {
  const f = gameFixture({nodes: [bubble("Ö", 320, 225, 40, {name: "currentKey"}), bubble("J", 160, 205, 65)]});
  assert.equal(f.read().cue.key, "ö");
  assert.equal(f.read().cue.confidence, "explicit");
});

test("equal competing cues are ambiguous and cause no input", () => {
  const f = gameFixture({nodes: [bubble("F"), bubble("S", 160, 205, 60)]});
  assert.equal(f.read().state, "ambiguous");
  assert.equal(f.read().cue, null);
});

test("the common parent of two bubbles cannot become the active halo", () => {
  const f = gameFixture({nodes: [new DisplayNode().add(bubble("F", 320, 225, 60), bubble("S", 215, 225, 36))]});
  assert.equal(f.read().cue.key, "f");
});

test("hidden, faded and footer keys cannot become a cue", () => {
  const f = gameFixture({nodes: [bubble("F", 320, 225, 60, {visible: false}),
    bubble("S", 160, 205, 60, {alpha: 0.05}), bubble("A", 320, 460, 60)]});
  assert.equal(f.read().cue, null);
});

test("a duplicate shadow label in one key bubble is counted once", () => {
  const active = bubble("F").add(textNode("F", -14, -19));
  assert.equal(gameFixture({nodes: [active, bubble("S", 160, 205, 36)]}).read().cue.key, "f");
});

test("visible progress changes rearm the same pooled key", () => {
  const score = textNode("1", 850, 220);
  const f = gameFixture({nodes: [bubble("F"), score]});
  const before = f.read().cue.token;
  score.text = "2";
  assert.notEqual(f.read().cue.token, before);
});

test("counter outlines do not duplicate the score or prevent rare mistakes",()=>{
  const value=gameFixture({nodes:[bubble("A"),textNode("4",850,220),textNode("4",851,221),
    textNode("0",850,325),textNode("0",851,326)]}).read();
  assert.equal(value.progress,"4");assert.equal(value.errors,"0");
});

test("stage discovery avoids arbitrary getters and account objects", () => {
  const f = gameFixture({nodes: [bubble("F")]});
  const stage = f.view.stage;
  delete f.view.stage;
  const bait = {};
  Object.defineProperty(bait, "canvas", {get() {throw new Error("Unexpected getter read");}});
  Object.defineProperty(f.view, "secret", {get() {throw new Error("Unexpected global getter read");}});
  f.view.bait = bait;
  f.view._model = {scene: {display: stage}, account: bait};
  assert.equal(f.read().cue.key, "f");
});

test("a stage registered as a Ticker listener is detected", () => {
  const f = gameFixture({nodes: [bubble("F")]});
  const stage = f.view.stage;
  delete f.view.stage;
  const Ticker = function() {};
  Ticker._listeners = {tick: [stage]};
  f.view.createjs = {Ticker};
  assert.equal(f.read().source, "createjs");
});

test("next, replay and start buttons use a limited action vocabulary", () => {
  const f = gameFixture({iframe: true, nodes: [button("Seuraava"), button("Poista tili", {x: 50}), button("Pelaa uudelleen", {x: 650})]});
  const result = f.read();
  assert.equal(result.button.kind, "next");
  assert.equal(result.button.point.x, 570);
  assert.equal(result.button.point.y, 387.5);
  f.stage.children = [button("Pelaa uudelleen")];
  f.stage.children[0].parent = f.stage;
  assert.equal(f.read().button.kind, "replay");
});

test("DOM controls include only named game actions", () => {
  const f = gameFixture();
  f.domButton("Kirjaudu ulos"); f.domButton("Poista"); f.domButton("Aloita harjoitus");
  assert.equal(f.read().button.kind, "start");
});

test("same-course completed lessons remain available for a time-target replay", () => {
  const f = gameFixture({canvas: false});
  f.host.location = new URL("https://koulu.nappistaituri.fi/studying");
  f.domButton("1 Kotirivi", {href: `https://koulu.nappistaituri.fi/applet/${course}/A001`, className: "completed"});
  f.domButton("2 Seuraava", {href: `https://koulu.nappistaituri.fi/applet/${course}/A002`});
  f.domButton("3 Lukittu", {href: `https://koulu.nappistaituri.fi/applet/${course}/A003`, className: "disabled"});
  f.domButton("Eri kurssi", {href: "https://koulu.nappistaituri.fi/applet/OTHER/A001"});
  const result = f.read({course});
  assert.equal(result.menu.length, 2);
  assert.equal(result.menu[0].completed, false);
  assert.equal(result.menu[1].completed, true);
});

test("uploaded Vue lesson-card contract identifies course without account data", () => {
  const f = gameFixture({canvas: false});
  f.host.location = new URL("https://koulu.nappistaituri.fi/studying");
  const component = {$options: {name: "Lesson"}, course_key: course, lesson: {lesson_key: "A002"}};
  Object.defineProperty(component, "getUser", {get() {throw new Error("Account data must not be read");}});
  f.domButton("2 Oppitunti", {matches: (s) => s === ".lesson-box", closest: () => ({__vue__: component})});
  assert.equal(f.read({course}).menu[0].token, `lesson:/applet/${course}/A002`);
});

test("focus selects only the verified receiver and stops if it is disabled", () => {
  const f = gameFixture({iframe: true});
  f.view.document.activeElement = null;
  f.focus();
  assert.equal(f.view.document.activeElement, f.input);
  f.input.disabled = true;
  assert.throws(() => f.focus(), /kirjoituskenttää/);
});

test("automatic navigation admits same-course tasks and rejects login or another course", () => {
  const scope = gameScope(`https://koulu.nappistaituri.fi/applet/${course}/A001`);
  for (const path of [`/applet/${course}/A002`, "/studying"]) assert.equal(inGameScope(`https://koulu.nappistaituri.fi${path}`, scope), true);
  for (const url of ["https://koulu.nappistaituri.fi/login", "https://koulu.nappistaituri.fi/applet/OTHER/A001",
    `https://other.nappistaituri.fi/applet/${course}/A002`, "https://example.com/"]) assert.equal(inGameScope(url, scope), false);
  assert.throws(() => gameScope("https://koulu.nappistaituri.fi/applet/test/123"));
});

test("an explicitly named next icon is usable without a text label", () => {
  const next = new DisplayNode({name: "btn_next", cursor: "pointer", x: 730, y: 410,
    bounds: {x: 0, y: 0, width: 80, height: 60}});
  const close = new DisplayNode({name: "btn_close", cursor: "pointer", x: 900, y: 10,
    bounds: {x: 0, y: 0, width: 30, height: 30}});
  const f = gameFixture({nodes: [next, close]});
  assert.equal(f.read().button.kind, "next");
  assert.equal(f.read().button.point.x, 770);
});

test("a visible completed lesson can return to the known lesson list", () => {
  const f = gameFixture({nodes: [textNode("Oppitunti suoritettu", 200, 220)]});
  const result = f.read({course});
  assert.equal(result.complete, true);
  assert.equal(result.button.kind, "lessons");
  assert.equal(result.button.navigate, true);
  assert.equal(result.button.href, "https://koulu.nappistaituri.fi/studying");
});

test("a menu tile's separate number label is not mistaken for a required key", () => {
  const tile = new DisplayNode({x: 200, y: 150, cursor: "pointer", bounds: {x: 0, y: 0, width: 250, height: 100}})
    .add(textNode("1", 10, 10), textNode("Kotirivi", 60, 10));
  const result = gameFixture({nodes: [tile]}).read();
  assert.equal(result.cue, null);
  assert.equal(result.menu.length, 1);
  assert.equal(result.menu[0].kind, "menu");
});

test("result screen requires Space before its numeric scores can become a cue", () => {
  const f = gameFixture({nodes: [textNode("Tulos", 390, 60), textNode("Pisteet", 390, 275),
    textNode("osumaa", 420, 120), textNode("virhettä", 420, 185), textNode("0", 350, 200)]});
  const value = f.read();
  assert.equal(value.state, "result");
  assert.equal(value.cue, null);
  assert.equal(value.button.key, " ");
  assert.equal(value.button.kind, "next");
});

test("finished lesson header closes X even if a green next arrow remains visible", () => {
  const close = new DisplayNode({name: "btn_close", cursor: "pointer", x: 884, y: 10,
    bounds: {x: 0, y: 0, width: 48, height: 48}});
  const f = gameFixture({iframe: true, nodes: [textNode("Oppitunti", 730, 20), textNode("suoritettu!", 730, 45),
    close, button("Seuraava", {x: 780, y: 450})]});
  const value = f.read();
  assert.equal(value.state, "lesson-complete");
  assert.equal(value.lessonComplete, true);
  assert.equal(value.button.kind, "close");
  assert.equal(value.button.point.x, 1008);
  assert.equal(value.button.point.y, 154);
});

test("unfinished parent lessons are sorted by number and image checkmarks count as completed", () => {
  const f = gameFixture({canvas: false});
  f.host.location = new URL("https://koulu.nappistaituri.fi/studying");
  for (const number of [7, 3, 1, 2]) f.domButton(`${number} Oppitunti`, {
    href: `https://koulu.nappistaituri.fi/applet/${course}/A00${number}`,
    querySelector: (selector) => number === 1 && selector.includes("lesson-done") ? {src: "lesson-done.png"} : null
  });
  const value = f.read({course});
  assert.equal(value.menuScope, "lessons");
  assert.deepEqual(Array.from(value.menu, (item) => item.number), [2, 3, 7, 1]);
  assert.equal(value.menu[3].completed, true);
});

test("an explicit instruction Space prompt wins over static keyboard letters", () => {
  for (const prompt of ["Kun olet valmis, paina välilyöntiä.", "Press Space to continue", "Jatka painamalla välilyöntiä"]) {
    const f = gameFixture({nodes: [textNode("Siirrytään yläriville", 274, 70),
      textNode(prompt, 305, 245), bubble("Q", 220, 300, 35)]});
    const page = f.read();
    assert.equal(page.state, "instruction");
    assert.equal(page.cue, null);
    assert.equal(page.button.key, " ");
    f.stage.children[0].text = "Siirrytään alariville";
    assert.notEqual(f.read().button.token, page.button.token);
  }
});

test("remaining rounds select a level instead of treating its numbers as keys or clicking next", () => {
  const f=gameFixture({nodes:[textNode("Valitse taso",350,210),textNode("3 kierrosta jäljellä",330,120),
    textNode("2",400,250),button("Seuraava",{x:860,y:470})]});
  const page=f.read({course});
  assert.equal(page.state,"level-menu");
  assert.equal(page.roundsRemaining,3);
  assert.equal(page.cue,null);
  assert.equal(page.button,null);
  assert.deepEqual(Array.from(page.menu,x=>x.number),[1,2,3,4,5,6]);
  f.stage.children[1].text="0 kierrosta jäljellä";
  const finished=f.read({course});
  assert.equal(finished.state,"round-complete");
  assert.equal(finished.button.key," ");
  assert.equal(finished.lessonComplete,undefined);
});

test("all rounds done uses Space even when replay is offered and balloons are still shown",()=>{
  const f=gameFixture({nodes:[textNode("Mahtavaa!",350,55),textNode("Kaikki kierrokset tehty",310,125),
    textNode("3850",390,300),button("Pelaa vielä yksi kierros?",{x:320,y:420})]});
  const page=f.read({course});
  assert.equal(page.state,"round-complete");
  assert.equal(page.roundsRemaining,0);
  assert.equal(page.button.key," ");
  assert.equal(page.cue,null);
  assert.equal(page.lessonComplete,undefined);
});

test("the game-start hand placement overlay requires Space before any displayed letter",()=>{
  for(const hand of ["vasen","oikea"]){
    const f=gameFixture({nodes:[textNode(`Aseta ${hand} käsi näppäimistölle`,100,150),textNode("ja paina välilyöntiä...",160,205),
      bubble("F",360,240,65,{name:"current-key"})]});
    const page=f.read({course});
    assert.equal(page.state,"instruction");
    assert.equal(page.button.key," ");
    assert.equal(page.cue,null);
  }
});

const queuedArrow=(key,x)=>new DisplayNode({x,y:225,bounds:{x:-58,y:-60,width:116,height:120}})
  .add(textNode(key,-15,-20,{alpha:.65}));

test("the large A halo wins over equally large W/E arrows and a small F circle",()=>{
  const value=gameFixture({nodes:[bubble("A",226,225,60),queuedArrow("W",307),queuedArrow("E",387),
    bubble("F",467,225,36),textNode("4",850,220),textNode("0",850,325)]}).read();
  assert.equal(value.cue.key,"a");
  assert.equal(value.progress,"4");
  assert.deepEqual(Array.from(value.cue.alternatives).sort(),["a","e","f","w"]);
});

test("the active halo works at every position and is not chosen by alphabetical order",()=>{
  for(const active of ["A","W","E","F"]) {
    const nodes=[..."AWEF"].map((key,i)=>key===active?bubble(key,226+i*80,225,60):queuedArrow(key,226+i*80));
    assert.equal(gameFixture({nodes}).read().cue.key,active.toLowerCase());
  }
});

test("a whole arrow column cannot hide its child's circular halo",()=>{
  const column=new DisplayNode({bounds:{x:0,y:0,width:80,height:550}}).add(bubble("A",226,225,60));
  assert.equal(gameFixture({nodes:[column,queuedArrow("W",307),bubble("F",467,225,36)]}).read().cue.key,"a");
});

test("moving the same halo does not rearm it, but its acknowledged score does",()=>{
  const active=bubble("A",226,225,60),score=textNode("4",850,220);
  const f=gameFixture({nodes:[active,queuedArrow("A",307),score]});
  const token=f.read().cue.token;
  active.y+=4;
  assert.equal(f.read().cue.token,token);
  score.text="5";
  assert.notEqual(f.read().cue.token,token);
});

test("white bitmap rings select readable letters without treating arrow edges as circles",()=>{
  const width=940,height=550,data=new Uint8ClampedArray(width*height*4);
  for(let i=0;i<data.length;i+=4){data[i]=100;data[i+1]=130;data[i+2]=180;data[i+3]=255;}
  for(let y=100;y<340;y++)for(let x=100;x<550;x++) {
    if(Math.abs(Math.hypot(x-226,y-225)-59)<1.6 || Math.abs(Math.hypot(x-467,y-225)-35)<1.6) {
      const i=(y*width+x)*4;data[i]=data[i+1]=data[i+2]=255;
    }
  }
  const f=gameFixture({nodes:[queuedArrow("A",229),queuedArrow("W",307),queuedArrow("E",387),queuedArrow("F",470)]});
  f.gameCanvas.getContext=()=>({getImageData(x,y,w,h){
    const out=new Uint8ClampedArray(w*h*4);
    for(let row=0;row<h;row++)for(let col=0;col<w;col++) {
      const from=((y+row)*width+x+col)*4,to=(row*w+col)*4;
      if(x+col>=0 && x+col<width && y+row>=0 && y+row<height)out.set(data.subarray(from,from+4),to);
    }
    return {width:w,height:h,data:out};
  }});
  assert.equal(f.read().cue.key,"a");
});

test("the runner consumes a queued A/W/E/F/A/A sequence once per acknowledged cue",async()=>{
  const keys=[..."AWEFAA"],f=gameFixture();
  let index=0,now=0;
  const events=[];
  const update=()=>{
    f.stage.children=[];
    f.stage.add(bubble(keys[index],226,225,60),...keys.slice(index+1,index+3).map((key,i)=>queuedArrow(key,307+i*80)),
      textNode(String(index),850,220),textNode("0",850,325));
  };
  update();
  const runner=new AutoRunner({now:()=>now,status(){},attach:async()=>{},detach:async()=>{},prepare:async()=>f.focus(),guard:async()=>{},
    snapshot:async()=>index<keys.length?f.read():{detected:true,ready:true,documentToken:"done",state:"complete",complete:true,cue:null,menu:[]},
    sleep:async(ms,signal)=>{now+=ms;if(signal.aborted)throw new DOMException("Stopped","AbortError");},
    key:async(tab,event)=>{
      if(event.type==="char"){
        assert.equal(event.text,keys[index].toLowerCase());events.push(event.text);index++;
        if(index<keys.length)update();
      }
    }});
  runner.start({tabId:7,speed:1800,targetMs:0});await runner.current.done;
  assert.equal(runner.status.state,"done",runner.status.message);
  assert.deepEqual(events,[..."awefaa"]);
});

function paintedOverview(states) {
  const f=gameFixture(),positions=[[115,169],[108,240],[120,311],[135,382]];
  f.gameCanvas.getContext=()=>({getImageData(x,y,width,height){
    const data=new Uint8ClampedArray(width*height*4);
    for(let row=0;row<height;row++)for(let col=0;col<width;col++) {
      const px=x+col,py=y+row;
      let rgb=[200,220,240];
      if(px>=30&&px<65&&py>=15&&py<70)rgb=[80,160,40];
      for(let i=0;i<states.length;i++)if(Math.hypot(px-positions[i][0],py-positions[i][1])<18)
        rgb=states[i]==="active"?[255,155,30]:states[i]==="done"?[80,160,40]:[130,130,130];
      data.set([...rgb,255],(row*width+col)*4);
    }
    return {width,height,data};
  }});
  return f;
}

test("the highlighted exercise is selected by Space even without readable overview text",()=>{
  for(let selected=1;selected<=3;selected++) {
    const states=Array.from({length:3},(_,i)=>i+1===selected?"active":i+1<selected?"done":"pending");
    const f=paintedOverview(states),value=f.read();
    assert.equal(value.state,"lesson-overview");assert.equal(value.highlightedExercise,selected);
    assert.equal(value.button.key," ");assert.equal(value.cue,null);
  }
});

test("a yellow selected exercise is not treated as a completed lesson",()=>{
  const value=paintedOverview(["done","done","active"]).read();
  assert.equal(value.lessonComplete,undefined);assert.equal(value.button.kind,"next");
});

test("first-time lesson information uses Space before illustrated keys",()=>{
  const f=gameFixture({nodes:[textNode("Etusormien radat",270,80),textNode("Kun olet valmis,",300,260),
    textNode("paina välilyöntiä",420,260),bubble("M",520,250,60)]});
  const page=f.read();assert.equal(page.state,"instruction");assert.equal(page.button.key," ");assert.equal(page.cue,null);
});

const bottomCounters=(score="4",errors="0")=>[textNode(score,390,490),textNode(errors,535,490)];
const highTarget=key=>{
  const node=bubble(key,373,93,60);
  Object.assign(node.children[1],{x:-20,y:-30,bounds:{x:0,y:0,width:40,height:60}});
  return node;
};
const homeStar=()=>new DisplayNode({x:430,y:195}).add(
  new DisplayNode({graphics:{_instructions:[{x:0,y:0,radius:60,sides:5,pointSize:.5}],_activeInstructions:[]}}),textNode("J",-15,-20));

test("horizontal arrow games read every top-row target above the old cutoff",()=>{
  for(const key of "QWERUIOP") {
    const f=gameFixture({nodes:[highTarget(key),homeStar(),bubble("J",695,185,90),bubble("U",660,90,75),...bottomCounters()]});
    const page=f.read();assert.equal(page.layout,"horizontal-arrows");assert.equal(page.cue?.key,key.toLowerCase());
  }
});

test("the right-side guide cannot win even with a bigger circle than the target",()=>{
  const page=gameFixture({nodes:[bubble("M",373,275,60),bubble("U",660,90,90),bubble("J",695,185,100),...bottomCounters()]}).read();
  assert.equal(page.cue.key,"m");assert.deepEqual(Array.from(page.cue.alternatives),["m"]);
});

test("a home-key star is never treated as a circular active target",()=>{
  const page=gameFixture({nodes:[homeStar(),bubble("U",660,90,90),...bottomCounters()]}).read();
  assert.equal(page.state,"ambiguous");assert.equal(page.cue,null);
});

test("bottom score acknowledges repeated U while the right-side timer is ignored",()=>{
  const score=textNode("4",390,490),errors=textNode("6",535,490);
  const f=gameFixture({nodes:[highTarget("U"),score,errors,textNode("40",880,100)]});
  const before=f.read();assert.equal(before.progress,"4");assert.equal(before.errors,"6");
  score.text="5";assert.notEqual(f.read().cue.token,before.cue.token);
  errors.text="7";assert.equal(f.read().errors,"7");
});

test("instruction identity ignores underlying countdown and queued keys but notices a new heading",()=>{
  const heading=textNode("Etusormien radat",270,80),counter=textNode("42",850,100),key=bubble("F");
  const f=gameFixture({nodes:[heading,textNode("Kun olet valmis, paina välilyöntiä",300,260),counter,key]});
  const before=f.read().button.token;counter.text="41";key.children[1].text="J";
  assert.equal(f.read().button.token,before);
  heading.text="Siirrytään yläriville";assert.notEqual(f.read().button.token,before);
});

test("the horizontal game types U/U/M/U once each with a pooled target and bottom acknowledgments",async()=>{
  const keys=[..."UUMU"],active=highTarget("U"),score=textNode("0",390,490);
  const f=gameFixture({nodes:[active,homeStar(),bubble("U",660,90,90),bubble("J",695,185,100),score,textNode("0",535,490)]});
  let now=0,index=0,started=false;
  const inputs=[];
  const runner=new AutoRunner({now:()=>now,status(){},attach:async()=>{},detach:async()=>{},prepare:async()=>f.focus(),guard:async()=>{},
    snapshot:async()=>index<keys.length?f.read():{detected:true,ready:true,documentToken:"done",state:"complete",complete:true,cue:null,menu:[]},
    sleep:async(ms,signal)=>{now+=ms;if(signal.aborted)throw new DOMException("Stopped","AbortError");},
    key:async(tab,event)=>{
      if(event.type!=="char")return;
      inputs.push(event.text);
      if(event.text===" "){assert.equal(started,false);started=true;return;}
      assert.equal(started,true);assert.equal(event.text,keys[index].toLowerCase());
      index++;score.text=String(index);
      if(index<keys.length){active.children[1].text=keys[index];active.y=keys[index]==="M"?275:93;}
    }});
  runner.start({tabId:7,speed:1800,targetMs:0,startSpace:true,rareMistakes:true});await runner.current.done;
  assert.equal(runner.status.state,"done",runner.status.message);
  assert.deepEqual(inputs,[" ","u","u","m","u"]);
});

test("a falling-key board with empty lanes is distinguishable from a loading canvas", () => {
  const f = gameFixture();
  let showBoard = false;
  const patches = [
    [838, 178, 20, 20, [245,150,30]],
    [838, 282, 20, 22, [245,55,55]],
    [884, 12, 42, 38, [174,75,72]],
    [879, 87, 48, 49, [30,130,165]]
  ];
  f.gameCanvas.getContext = () => ({getImageData(x,y,width,height) {
    const data = new Uint8ClampedArray(width * height * 4);
    if (showBoard) for (const [left,top,w,h,color] of patches) {
      for (let py=Math.max(y,top); py<Math.min(y+height,top+h); py++) {
        for (let px=Math.max(x,left); px<Math.min(x+width,left+w); px++) {
          data.set([...color,255], ((py-y)*width+px-x)*4);
        }
      }
    }
    return {data,width,height};
  }});
  assert.equal(f.read({course}).state, "waiting");
  showBoard = true;
  assert.equal(f.read({course}).state, "round-ready");
});

test("left guide keys do not compete with the highlighted horizontal arrow",()=>{
  const f=gameFixture({nodes:[highTarget("R"),bubble("F",110,185,59),
    bubble("G",208,185,58),bubble("T",176,93,54),...bottomCounters()]});
  assert.equal(f.read().cue?.key,"r");
});
