import test from 'node:test';
import assert from 'node:assert/strict';
import {installWalletDetailMotion} from './detail-motion.js';

function fixture(reduced=false){
  const classes=(...names)=>{const set=new Set(names);return{add:name=>set.add(name),remove:name=>set.delete(name),contains:name=>set.has(name)};};
  const element=()=>({style:{removeProperty(name){delete this[name];}},classList:classes(),setAttribute(){},remove(){this.removed=true;}});
  const overlay={classList:classes('open')},modal={...element(),dataset:{qsDetailKey:'asset:QMS'}};modal.classList.add('qs-detail-shell');
  const groups=[element(),element(),element()],buttons=Array.from({length:5},(_,i)=>({...element(),offsetLeft:4+i*80}));
  let selected=buttons[1],observer,resize,preferenceListener,indicator;
  const ranges={...element(),querySelector:()=>selected,prepend:node=>{indicator=node;}};
  modal.querySelector=selector=>selector==='.qs-chart-ranges'?ranges:null;
  modal.querySelectorAll=()=>groups;
  const doc={getElementById:id=>id==='overlay'?overlay:modal,createElement:element};
  const preference={matches:reduced,addEventListener:(_,fn)=>{preferenceListener=fn;},removeEventListener(){}};
  const win={matchMedia:()=>preference,MutationObserver:class{constructor(fn){observer=fn;}observe(){}disconnect(){}},ResizeObserver:class{constructor(fn){resize=fn;}observe(){}disconnect(){}}};
  const animations=[],animate=(node,frames,options)=>{const control={node,frames,options,stopped:false,stop(){this.stopped=true;}};animations.push(control);return control;};
  const dispose=installWalletDetailMotion(doc,win,animate);
  return{modal,overlay,ranges,buttons,animations,dispose,preference,get indicator(){return indicator;},scan:()=>observer(),select:i=>{selected=buttons[i];observer();},resize:()=>resize(),reduce:()=>{preference.matches=true;preferenceListener();}};
}

test('detail motion animates once and data mutations do not replay dialog entry',()=>{
  const h=fixture();const count=h.animations.length;assert.ok(count>=2);
  assert.equal(h.animations[0].options.type,'spring');h.scan();h.scan();assert.equal(h.animations.length,count);
  assert.equal(h.indicator.style.transform,'translateX(80px)');h.dispose();
});

test('range selection moves a shared indicator and preserves existing controls',()=>{
  const h=fixture(),indicator=h.indicator,button=h.buttons[3];h.select(3);
  assert.equal(h.indicator,indicator);assert.equal(h.buttons[3],button);assert.equal(h.animations.at(-1).frames.x,240);
  h.select(4);assert.ok(h.animations.at(-2).stopped);assert.equal(h.animations.at(-1).frames.x,320);h.dispose();
});

test('reduced motion and responsive measurements use static range positioning',()=>{
  const h=fixture(true);assert.equal(h.animations.length,0);h.select(2);assert.equal(h.indicator.style.transform,'translateX(160px)');
  h.buttons[2].offsetLeft=124;h.resize();assert.equal(h.indicator.style.transform,'translateX(120px)');assert.equal(h.animations.length,0);h.dispose();
});

test('closing a detail or changing motion preferences cancels active animation',()=>{
  const h=fixture();h.reduce();assert.ok(h.animations.every(a=>a.stopped));const indicator=h.indicator;
  h.overlay.classList.remove('open');h.scan();assert.ok(indicator.removed);assert.equal(h.modal.classList.contains('qs-detail-motion'),false);h.dispose();
});
