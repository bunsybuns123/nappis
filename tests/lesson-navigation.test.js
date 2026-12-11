import test from "node:test";
import assert from "node:assert/strict";
import {AutoRunner} from "../extension/lib/auto-runner.js";

function fixture(page) {
  let now=0;
  const clicks=[];
  const io={now:()=>now,status(){},attach:async()=>{},detach:async()=>{},prepare:async()=>{},guard:async()=>{},key:async()=>{},
    snapshot:async()=>page(), sleep:async(ms,signal)=>{now+=ms; if(signal.aborted) throw new DOMException("Stopped","AbortError");},
    click:async(tabId,action)=>{clicks.push(action);return true;}};
  return {runner:new AutoRunner(io),io,clicks};
}
const card=(number,completed=false)=>({kind:"menu",number,completed,token:`lesson:${number}`,point:{x:100,y:100}});

test("main lesson menu never chooses checked 1 when unchecked 2 exists",async()=>{
  let stage=0;
  const f=fixture(()=>({detected:true,ready:true,state:"menu",source:"dom",menuScope:"lessons",
    menu:stage===0?[card(1,true),card(7),card(3),card(2)]:[card(1,true),card(2,true)]}));
  f.io.click=async(tabId,action)=>{f.clicks.push(action);stage++;return true;};
  f.runner.start({tabId:7,speed:360,targetMs:1000});
  await f.runner.current.done;
  assert.deepEqual(f.clicks.map((x)=>x.number),[2]);
  assert.equal(f.runner.status.message,"All lessons completed");
});

test("an unfinished lesson still wins over an unvisited completed lesson",async()=>{
  let stage=0;
  const f=fixture(()=>({detected:true,ready:true,state:"menu",source:"dom",menuScope:"lessons",
    menu:stage===0?[{...card(2),token:"lesson:initial"},card(3,true)]:[card(2,true),card(3,true)]}));
  f.io.click=async(tabId,action)=>{f.clicks.push(action);stage++;return true;};
  f.runner.start({tabId:7,initialLesson:"initial",targetMs:1000});
  await f.runner.current.done;
  assert.deepEqual(f.clicks.map((x)=>x.number),[2]);
});

test("a result keeps its Space handshake even when the time target has been reached",async()=>{
  let stage=0;
  const f=fixture(()=>stage===0?{detected:true,ready:true,state:"playing",documentToken:"doc",focused:true,cue:{key:"f",token:"f"}}:
    stage===1?{detected:true,ready:true,state:"result",documentToken:"doc",exerciseComplete:true,button:{kind:"next",key:" ",token:"space"}}:
    stage===2?{detected:true,ready:true,state:"lesson-complete",documentToken:"doc",lessonComplete:true,complete:true,button:{kind:"close",token:"x",point:{x:908,y:33}}}:
    {detected:true,ready:true,state:"menu",menuScope:"lessons",menu:[card(1,true)]});
  f.io.key=async(tabId,event)=>{if(event.type==="char")stage=1;};
  f.io.click=async(tabId,action)=>{f.clicks.push(action);stage++;return true;};
  f.runner.start({tabId:7,speed:360,targetMs:0});
  await f.runner.current.done;
  assert.deepEqual(f.clicks.map((x)=>x.token),["space","x"]);
  assert.equal(f.runner.status.state,"done");
});

test("continuous mode crosses the target and starts the next lesson without restarting",async()=>{
  let stage=0;
  const f=fixture(()=>stage===0||stage===4?{detected:true,ready:true,state:"playing",documentToken:`doc${stage}`,focused:true,cue:{key:stage===0?"f":"s",token:`key${stage}`}}:
    stage===1?{detected:true,ready:true,state:"result",exerciseComplete:true,button:{kind:"next",key:" ",token:"space"}}:
    stage===2?{detected:true,ready:true,state:"lesson-complete",lessonComplete:true,complete:true,button:{kind:"close",token:"x",point:{x:908,y:33}}}:
    {detected:true,ready:true,state:"menu",menuScope:"lessons",menu:[card(1,true),card(2)]});
  const keys=[];
  f.io.key=async(tabId,event)=>{if(event.type==="char"){keys.push(event.text);if(stage===0)stage=1;else f.runner.current.controller.abort();}};
  f.io.click=async(tabId,action)=>{f.clicks.push(action);stage++;return true;};
  f.runner.start({tabId:7,speed:360,targetMs:0,continuous:true});
  await f.runner.current.done;
  assert.deepEqual(keys,["f","s"]);
  assert.deepEqual(f.clicks.map(x=>x.token),["space","x","lesson:2"]);
});

test("continuous mode stays attached at an all-checked menu and notices a new lesson",async()=>{
  let available=false;
  const f=fixture(()=>({detected:true,ready:true,state:"menu",menuScope:"lessons",menu:[card(1,true),...(available?[card(2)]:[])]}));
  let detached=false;
  f.io.detach=async()=>{detached=true;};
  f.io.sleep=async(ms,signal)=>{
    if(ms===1000){assert.equal(f.runner.status.state,"waiting");assert.equal(detached,false);available=true;}
    if(signal.aborted)throw new DOMException("Stopped","AbortError");
  };
  f.io.click=async(tabId,action)=>{f.clicks.push(action);f.runner.current.controller.abort();return true;};
  f.runner.start({tabId:7,continuous:true});
  await f.runner.current.done;
  assert.deepEqual(f.clicks.map(x=>x.number),[2]);
  assert.equal(detached,true);
});

test("continuous mode recovers game input focus before sending a key",async()=>{
  let focused=false, preparations=0;
  const f=fixture(()=>({detected:true,ready:true,state:"playing",focused,documentToken:"doc",cue:{key:"f",token:"f"}}));
  f.io.prepare=async()=>{preparations++;focused=true;};
  f.io.key=async(tabId,event)=>{if(event.type==="char")f.runner.current.controller.abort();};
  f.runner.start({tabId:7,continuous:true});
  await f.runner.current.done;
  assert.equal(preparations,1);
  assert.equal(f.runner.status.state,"stopped");
});

test("three remaining rounds choose increasing levels, Space after each and X only at lesson completion",async()=>{
  let phase="levels",remaining=3;
  const f=fixture(()=> {
    if(phase==="levels" && remaining) return {detected:true,ready:true,state:"level-menu",menuScope:"levels",exerciseToken:"exercise",roundsRemaining:remaining,recommendedLevel:2,
      menu:[1,2,3,4,5,6].map(number=>({kind:"level",number,token:`round${remaining}:level${number}`,point:{x:number*100,y:280}}))};
    if(phase==="playing")return {detected:true,ready:true,state:"playing",documentToken:"doc",focused:true,cue:{key:"f",token:`round${remaining}`}};
    if(phase==="result")return {detected:true,ready:true,state:"result",exerciseComplete:true,button:{kind:"next",key:" ",token:`result${remaining}`}};
    if(phase==="levels")return {detected:true,ready:true,state:"round-complete",roundsRemaining:0,button:{kind:"next",key:" ",token:"all-rounds"}};
    if(phase==="overview")return {detected:true,ready:true,state:"lesson-overview",button:{kind:"next",key:" ",token:"overview"}};
    return {detected:true,ready:true,state:"lesson-complete",lessonComplete:true,complete:true,button:{kind:"close",token:"x",point:{x:908,y:33}}};
  });
  f.io.key=async(tabId,event)=>{if(event.type==="char")phase="result";};
  f.io.click=async(tabId,action)=>{
    f.clicks.push(action);
    if(action.kind==="level")phase="playing";
    else if(phase==="result"){remaining--;phase="levels";}
    else if(phase==="levels")phase="overview";
    else if(phase==="overview")phase="finished";
    else f.runner.current.controller.abort();
    return true;
  };
  f.runner.start({tabId:7,speed:360,continuous:true});
  await f.runner.current.done;
  assert.deepEqual(f.clicks.filter(x=>x.kind==="level").map(x=>x.number),[2,3,4]);
  assert.deepEqual(f.clicks.filter(x=>x.key===" ").map(x=>x.token),["result3","result2","result1","all-rounds","overview"]);
  assert.equal(f.clicks.at(-1).token,"x");
});

test("a Space candidate must remain stable through loading delay before it is pressed",async()=>{
  let now=0,phase=0;
  const f=fixture(()=>({detected:true,ready:true,state:phase===1?"loading":"instruction",
    button:phase===1?null:{kind:"next",key:" ",token:phase===0?"old":"new",delayMs:1200}}));
  f.io.now=()=>now;
  f.io.sleep=async(ms,signal)=>{now+=ms;if(now>=1000 && now<1400)phase=1;else if(now>=1400)phase=2;
    if(signal.aborted)throw new DOMException("Stopped","AbortError");};
  f.io.click=async(tabId,action)=>{f.clicks.push({token:action.token,at:now});f.runner.current.controller.abort();return true;};
  f.runner.start({tabId:7,continuous:true});
  await f.runner.current.done;
  assert.equal(f.clicks.length,1);
  assert.equal(f.clicks[0].token,"new");
  assert.ok(f.clicks[0].at>=2600);
});
