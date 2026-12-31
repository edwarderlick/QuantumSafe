import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function startup() {
  const source = fs.readFileSync(new URL('../wallet/startup.js', import.meta.url), 'utf8')
    .replace(/^import .*;\n/gm, '')
    .replace('installActionPresentation(document, window);', '')
    .replace(/import\('\.\.\/wallet-runtime.generated.js'\)[\s\S]*$/, '');
  const timers = new Map(), listeners = new Map(), classes = new Set();
  const screen = {hidden:false,classList:{add:value=>classes.add(value)},querySelector:()=>({setAttribute(){}})};
  const status = {textContent:''}, actions={hidden:true}, retry={};
  const elements = {qsStartup:screen,qsStartupStatus:status,qsStartupActions:actions,qsStartupRetry:retry};
  let hidden = true, reloads = 0, id = 0;
  const context = {
    readWalletRoute(){},walletRouteUrl(){},
    document:{getElementById:key=>elements[key],documentElement:{removeAttribute(){hidden=false;}}},
    window:{addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name),location:{reload:()=>reloads++}},
    setTimeout:(fn,delay)=>{timers.set(++id,{fn,delay});return id;},clearTimeout:key=>timers.delete(key),
  };
  vm.runInNewContext(source,context);
  return {screen,status,actions,retry,classes,get hidden(){return hidden;},get reloads(){return reloads;},
    update:state=>listeners.get('qs:bridge-update')?.({detail:state}),
    run(delay){for(const [key,timer] of [...timers])if(timer.delay===delay){timers.delete(key);timer.fn();}}};
}
test('startup waits for account state to settle and only reveals once',()=>{
  const app=startup();
  app.update({ready:true,isAccountStateLoading:true});app.run(300);assert.equal(app.hidden,true);
  app.update({ready:true,isConnected:true});app.run(300);assert.equal(app.hidden,false);
  app.run(200);assert.equal(app.screen.hidden,true);
  app.update({ready:true,isAccountStateLoading:true});assert.equal(app.screen.hidden,true);
  assert.equal(app.reloads,0);
});
test('long account discovery continues in the wallet after the startup budget',()=>{
  const app=startup();app.update({ready:true,isAccountStateLoading:true});app.run(8000);
  assert.equal(app.hidden,false);assert.equal(app.reloads,0);
});
test('a stalled module load offers an explicit retry without automatic reloads',()=>{
  const app=startup();app.run(8000);assert.equal(app.hidden,true);
  app.run(30000);assert.equal(app.actions.hidden,false);assert.equal(app.reloads,0);
  app.retry.onclick();assert.equal(app.reloads,1);
});
