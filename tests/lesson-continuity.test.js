import test from "node:test";
import assert from "node:assert/strict";
import {AutoRunner} from "../extension/lib/auto-runner.js";
import {gameFixture,bubble} from "./fixtures/game-fixture.js";
import {paintRightHandPrompt} from "./fixtures/right-hand-prompt.js";

test("one continuous run survives a missing lesson body and five ignored shifted start Spaces",async()=>{
  const f=gameFixture({nodes:[bubble("J",226,225,60)]});
  paintRightHandPrompt(f,{dx:50});
  const instruction=f.read();
  let now=0,phase="first-intro",loadingAt=0,spaces=0,attach=0,detach=0;
  const keys=[],spaceTimes=[],statuses=[];
  let runner;
  const page=()=>{
    if(phase==="missing")return {detected:false,ready:false,state:"unavailable"};
    if(phase==="first-intro")return {...instruction,documentToken:"lesson:1"};
    if(phase==="intro")return {...instruction,documentToken:"lesson:2"};
    return {detected:true,ready:true,focused:true,documentToken:phase==="first"||phase==="close"?"lesson:1":"lesson:2",
      state:phase==="close"?"lesson-complete":"playing",errors:"0",menu:[],
      cue:phase==="close"?null:{key:phase==="first"?"f":"j",token:`cue:${phase}`},
      button:phase==="close"?{kind:"close",token:"lesson-close",point:{x:900,y:30}}:null};
  };
  runner=new AutoRunner({now:()=>now,status:s=>statuses.push(s),attach:async()=>attach++,detach:async()=>detach++,
    prepare:async()=>{},guard:async()=>{},snapshot:async()=>page(),
    sleep:async(ms,signal)=>{now+=ms;if(phase==="missing"&&now-loadingAt>=900)phase="intro";
      if(signal.aborted)throw new DOMException("Stopped","AbortError");if(now>20000)throw new Error("Fixture timeout");},
    click:async(tab,action)=>{
      if(phase==="first-intro"){assert.equal(action.key," ");phase="first";}
      else if(phase==="close"){assert.equal(action.kind,"close");phase="missing";loadingAt=now;}
      else {assert.equal(phase,"intro");assert.equal(action.key," ");spaceTimes.push(now);if(++spaces===6)phase="second";}
      return true;
    },
    key:async(tab,event)=>{
      if(event.type!=="char")return;
      assert.notEqual(event.text," ","recognized instruction must cover the start Space");
      keys.push(event.text);
      if(phase==="first")phase="close";
      else {assert.equal(phase,"second");runner.current.controller.abort();}
    }});
  runner.start({tabId:7,speed:1800,continuous:true,startSpace:true});
  const run=runner.current;await run.done;
  assert.equal(runner.status.state,"stopped",runner.status.message);
  assert.deepEqual(keys,["f","j"]);assert.equal(spaces,6);
  assert.equal(attach,1);assert.equal(detach,1);
  assert.ok(statuses.some(s=>/Waiting for the lesson to load/.test(s.message)));
  assert.ok(statuses.every(s=>s.state!=="error"));
  for(let i=1;i<spaceTimes.length;i++)assert.ok(spaceTimes[i]-spaceTimes[i-1]>=1500);
});

test("a new round resetting the error counter re-arms a pooled cue without stopping",async()=>{
  let now=0,index=0;
  const keys=[];
  const runner=new AutoRunner({now:()=>now,status(){},attach:async()=>{},detach:async()=>{},prepare:async()=>{},guard:async()=>{},
    sleep:async(ms,signal)=>{now+=ms;if(signal.aborted)throw new DOMException("Stopped","AbortError");if(now>10000)throw new Error("Fixture timeout");},
    snapshot:async()=>({detected:true,ready:true,focused:true,documentToken:"doc",state:index<2?"playing":"complete",complete:index===2,
      cue:index<2?{key:"j",token:"pooled:j"}:null,errors:index===0?"3":"0",menu:[]}),
    key:async(tab,event)=>{if(event.type==="char"){keys.push(event.text);index++;}}});
  runner.start({tabId:7,speed:1800,targetMs:0});await runner.current.done;
  assert.equal(runner.status.state,"done",runner.status.message);assert.deepEqual(keys,["j","j"]);
});
