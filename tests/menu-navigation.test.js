import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {lessonNavigation} from "../extension/lib/game-reader.js";

const course="TMIT3-fin-0058",origin="https://koulu.nappistaituri.fi";
function fixture() {
  const document={activeElement:null,elements:[]};
  const node=(patch={})=>({tabIndex:0,disabled:false,className:"",getClientRects:()=>[{}],getAttribute:()=>null,
    querySelector:()=>null,closest:()=>null,matches:()=>false,...patch});
  for(let i=0;i<7;i++)document.elements.push(node());
  for(let i=1;i<=7;i++)document.elements.push(node({href:`${origin}/applet/${course}/A00${i}`,className:i===1?"lesson-box completed":"lesson-box"}));
  let attr=null;
  document.body={getAttribute:()=>attr,setAttribute:(k,v)=>{attr=v;},removeAttribute:()=>{attr=null;},focus:()=>{document.activeElement=document.body;}};
  document.querySelectorAll=()=>document.elements;
  const context=vm.createContext({document,location:new URL(`${origin}/studying`),URL,getComputedStyle:()=>({display:"block",visibility:"visible"}),options:null});
  return {document,read:(number,reset=false)=>{context.options={course,href:`${origin}/applet/${course}/A00${number}`,reset};return vm.runInContext(`(${lessonNavigation.toString()})(options)`,context);}};
}

test("one tabbable lesson per card gives calibrated counts 9 through 14 for lessons 2 through 7",()=>{
  const f=fixture();
  for(let number=2;number<=7;number++) {
    const plan=f.read(number,true);
    assert.equal(plan.found,true);
    assert.equal(plan.tabs,number+7);
    assert.equal(f.document.activeElement,f.document.body);
    f.document.activeElement=f.document.elements[plan.tabs-1];
    assert.equal(f.read(number).focused,true);
  }
  assert.equal(f.read(1).found,false);
});

test("Tab order recalculates when a preceding control is removed and refuses disabled lessons",()=>{
  const f=fixture();
  f.document.elements[0].tabIndex=-1;
  assert.equal(f.read(2).tabs,8);
  f.document.elements[8].disabled=true;
  assert.equal(f.read(2).found,false);
});
