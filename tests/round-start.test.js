import test from "node:test";
import assert from "node:assert/strict";
import {AutoRunner} from "../extension/lib/auto-runner.js";

function fixture({instruction=false,blankBoard=false,ignoreFirstSpace=false,rounds=1,loading=false,stopSpace=false,changeAfterSpace=false,leaveOnGuard=false,ambiguous=false,pauseOnGuard=false}={}) {
  let now=0,round=0,index=0,started=false,phase=instruction?"instruction":"playing",focused=true;
  let loadInserted=false,left=false,paused=false;
  const inputs=[],events=[],starts=[],statuses=[];
  const page=()=>({detected:true,ready:phase!=="loading",focused,documentToken:"doc",errors:"0",menu:[],
    state:phase==="playing"&&blankBoard&&!started?"round-ready":phase==="playing"&&ambiguous&&!started?"ambiguous":phase,
    timerToken:blankBoard?"1min":undefined,
    complete:phase==="complete",exerciseComplete:phase==="result",
    cue:phase==="playing"&&!((ambiguous||blankBoard)&&!started)?{key:changeAfterSpace&&started?"s":"f",token:`doc:${round}:${index}`} : null,
    button:phase==="instruction"?{kind:"next",key:" ",token:"intro"}:
      phase==="result"?{kind:"next",token:`next:${round}`,point:{x:100,y:100}}:null});
  let runner;
  const io={now:()=>now,status:s=>statuses.push(s),attach:async()=>{},detach:async()=>events.push("detach"),
    prepare:async()=>{focused=true;},guard:async()=>{
      if(leaveOnGuard&&!left){left=true;phase="instruction";}
      if(pauseOnGuard&&!paused){paused=true;runner.pause();}
    },snapshot:async()=>page(),
    sleep:async(ms,signal)=>{
      now+=ms;
      if(loading&&!loadInserted&&now>=1000){phase="loading";loadInserted=true;}
      else if(phase==="loading"&&now>=1600)phase="playing";
      if(runner.current?.paused)runner.resume();
      if(signal.aborted)throw new DOMException("Stopped","AbortError");
    },
    key:async(tab,event)=>{
      events.push(event);
      if(event.type!=="char")return;
      inputs.push(event.text);
      if(event.text===" "){
        assert.equal(started,false,"start Space must never repeat within a round");
        assert.equal(phase,"playing","fallback must not press Space in a different screen");
        starts.push(now);if(ignoreFirstSpace&&starts.length===1)return;started=true;if(stopSpace)runner.current.controller.abort();
      } else {
        assert.equal(started,true,"letters must wait for start Space");
        assert.equal(event.text,changeAfterSpace?"s":"f");
        if(++index===2)phase=round+1<rounds?"result":"complete";
      }
    },
    retryStart:async()=>{assert.equal(phase,"playing");assert.equal(started,false);starts.push(now);started=true;inputs.push(" ");},
    click:async(tab,action)=>{
      if(phase==="instruction") {assert.equal(action.key," ");inputs.push(" ");starts.push(now);started=true;phase="playing";}
      else {round++;index=0;started=false;phase="playing";}
      return true;
    }};
  runner=new AutoRunner(io);
  return {runner,inputs,events,starts,statuses};
}
const config={tabId:7,speed:1800,targetMs:0,startSpace:true};

test("no start banner still sends one delayed Space before any letters",async()=>{
  const f=fixture();f.runner.start(config);await f.runner.current.done;
  assert.equal(f.runner.status.state,"done",f.runner.status.message);
  assert.deepEqual(f.inputs,[" ","f","f"]);
  assert.ok(f.starts[0]>=1900);
  assert.equal(f.runner.status.sent,2,"start Space is not a typed letter or rare mistake");
});

test("a known instruction Space covers startup without an extra fallback Space",async()=>{
  const f=fixture({instruction:true});f.runner.start(config);await f.runner.current.done;
  assert.equal(f.runner.status.state,"done",f.runner.status.message);
  assert.deepEqual(f.inputs,[" ","f","f"]);
});

test("each new round gets one start Space even in the same iframe document",async()=>{
  const f=fixture({rounds:3});f.runner.start({...config,targetMs:1});await f.runner.current.done;
  assert.equal(f.runner.status.state,"done",f.runner.status.message);
  assert.deepEqual(f.inputs,[" ","f","f"," ","f","f"," ","f","f"]);
});

test("loading restarts the 1.2 second startup delay",async()=>{
  const f=fixture({loading:true});f.runner.start(config);await f.runner.current.done;
  assert.equal(f.runner.status.state,"done",f.runner.status.message);
  assert.equal(f.starts.length,1);assert.ok(f.starts[0]>=2800);
});

test("a letter revealed by Space is read again instead of using the stale letter",async()=>{
  const f=fixture({changeAfterSpace:true});f.runner.start(config);await f.runner.current.done;
  assert.equal(f.runner.status.state,"done",f.runner.status.message);
  assert.deepEqual(f.inputs,[" ","s","s"]);
});

test("an ambiguous game may be started but is still re-read before letter input",async()=>{
  const f=fixture({ambiguous:true});f.runner.start(config);await f.runner.current.done;
  assert.equal(f.runner.status.state,"done",f.runner.status.message);
  assert.deepEqual(f.inputs,[" ","f","f"]);
});

test("a screen change during the start guard uses the recognized instruction route",async()=>{
  const f=fixture({leaveOnGuard:true});f.runner.start(config);await f.runner.current.done;
  assert.equal(f.runner.status.state,"done",f.runner.status.message);
  assert.deepEqual(f.inputs,[" ","f","f"]);
});

test("pause during the start guard resumes with a fresh snapshot",async()=>{
  const f=fixture({pauseOnGuard:true});f.runner.start(config);await f.runner.current.done;
  assert.equal(f.runner.status.state,"done",f.runner.status.message);
  assert.deepEqual(f.inputs,[" ","f","f"]);
});

test("stopping during start Space still releases it and sends no letter",async()=>{
  const f=fixture({stopSpace:true});f.runner.start(config);await f.runner.current.done;
  assert.equal(f.runner.status.state,"stopped");
  assert.deepEqual(f.inputs,[" "]);
  assert.equal(f.events.at(-2).type,"keyUp");assert.equal(f.events.at(-1),"detach");
});

test("an instruction whose nonessential token keeps changing still sends Space",async()=>{
  let now=0,reads=0,phase="instruction";
  const presses=[];
  const runner=new AutoRunner({now:()=>now,status(){},attach:async()=>{},detach:async()=>{},prepare:async()=>{},guard:async()=>{},
    sleep:async(ms,signal)=>{now+=ms;if(signal.aborted)throw new DOMException("Stopped","AbortError");},
    snapshot:async()=>({detected:true,ready:true,focused:true,documentToken:"doc",state:phase,complete:phase==="complete",menu:[],
      cue:phase==="playing"?{key:"f",token:"f"}:null,
      button:phase==="instruction"?{kind:"next",key:" ",token:`intro:${++reads}`} : null}),
    retryStart:async()=>{assert.equal(phase,"playing");assert.equal(started,false);starts.push(now);started=true;inputs.push(" ");},
    click:async(tab,action)=>{assert.equal(action.key," ");presses.push({key:" ",at:now});phase="playing";return true;},
    key:async(tab,event)=>{if(event.type==="char"){presses.push({key:event.text,at:now});phase="complete";}}});
  runner.start(config);await runner.current.done;
  assert.equal(runner.status.state,"done",runner.status.message);
  assert.deepEqual(presses.map(p=>p.key),[" ","f"]);assert.ok(presses[0].at>=1900&&presses[0].at<2100);
});

test("an ignored instruction Space retries after 1.5 seconds without stopping the run",async()=>{
  let now=0,phase="instruction";
  const spaces=[];
  const runner=new AutoRunner({now:()=>now,status(){},attach:async()=>{},detach:async()=>{},prepare:async()=>{},guard:async()=>{},
    sleep:async(ms,signal)=>{now+=ms;if(signal.aborted)throw new DOMException("Stopped","AbortError");},
    snapshot:async()=>({detected:true,ready:true,focused:true,documentToken:"doc",state:phase,complete:phase==="complete",menu:[],
      cue:phase==="playing"?{key:"f",token:"f"}:null,button:phase==="instruction"?{kind:"next",key:" ",token:"intro"}:null}),
    retryStart:async()=>{assert.equal(phase,"playing");assert.equal(started,false);starts.push(now);started=true;inputs.push(" ");},
    click:async(tab,action)=>{assert.equal(action.key," ");assert.equal(action.documentToken,"doc");spaces.push(now);if(spaces.length===2)phase="playing";return true;},
    key:async(tab,event)=>{if(event.type==="char"){assert.equal(event.text,"f");phase="complete";}}});
  runner.start(config);await runner.current.done;
  assert.equal(runner.status.state,"done",runner.status.message);assert.equal(spaces.length,2);
  assert.ok(spaces[1]-spaces[0]>1500&&spaces[1]-spaces[0]<=1700);
});

test("two successive blank falling lanes restart once and accept their first letters", async()=>{
  const f=fixture({rounds:3,blankBoard:true});
  f.runner.start({...config,targetMs:1});
  await f.runner.current.done;
  assert.equal(f.runner.status.state,"done");
  assert.deepEqual(f.inputs,[" ","f","f"," ","f","f"," ","f","f"]);
});

test("an ignored start on an unchanged blank board gets one confirmed retry",async()=>{
  const f=fixture({blankBoard:true,ignoreFirstSpace:true});
  f.runner.start(config);await f.runner.current.done;
  assert.equal(f.runner.status.state,"done");
  assert.deepEqual(f.inputs,[" "," ","f","f"]);
  assert.ok(f.starts[1]-f.starts[0]>=6000);
});
