import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
import {readWalletRoute,walletRouteUrl} from './walletRoutes.js';
const root=new URL('../../',import.meta.url),read=path=>fs.readFileSync(new URL(path,root),'utf8');

test('dashboard route buttons navigate directly without generating hash history events',()=>{
 const runtime=read('src/wallet-runtime.generated.js');
 const body=runtime.match(/function bindCommon\(\)\{([\s\S]*?)\n\}/)[1];
 const destinations=['send','swap','bridge','batch','security','activity'];
 const buttons=destinations.map(route=>({dataset:{go:route}})),calls=[];
 const location={set hash(value){assert.fail('Route buttons must not write a hash: '+value);}};
 const bind=vm.runInNewContext('(function(){'+body+'})',{$$:selector=>selector==='[data-go]'?buttons:[],go:route=>calls.push(route),location});
 bind();for(const button of buttons)button.onclick();
 assert.deepEqual(calls,destinations);
});

test('legacy hash and popstate events preserve the destination in either dispatch order',()=>{
 const runtime=read('src/wallet-runtime.generated.js');
 const hashListener=runtime.match(/window.addEventListener\("hashchange", ([^\n]+)\);/)[1];
 for(const order of [['hash','pop'],['pop','hash']])for(const route of ['swap','bridge','batch','security','activity']){
  const location={pathname:'/dashboard',search:'',hash:'#'+route},visits=[];
  const go=target=>{visits.push(target);const next=new URL(walletRouteUrl(target),'https://wallet.local');Object.assign(location,{pathname:next.pathname,search:next.search,hash:''});};
  const hash=vm.runInNewContext(hashListener,{window:{__QS_ROUTES__:{readWalletRoute}},location,go});
  const handlers={hash,pop:()=>go(readWalletRoute(location))};
  order.forEach(event=>handlers[event]());assert.deepEqual(visits,[route,route]);
 }
});
test('every Vite wallet route precedes the Vercel landing catch-all',()=>{
 const config=JSON.parse(read('vercel.json')),routes=[...read('vite.config.js').match(/const WALLET_ROUTES = new Set\(\[([\s\S]*?)\]\)/)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
 const catchAll=config.rewrites.findIndex(row=>row.source==='/(.*)');assert.ok(catchAll>0);
 for(const route of ['/wallet','/wallet/','/wallet.html',...routes]){const index=config.rewrites.findIndex(row=>row.source===route&&row.destination==='/wallet.html');assert.ok(index>=0&&index<catchAll,route);}
 assert.equal(config.rewrites[catchAll].destination,'/index.html');
});
test('wallet production policy keeps scripts self-only with no inline scripts or font data URLs',()=>{
 const config=JSON.parse(read('vercel.json')),policy=config.headers.flatMap(row=>row.headers).find(row=>row.key==='Content-Security-Policy').value;
 assert.match(policy,/(?:^|;)\s*script-src 'self'\s*(?:;|$)/);assert.doesNotMatch(policy,/script-src[^;]*(?:unsafe-inline|unsafe-eval)/);
 const html=read('wallet.html');assert.match(html,/http-equiv="Content-Security-Policy"/);
 const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];assert.ok(scripts.length>0);for(const [,attrs,body]of scripts){assert.match(attrs,/src="\/src\/wallet-bootstrap.generated.js"/);assert.equal(body.trim(),'');}
 assert.doesNotMatch(html,/data:font\/woff2/);assert.match(html,/\/generated\/wallet-font-/);
 const boot=read('src/wallet-bootstrap.generated.js');assert.ok(boot.indexOf('wallet-theme.generated')<boot.indexOf('wallet/startup.js'));
 const startup=read('src/wallet/startup.js');assert.ok(startup.indexOf("import('../wallet-runtime.generated.js')")<startup.indexOf("import('../wallet-entry.jsx')"));
});


test('wallet builder normalizes Windows line endings and embeds the live controller',()=>{
 const builder=read('scripts/build-wallet-html.mjs'),body=builder.match(/function readEmbed\(filePath\) \{([\s\S]*?)\n\}/)[1];
 const content='\uFEFFrenderLeaves();\r\ngo(location.hash.slice(1) || "home");';
 const normalize=vm.runInNewContext('(function(filePath){'+body+'})',{fs:{readFileSync:()=>content}});
 assert.equal(normalize('fixture'),'renderLeaves();\ngo(location.hash.slice(1) || "home");');
 assert.match(builder,/Live wallet controller anchor missing/);
 const runtime=read('src/wallet-runtime.generated.js');assert.match(runtime,/function initLiveWalletBridge/);assert.match(runtime,/qs:start-new-account/);assert.match(runtime,/Your v2 account is ready/);
});
