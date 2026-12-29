import test from 'node:test';
import assert from 'node:assert/strict';
import { installWalletDialogFocus } from './walletDialogFocus.js';
function fixture() {
 let portals=[],scan;const handlers={},app={inert:false};
 const doc={body:{},activeElement:null,querySelector:s=>s==='.app'?app:null,querySelectorAll:()=>portals,addEventListener:(name,fn)=>handlers[name]=fn,removeEventListener:name=>delete handlers[name]};
 const element=()=>({isConnected:true,disabled:false,getClientRects:()=>[{}],focus(){doc.activeElement=this;}});
 const trigger=element();doc.activeElement=trigger;
 const win={requestAnimationFrame:fn=>fn(),MutationObserver:class{constructor(fn){scan=fn;}observe(){}disconnect(){}}};
 const first=element(),last=element(),dialog={querySelectorAll:()=>[first,last],contains:el=>el===first||el===last};
 const dispose=installWalletDialogFocus(doc,win);
 return {doc,app,trigger,first,last,dialog,handlers,dispose,open(){portals=[dialog];scan();},close(){portals=[];scan();}};
}
test('vault portals focus the first control and make the underlying wallet inert',()=>{
 const h=fixture();h.open();assert.equal(h.app.inert,true);assert.equal(h.doc.activeElement,h.first);h.dispose();
});
test('Tab and Shift+Tab stay inside the active vault dialog',()=>{
 const h=fixture();h.open();const e={key:'Tab',preventDefault(){},stopPropagation(){}};
 h.last.focus();h.handlers.keydown(e);assert.equal(h.doc.activeElement,h.first);
 h.first.focus();h.handlers.keydown({...e,shiftKey:true});assert.equal(h.doc.activeElement,h.last);h.dispose();
});
test('closing a portal restores the wallet and the original focus target',()=>{
 const h=fixture();h.open();h.close();assert.equal(h.app.inert,false);assert.equal(h.doc.activeElement,h.trigger);h.dispose();assert.equal(Object.keys(h.handlers).length,0);
});
