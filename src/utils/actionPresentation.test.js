import test from 'node:test';
import assert from 'node:assert/strict';
import { actionPresentation, installActionPresentation } from './actionPresentation.js';

test('action icons distinguish wallet actions and leave unknown labels alone', () => {
  for (const [label, action] of [['Receive tokens','receive'],['Send','send'],['Swap','swap'],['Restore backup','restore'],['Copy address','copy'],['Copied','confirm'],['Review transfer','review'],['Confirm send','confirm'],['Cancel','cancel'],['Done','confirm'],['Disconnect','disconnect']]) {
    assert.deepEqual(actionPresentation(label), { action, busy:false });
  }
  assert.deepEqual(actionPresentation('0.5%'), { action:'', busy:false });
  assert.deepEqual(actionPresentation('Send', { hasIcon:true }), { action:'', busy:false });
  assert.equal(actionPresentation('Waiting for your wallet…', { disabled:true }).busy,true);
  assert.equal(actionPresentation('Waiting for your wallet…').busy,false);
  assert.equal(actionPresentation('Review send', { disabled:true }).busy,false);
  assert.equal(actionPresentation('Waiting for your wallet', { disabled:true,hasIcon:true }).busy,false);
});

test('dynamic presentation preserves names, child nodes and click behavior across updates', () => {
  const instances=[];
  class Observer {
    constructor(callback){this.callback=callback;this.disconnected=false;instances.push(this);}
    observe(root,options){this.root=root;this.options=options;}
    disconnect(){this.disconnected=true;}
  }
  function button(label, hasIcon=false) {
    const attributes=new Map();let clicks=0;
    return {textContent:label,disabled:false,nodeType:1,children:{stable:true},
      onclick:()=>clicks++,get clicks(){return clicks;},
      matches:()=>true,closest(){return this;},querySelector:()=>hasIcon?{}:null,querySelectorAll:()=>[],
      getAttribute:key=>attributes.get(key)??null,setAttribute:(key,value)=>attributes.set(key,value),removeAttribute:key=>attributes.delete(key)};
  }
  const send=button('Send'),node=send.children,handler=send.onclick;
  const swap=button('Review swap');
  const host={isConnected:true},shadow={host,querySelectorAll:()=>[swap]};host.shadowRoot=shadow;
  const doc={querySelectorAll:selector=>selector==='#exact-trade-root'?[host]:[send]};
  const stop=installActionPresentation(doc,{MutationObserver:Observer});
  assert.equal(send.getAttribute('data-qs-action'),'send');assert.equal(swap.getAttribute('data-qs-action'),'review');
  assert.equal(send.children,node);assert.equal(send.textContent,'Send');assert.equal(send.onclick,handler);
  send.onclick();assert.equal(send.clicks,1);
  send.textContent='Sending…';send.disabled=true;
  instances[0].callback([{type:'childList',target:send,addedNodes:[]}]);
  assert.equal(send.getAttribute('data-qs-action'),null);assert.equal(send.getAttribute('data-qs-busy'),'');
  send.textContent='Send';send.disabled=false;
  instances[0].callback([{type:'attributes',target:send}]);
  assert.equal(send.getAttribute('data-qs-action'),'send');assert.equal(send.getAttribute('data-qs-busy'),null);
  assert.deepEqual(instances[0].options.attributeFilter,['disabled','aria-disabled']);
  host.isConnected=false;instances[0].callback([]);assert.equal(instances[1].disconnected,true);
  stop();assert.equal(instances[0].disconnected,true);
});
