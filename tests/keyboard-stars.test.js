import test from "node:test";
import assert from "node:assert/strict";
import {gameFixture,textNode,DisplayNode} from "./fixtures/game-fixture.js";
import {AutoRunner} from "../extension/lib/auto-runner.js";
import {RareMistakes} from "../extension/lib/rare-mistakes.js";
import {physicalKeyEvents} from "../extension/lib/keys.js";

// Independent keycap positions from the uploaded Finnish split keyboard.
const keycaps=[
  ...[..."qwertyuiopå"].map((key,i)=>[key,[145,202,259,316,373,444,501,558,615,669,727][i],239]),
  ...[..."asdfghjklöä"].map((key,i)=>[key,[163,220,277,334,392,460,518,575,632,689,747][i],295]),
  ...[..."zxcvbnm,.-"].map((key,i)=>[key,[188,244,301,356,415,486,543,600,656,713][i],351]),
  ["Tab",75,239,80],["CapsLock",83,295,96],["Dead",783,239],["'",804,295],
  ["\n",855,295,54,106],["<",132,351],["Shift",68,351,66],["Shift",813,351,138],[" ",424,407,344,50]
];

function pixelGame(stars=[],{scale=1,keyboard=true,arrow=false,greenBox=false,capColour=null}={}) {
  const f=gameFixture({nodes:[textNode("22",362,117),textNode("16",546,117),textNode("1",890,95),textNode("32",890,122)]});
  const rgba=new Uint8ClampedArray(940*550*4);
  const rect=(x,y,w,h,c)=>{for(let yy=Math.max(0,Math.floor(y));yy<y+h;yy++)for(let xx=Math.max(0,Math.floor(x));xx<x+w;xx++)rgba.set([...c,255],(yy*940+xx)*4);};
  rect(0,0,940,550,[220,240,250]);
  if(keyboard)for(const [,x,y,w=54,h=52] of keycaps) {
    rect(x-w/2,y-h/2,w,h,[120,120,120]);
    rect(x-w/2+1,y-h/2+1,w-2,h-2,capColour??[213,213,213]);
  }
  const polygon=(points,c)=>{
    const left=Math.floor(Math.min(...points.map(p=>p[0]))),right=Math.ceil(Math.max(...points.map(p=>p[0])));
    const top=Math.floor(Math.min(...points.map(p=>p[1]))),bottom=Math.ceil(Math.max(...points.map(p=>p[1])));
    for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++) {
      let inside=false;
      for(let i=0,j=points.length-1;i<points.length;j=i++) {
        const [xi,yi]=points[i],[xj,yj]=points[j];
        if((yi>y+.5)!==(yj>y+.5) && x+.5<(xj-xi)*(y+.5-yi)/(yj-yi)+xi)inside=!inside;
      }
      if(inside)rgba.set([...c,255],(y*940+x)*4);
    }
  };
  const star=(x,y)=>polygon(Array.from({length:10},(_,i)=>{
    const angle=-Math.PI/2+i*Math.PI/5,r=i%2?10:21;return [x+Math.cos(angle)*r,y+Math.sin(angle)*r];
  }),[254,190,90]);
  for(const [x,y] of stars)star(x,y);
  // Scoreboard decoration is never a keyboard target.
  star(500,138);
  if(arrow||greenBox) {
    rect(855,481,58,48,[75,125,30]);
    if(arrow)polygon([[868,494],[890,494],[880,482],[891,482],[911,500],[891,518],[880,518],[890,506],[868,506]],[255,255,255]);
  }
  f.gameCanvas.width=940*scale;f.gameCanvas.height=550*scale;
  f.gameCanvas.getContext=()=>({getImageData(x,y,width,height){
    const data=new Uint8ClampedArray(width*height*4);
    for(let row=0;row<height;row++)for(let col=0;col<width;col++) {
      const xx=Math.floor((x+col)/scale),yy=Math.floor((y+row)/scale);
      if(xx>=0&&xx<940&&yy>=0&&yy<550)data.set(rgba.subarray((yy*940+xx)*4,(yy*940+xx)*4+4),(row*width+col)*4);
    }
    return {data,width,height};
  }});
  if(scale!==1)for(const node of f.stage.children){node.x*=scale;node.y*=scale;node.scaleX=scale;node.scaleY=scale;}
  return f;
}

test("all letter rows, punctuation, space and special keycaps recognize stars even when grey",()=>{
  for(const [key,x,y] of keycaps) {
    const value=pixelGame([[x,y]]).read();
    assert.equal(value.layout,"keyboard-stars",`layout at ${key} ${x},${y}`);
    assert.deepEqual(Array.from(value.cues,c=>c.key),[key],`key at ${x},${y}`);
  }
});

test("stars on red I/E/D/C keycaps stay separate from the red background",()=>{
  const value=pixelGame([[558,239],[259,239],[277,295],[301,351]],{capColour:[255,106,86]}).read();
  assert.deepEqual(Array.from(value.cues,c=>c.key),["e","i","d","c"]);
});

test("blue, green, purple and grey key colours keep the same positional star targets",()=>{
  for(const capColour of [[15,175,225],[119,190,35],[178,118,245],[213,213,213]]) {
    const value=pixelGame([[558,239],[518,295],[543,351]],{capColour}).read();
    assert.deepEqual(Array.from(value.cues,c=>c.key),["i","j","m"],`cap colour ${capColour}`);
  }
});

test("red keycaps without a star do not produce false star inputs",()=>{
  const value=pixelGame([],{capColour:[255,106,86]}).read();
  assert.equal(value.layout,"keyboard-stars");assert.equal(value.cue,null);assert.equal(value.cues.length,0);
});

test("red I star is recognized on a doubled canvas with no display list",()=>{
  const f=pixelGame([[558,239]],{capColour:[255,106,86],scale:2});delete f.view.stage;
  assert.equal(f.read().cue.key,"i");
});

test("reader and runner continue through red I/E/I stars after eleven points",async()=>{
  const frames=[pixelGame([[558,239]],{capColour:[255,106,86]}),pixelGame([[259,239]],{capColour:[255,106,86]}),pixelGame([[558,239]],{capColour:[255,106,86]})];
  for(const [i,f] of frames.entries()){f.stage.children[0].text="0";f.stage.children[1].text=String(11+i);}
  let now=0,index=0;const inputs=[],events=[];
  const runner=new AutoRunner({now:()=>now,status(){},attach:async()=>{},detach:async()=>events.push("detach"),prepare:async()=>{},guard:async()=>{},
    sleep:async(ms,signal)=>{now+=ms;if(now>7000||signal.aborted)throw new DOMException("Stopped","AbortError");},
    snapshot:async()=>index<frames.length?frames[index].read():{detected:true,ready:true,focused:true,documentToken:frames[0].read().documentToken,state:"complete",complete:true,menu:[],cue:null},
    key:async(tab,event)=>{
      events.push(event);if(event.type!=="char")return;
      assert.equal(event.text,["i","e","i"][index]);inputs.push(event.text);index++;
    }});
  runner.start({tabId:7,speed:1800,targetMs:0});await runner.current.done;
  assert.equal(runner.status.state,"done",runner.status.message);assert.deepEqual(inputs,["i","e","i"]);
  assert.deepEqual(events.filter(e=>e.type==="rawKeyDown").map(e=>e.code),["KeyI","KeyE","KeyI"]);
  assert.equal(events.at(-2).type,"keyUp");assert.equal(events.at(-1),"detach");
});

test("four keyboard stars are separate targets and top counters exclude the timer",()=>{
  const f=pixelGame([[316,239],[669,239],[220,295],[543,351]]),first=f.read();
  assert.deepEqual(Array.from(first.cues,c=>c.key),["r","p","s","m"]);
  assert.equal(first.errors,"22");assert.equal(first.progress,"16");
  f.stage.children[1].text="17";f.stage.children[2].text="0";f.stage.children[3].text="59";
  assert.deepEqual(Array.from(f.read().cues,c=>c.token),Array.from(first.cues,c=>c.token));
});

test("pixel-only stars work without a stage and at doubled canvas resolution",()=>{
  const f=pixelGame([[145,239],[747,295],[713,351]],{scale:2});delete f.view.stage;
  const value=f.read();assert.equal(value.source,"canvas");
  assert.deepEqual(Array.from(value.cues,c=>c.key),["q","ä","-"]);
});

test("no stars, decorative score stars and stars outside a full keyboard generate no input",()=>{
  assert.equal(pixelGame().read().cue,null);
  assert.equal(pixelGame([[316,239]],{keyboard:false}).read().cue,null);
});

test("a recycled star position can use the visible CreateJS star occurrence ID",()=>{
  const f=pixelGame([[316,239]]);
  const make=()=>new DisplayNode({x:316,y:239,graphics:{_instructions:[{x:0,y:0,radius:21,sides:5,pointSize:.5}]}});
  f.stage.add(make());const first=f.read().cue.token;
  f.stage.children.pop();f.stage.add(make());assert.notEqual(f.read().cue.token,first);
});

test("bottom-right green arrow uses Space before static gameplay letters",()=>{
  const f=pixelGame([],{keyboard:false,arrow:true});f.stage.add(textNode("Q",200,200));
  const value=f.read();assert.equal(value.state,"instruction");assert.equal(value.greenNextArrow,true);
  assert.equal(value.button.key," ");assert.equal(value.cue,null);
  delete f.view.stage;assert.equal(f.read().button.key," ");
});

test("a green rectangle without an arrow is not an instruction control",()=>{
  assert.notEqual(pixelGame([],{keyboard:false,greenBox:true}).read().state,"instruction");
});

test("known completed-lesson close and remaining-round level selection keep their actions",()=>{
  const done=pixelGame([],{keyboard:false,arrow:true});done.stage.add(textNode("Oppitunti suoritettu",640,20));
  assert.equal(done.read().button.kind,"close");
  const levels=pixelGame([],{keyboard:false,arrow:true});levels.stage.add(textNode("Valitse taso",350,200),textNode("3 kierrosta jäljellä",340,155));
  assert.equal(levels.read().state,"level-menu");assert.equal(levels.read().roundsRemaining,3);
});

const cue=(key,id=key)=>({key,kind:"keyboard-star",code:`Key${key.toUpperCase()}`,token:`doc:star:${id}`,activeKeys:["r","p","s","m"]});
function runnerGame({keys=["r","p","s","m"],linger=false,noScore=false,repeat=false,ignored=false,move=false,pause=false,physical=false,start=false}={}) {
  let now=0,score=0,phase="playing",remaining=[...keys],visible=[...keys],blank=false,guarded=false,started=!start,ignoredOnce=false;
  const inputs=[],times=[],events=[];let runner;
  const io={now:()=>now,status(){},attach:async()=>{},detach:async()=>events.push("detach"),prepare:async()=>{},
    sleep:async(ms,signal)=>{
      now+=ms;if(runner.current?.paused)runner.resume();
      if(blank){blank=false;visible=[keys[0]];remaining=[keys[0]];}
      if(now>15_000)runner.current.controller.abort();
      if(signal.aborted)throw new DOMException("Stopped","AbortError");
    },guard:async()=>{
      if(!guarded){guarded=true;if(move){visible=remaining=["p"];}if(pause)runner.pause();}
    },snapshot:async()=>{
      const cues=visible.map(k=>physical?{...cue("Shift"),code:"ShiftRight",token:"doc:star:ShiftRight"}:cue(k));
      const value={detected:true,ready:true,focused:true,documentToken:"doc",state:phase,menu:[],errors:"0",progress:noScore?"":String(score),
        layout:phase==="playing"?"keyboard-stars":undefined,cues,cue:phase==="playing"?cues[0]??null:null,complete:phase==="complete"};
      if(repeat&&visible.length===0&&phase==="playing")blank=true;
      return value;
    },click:async()=>{throw new Error("Unexpected menu click");},key:async(tab,event)=>{
      events.push(event);
      if(physical?event.type!=="rawKeyDown":event.type!=="char")return;
      const key=physical?event.key:event.text;inputs.push(key);times.push(now);
      if(key===" "){assert.equal(started,false);started=true;return;}
      assert.equal(started,true,"letters must follow startup Space");
      if(ignored&&!ignoredOnce){ignoredOnce=true;return;}
      assert.equal(key,physical?"Shift":remaining[0],"do not resend a consumed or stale star");
      remaining.shift();score++;
      if(!linger)visible=visible.filter(k=>k!==key);
      if(!remaining.length) {
        if(repeat&&score===1){visible=[];}else phase="complete";
      }
    }};
  runner=new AutoRunner(io);
  return {runner,inputs,times,events};
}
async function finish(f,extra={}) {
  f.runner.start({tabId:7,speed:1800,targetMs:0,...extra});await f.runner.current.done;
  assert.equal(f.runner.status.state,"done",f.runner.status.message);
}

test("each visible star is pressed once while score changes and consumed stars still linger",async()=>{
  const f=runnerGame({linger:true});await finish(f);assert.deepEqual(f.inputs,["r","p","s","m"]);
});

test("star disappearance alone acknowledges the input when no score is readable",async()=>{
  const f=runnerGame({noScore:true});await finish(f);assert.deepEqual(f.inputs,["r","p","s","m"]);
});

test("a new star at the same key is pressed after a visible absence",async()=>{
  const f=runnerGame({keys:["r"],repeat:true,noScore:true});await finish(f);assert.deepEqual(f.inputs,["r","r"]);
});

test("an ignored star key is retried only after a delayed acknowledgment window",async()=>{
  const f=runnerGame({keys:["r"],ignored:true});await finish(f);assert.deepEqual(f.inputs,["r","r"]);
  assert.ok(f.times[1]-f.times[0]>=1500);
});

test("moving stars are re-read after the guard instead of pressing the old key",async()=>{
  const f=runnerGame({keys:["r"],move:true});await finish(f);assert.deepEqual(f.inputs,["p"]);
});

test("pause during the guard resumes with current star targets",async()=>{
  const f=runnerGame({keys:["r","p"],pause:true});await finish(f);assert.deepEqual(f.inputs,["r","p"]);
});

test("keyboard stars still receive one delayed startup Space without a caption",async()=>{
  const f=runnerGame({keys:["r","p"],start:true});await finish(f,{startSpace:true});assert.deepEqual(f.inputs,[" ","r","p"]);
});

test("physical star key transport releases Shift and emits no text",async()=>{
  const f=runnerGame({keys:["Shift"],physical:true});await finish(f);
  assert.deepEqual(f.inputs,["Shift"]);assert.deepEqual(f.events.filter(e=>e?.code).map(e=>[e.type,e.code,e.location]),[["rawKeyDown","ShiftRight",2],["keyUp","ShiftRight",2]]);
  assert.equal(f.events.at(-1),"detach");
  for(const code of ["Tab","CapsLock","ShiftLeft","ShiftRight","BracketRight"]) {
    assert.deepEqual(physicalKeyEvents(code).map(e=>e.type),["rawKeyDown","keyUp"]);
  }
  assert.throws(()=>physicalKeyEvents("Unrecognized"));
});

test("stopping during a physical star key still releases the key",async()=>{
  let now=0;const events=[];
  const target={...cue("Shift"),code:"ShiftLeft"};
  const runner=new AutoRunner({now:()=>now,status(){},attach:async()=>{},detach:async()=>events.push("detach"),prepare:async()=>{},guard:async()=>{},
    sleep:async(ms,signal)=>{now+=ms;if(signal.aborted)throw new DOMException("Stopped","AbortError");},
    snapshot:async()=>({detected:true,ready:true,focused:true,documentToken:"doc",state:"playing",layout:"keyboard-stars",cues:[target],cue:target,menu:[],errors:"0",progress:"0"}),
    key:async(tab,event)=>{events.push(event);if(event.type==="rawKeyDown")runner.current.controller.abort();}});
  runner.start({tabId:7,speed:1800,targetMs:0});await runner.current.done;
  assert.equal(runner.status.state,"stopped");assert.equal(events.at(-2).type,"keyUp");assert.equal(events.at(-2).modifiers,0);assert.equal(events.at(-1),"detach");
});

test("an unexpected keyboard-star error prevents sending the next star",async()=>{
  let now=0,errors=0;const inputs=[];
  const runner=new AutoRunner({now:()=>now,status(){},attach:async()=>{},detach:async()=>{},prepare:async()=>{},guard:async()=>{},
    sleep:async(ms,signal)=>{now+=ms;if(signal.aborted)throw new DOMException("Stopped","AbortError");},
    snapshot:async()=>({detected:true,ready:true,focused:true,documentToken:"doc",state:"playing",layout:"keyboard-stars",cues:[cue("r"),cue("p")],cue:cue("r"),menu:[],errors:String(errors),progress:"0"}),
    key:async(tab,e)=>{if(e.type==="char"){inputs.push(e.text);errors++;}}});
  runner.start({tabId:7,speed:1800,targetMs:0});await runner.current.done;
  assert.equal(runner.status.state,"error");assert.deepEqual(inputs,["r"]);assert.match(runner.status.message,/incorrect key/);
});

test("already acknowledged lingering stars do not count as ongoing practice",async()=>{
  let now=0,progress=0,pressedAt=null;const inputs=[];
  const runner=new AutoRunner({now:()=>now,status(){},attach:async()=>{},detach:async()=>{},prepare:async()=>{},guard:async()=>{},
    sleep:async(ms,signal)=>{now+=ms;if(signal.aborted)throw new DOMException("Stopped","AbortError");},
    snapshot:async()=>{
      const fading=pressedAt===null||now-pressedAt<600,cues=fading?[cue("r")]:[];
      return {detected:true,ready:true,focused:true,documentToken:"doc",state:now>4500?"complete":"playing",complete:now>4500,
        layout:now>4500?undefined:"keyboard-stars",cues,cue:now>4500?null:cues[0]??null,menu:[],errors:"0",progress:String(progress)};
    },
    key:async(tab,e)=>{if(e.type==="char"){inputs.push(e.text);progress++;pressedAt=now;}}});
  await finish({runner});assert.deepEqual(inputs,["r"]);assert.ok(runner.status.activeMs<800,`unexpected waiting time: ${runner.status.activeMs}`);
});

test("rare mistakes never choose another currently marked star",()=>{
  const m=new RareMistakes(()=>0);m.remaining=0;
  assert.equal(m.choose({...cue("r"),alternatives:["p","s","m"]}),"a");
  assert.equal(m.choose({...cue("r"),activeKeys:[..."asdfjklöqwertyuiop"]}),null);
});

test("an unlabeled green arrow instruction advances before the next keyboard star",async()=>{
  let now=0,phase="instruction";const inputs=[],guide=pixelGame([],{keyboard:false,arrow:true});
  const runner=new AutoRunner({now:()=>now,status(){},attach:async()=>{},detach:async()=>{},prepare:async()=>{},guard:async()=>{},
    sleep:async(ms,signal)=>{now+=ms;if(now>6000||signal.aborted)throw new DOMException("Stopped","AbortError");},
    snapshot:async()=>phase==="instruction"?guide.read():{detected:true,ready:true,focused:true,documentToken:"doc",state:phase,menu:[],errors:"0",progress:"0",
      layout:phase==="playing"?"keyboard-stars":undefined,cues:[cue("r")],cue:phase==="playing"?cue("r"):null,complete:phase==="complete"},
    click:async(tab,a)=>{assert.equal(a.key," ");assert.equal(a.sourceState,"instruction");inputs.push(" ");phase="playing";return true;},
    key:async(tab,e)=>{if(e.type==="char"){assert.equal(e.text,"r");inputs.push(e.text);phase="complete";}}});
  await finish({runner},{startSpace:false});assert.deepEqual(inputs,[" ","r"]);
});

test("the comma star stays separate from the illustrated hand",()=>{
  const game=pixelGame([[600,351]],{capColour:[247,163,128]});
  assert.deepEqual(Array.from(game.read().cues,c=>c.code),["Comma"]);
});
