import test from "node:test";
import assert from "node:assert/strict";
import {RareMistakes} from "../extension/lib/rare-mistakes.js";
import {AutoRunner} from "../extension/lib/auto-runner.js";

test("random mistakes have 1,000 to 1,800 correct inputs between them",()=>{
  for(const random of [()=>0,()=>.5,()=>.999999]) {
    const p=new RareMistakes(random),cue={key:"a",alternatives:["a","w","e"]};
    let gap=0;
    for(let j=0;j<5;j++) {
      while(!p.choose(cue)){p.correct();gap++;assert.ok(gap<=1800);}
      assert.ok(gap>=1000);
      assert.notEqual(p.choose(cue),cue.key);
      p.reset();gap=0;
    }
  }
});

test("mistakes never target Space, Enter, punctuation or menu navigation",()=>{
  const p=new RareMistakes(()=>0);
  for(let i=0;i<1000;i++)p.correct();
  for(const key of [" ","\n",".","1"])assert.equal(p.choose({key}),null);
  assert.equal(p.choose({key:"a",alternatives:["a","w"]}),"w");
});

function fixture({advanceWrong=false,delayed=false,extraError=false,ignored=false,stopWrong=false,pauseWrong=false,pauseMs=0,count=1003}={}) {
  let now=0,index=0,errors=0,wrong=0,pending=false,wrongAt=0;
  const events=[],status=[];
  const keys=Array.from({length:count},(_,i)=>i%2?"w":"a");
  let runner;
  const io={now:()=>now,random:()=>0,status:s=>status.push(s),attach:async()=>{},detach:async()=>events.push("detach"),
    prepare:async()=>{},guard:async()=>{},
    snapshot:async()=>{
      if(pending && now-wrongAt>=400){pending=false;errors++;}
      return {detected:true,ready:true,focused:true,documentToken:"doc",errors:String(errors),
        state:index<keys.length?"playing":"complete",complete:index===keys.length,
        cue:index<keys.length?{key:keys[index],token:`doc:${index}`,alternatives:["a","w"]}:null,menu:[]};
    },
    sleep:async(ms,signal)=>{
      now+=ms;
      if(pauseWrong && runner.current.paused){now+=pauseMs;runner.resume();}
      if(signal.aborted)throw new DOMException("Stopped","AbortError");
    },
    key:async(tabId,event)=>{
      events.push(event);
      if(event.type!=="char")return;
      if(event.text===keys[index]) {
        index++;
        if(extraError && wrong)errors++;
      } else {
        wrong++;wrongAt=now;
        if(!ignored){if(delayed)pending=true;else errors++;}
        if(advanceWrong)index++;
        if(stopWrong)runner.current.controller.abort();
        if(pauseWrong)runner.pause();
      }
    }};
  runner=new AutoRunner(io);
  return {runner,events,status,get index(){return index;},get wrong(){return wrong;},get errors(){return errors;}};
}
const config={tabId:7,speed:1800,targetMs:0,rareMistakes:true};

for(const scenario of [{},{delayed:true},{advanceWrong:true},{ignored:true},{pauseWrong:true},{pauseWrong:true,pauseMs:9000}]) {
  test(`an isolated wrong letter rechecks the cue and continues: ${JSON.stringify(scenario)}`,async()=>{
    const f=fixture(scenario);f.runner.start(config);await f.runner.current.done;
    assert.equal(f.runner.status.state,"done",f.runner.status.message);
    assert.equal(f.wrong,1);assert.equal(f.index,1003);
    assert.equal(f.events.at(-1),"detach");
    const chars=f.events.filter(e=>e.type==="char");
    assert.equal(chars.length,scenario.advanceWrong?1003:1004);
    assert.equal(f.events.filter(e=>e.type==="keyUp").length,chars.length);
  });
}

test("a genuine additional error is not hidden by the intentional mistake allowance",async()=>{
  const f=fixture({extraError:true});f.runner.start(config);await f.runner.current.done;
  assert.equal(f.runner.status.state,"error");assert.equal(f.wrong,1);
  assert.equal(f.index,1001);assert.equal(f.errors,2);
});

test("stop during an intentional wrong letter still releases the key",async()=>{
  const f=fixture({stopWrong:true});f.runner.start(config);await f.runner.current.done;
  assert.equal(f.runner.status.state,"stopped");assert.equal(f.wrong,1);
  assert.equal(f.events.at(-2).type,"keyUp");assert.equal(f.events.at(-1),"detach");
});

test("a short exercise receives no intentional mistakes",async()=>{
  const f=fixture({count:50});f.runner.start(config);await f.runner.current.done;
  assert.equal(f.wrong,0);assert.equal(f.runner.status.state,"done");
});
