import test from "node:test";
import assert from "node:assert/strict";
import {AutoRunner} from "../extension/lib/auto-runner.js";

// A game can refill the same four keycaps between snapshots, reusing every
// display object. The score changes but neither position nor token changes.
function pooledGame({keys=["r","p","s","m"],batches=4,scoreReadable=true,loseFocus=false}={}) {
  let now=0,batch=0,progress=0,remaining=new Set(keys),focused=true,focusLost=false;
  const inputs=[],statuses=[],events=[];let runner;
  const io={now:()=>now,status:s=>statuses.push(s),attach:async()=>{},detach:async()=>events.push("detach"),
    prepare:async()=>{focused=true;},guard:async()=>{},
    sleep:async(ms,signal)=>{now+=ms;if(now>24000)runner.current.controller.abort();if(signal.aborted)throw new DOMException("Stopped","AbortError");},
    snapshot:async()=>{
      const cues=keys.map(key=>({key,code:`Key${key.toUpperCase()}`,kind:"keyboard-star",token:`doc:pooled:${key}`,activeKeys:keys}));
      if(loseFocus&&!focusLost&&batch===1){focused=false;focusLost=true;}
      return {detected:true,ready:true,focused,documentToken:"doc",menu:[],state:batch===batches?"complete":"playing",complete:batch===batches,
        layout:batch===batches?undefined:"keyboard-stars",cues,cue:batch===batches?null:cues[0],errors:"0",progress:scoreReadable?String(progress):""};
    },key:async(tab,event)=>{
      events.push(event);if(event.type!=="char")return;
      assert.equal(focused,true,"restore focus before recycled stars");
      assert.ok(remaining.has(event.text),`do not repeat a consumed, lingering star: ${event.text}`);
      remaining.delete(event.text);inputs.push(event.text);progress++;
      if(!remaining.size){batch++;remaining=new Set(keys);}
    }};
  runner=new AutoRunner(io);
  return {runner,inputs,statuses,events,now:()=>now};
}

async function finish(f) {
  f.runner.start({tabId:7,speed:1800,targetMs:0,continuous:true});await f.runner.current.done;
  // Stop via an explicit course-complete fixture only after every requested
  // batch. Continuous mode otherwise waits for the user, so the last key
  // cancels the run in the wrapper below.
}

async function completeBatches(f,count) {
  const key=f.runner.io.key;
  f.runner.io.key=async(...args)=>{await key(...args);if(f.inputs.length===count&&args[1].type==="keyUp")f.runner.current.controller.abort();};
  await finish(f);
  assert.equal(f.runner.status.state,"stopped",f.runner.status.message);
  assert.equal(f.inputs.length,count,"all batches must finish before the short timeout");
}

test("reused star objects refill six batches without a visible empty frame",async()=>{
  const f=pooledGame({batches:6});await completeBatches(f,24);
  assert.deepEqual(f.inputs,Array.from({length:6},()=>["r","p","s","m"]).flat());
  assert.ok(f.now()<16000);
});

test("the same single pooled key can be pressed repeatedly after acknowledgment",async()=>{
  const f=pooledGame({keys:["r"],batches:5});await completeBatches(f,5);
  assert.deepEqual(f.inputs,["r","r","r","r","r"]);
});

test("an unreadable score does not lock the queue to the first unchanged star",async()=>{
  const f=pooledGame({batches:3,scoreReadable:false});await completeBatches(f,12);
  assert.deepEqual(f.inputs,Array.from({length:3},()=>["r","p","s","m"]).flat());
});

test("focus lost while all pooled positions are marked is restored before resuming",async()=>{
  const f=pooledGame({batches:3,loseFocus:true});await completeBatches(f,12);
  assert.equal(f.events.at(-2).type,"keyUp");assert.equal(f.events.at(-1),"detach");
});

test("a single missing animation frame does not immediately resend the consumed star",async()=>{
  let now=0,progress=0,blink=false,phase="playing";const inputs=[];
  const target=key=>({key,code:`Key${key.toUpperCase()}`,kind:"keyboard-star",token:`doc:${key}`,activeKeys:["r","p"]});
  const runner=new AutoRunner({now:()=>now,status(){},attach:async()=>{},detach:async()=>{},prepare:async()=>{},guard:async()=>{},
    sleep:async(ms,signal)=>{now+=ms;if(now>4000||signal.aborted)throw new DOMException("Stopped","AbortError");},
    snapshot:async()=>{
      const hidden=progress===1&&!blink;if(hidden)blink=true;
      const cues=(hidden?["p"]:["r","p"]).map(target);
      return {detected:true,ready:true,focused:true,documentToken:"doc",state:phase,complete:phase==="complete",menu:[],
        layout:phase==="playing"?"keyboard-stars":undefined,cues,cue:phase==="playing"?cues[0]:null,errors:"0",progress:String(progress)};
    },key:async(tab,e)=>{
      if(e.type!=="char")return;assert.equal(e.text,inputs.length?"p":"r");inputs.push(e.text);progress++;
      if(progress===2)phase="complete";
    }});
  runner.start({tabId:7,speed:1800,targetMs:0});await runner.current.done;
  assert.equal(runner.status.state,"done",runner.status.message);assert.deepEqual(inputs,["r","p"]);
});

test("a pause does not consume the pending star acknowledgment window",async()=>{
  let now=0,paused=false,phase="playing";const times=[];
  const target={key:"r",code:"KeyR",kind:"keyboard-star",token:"doc:r",activeKeys:["r"]};
  const runner=new AutoRunner({now:()=>now,status(){},attach:async()=>{},detach:async()=>{},prepare:async()=>{},guard:async()=>{},
    sleep:async(ms,signal)=>{
      now+=ms;
      if(times.length===1&&!paused){paused=true;runner.pause();now+=3000;runner.resume();}
      if(now>7000||signal.aborted)throw new DOMException("Stopped","AbortError");
    },snapshot:async()=>({detected:true,ready:true,focused:true,documentToken:"doc",state:phase,complete:phase==="complete",menu:[],
      layout:phase==="playing"?"keyboard-stars":undefined,cues:[target],cue:phase==="playing"?target:null,errors:"0",progress:"0"}),
    key:async(tab,e)=>{if(e.type==="char"){times.push(now);if(times.length===2)phase="complete";}}});
  runner.start({tabId:7,speed:1800,targetMs:0});await runner.current.done;
  assert.equal(runner.status.state,"done",runner.status.message);assert.equal(times.length,2);assert.ok(times[1]-times[0]>=4500);
});
