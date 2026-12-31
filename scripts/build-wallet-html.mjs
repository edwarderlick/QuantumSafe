import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const protoPath = path.join(root, 'artifacts', 'QuantumSafe-Premium.html');
const outPath = path.join(root, 'wallet.html');

function readEmbed(filePath) {
  return fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

let html = readEmbed(protoPath);
// Clean routes must not round-trip through hashchange/popstate. A hash click
// dispatches both events; the first handler removes the hash before the second
// can read it, which previously sent dashboard shortcuts back to Home.
const legacyNavigation = '$$("[data-go]").forEach(b=>b.onclick=()=>{ location.hash = b.dataset.go; });';
if (!html.includes(legacyNavigation)) throw new Error('Common navigation anchor missing; wallet build stopped.');
html = html.replace(legacyNavigation, () => '$$("[data-go]").forEach(b=>b.onclick=()=>go(b.dataset.go));');
const legacyHashListener = 'window.addEventListener("hashchange", ()=>go(location.hash.slice(1)));';
if (!html.includes(legacyHashListener)) throw new Error('Legacy route listener missing; wallet build stopped.');
html = html.replace(legacyHashListener, 'window.addEventListener("hashchange", ()=>go(window.__QS_ROUTES__.readWalletRoute(location)));');
// Replace the final isolated trade screen while retaining its runtime contracts.
const swapScreenPattern = /PAGES\.swap = \(\) => \{[\s\S]*?\n\};/;
if (!swapScreenPattern.test(html)) throw new Error('Swap screen anchor missing; wallet build stopped.');
html = html.replace(swapScreenPattern, () => readEmbed(path.join(root, 'src/wallet/swap-screen.js')));
html = html.replace('<div class="portfolio-value"><span class="big" id="totalBig">0.00</span><span class="unit">USD</span></div>', '<div class="portfolio-value"><span class="big" id="totalBig">0.00</span><span class="unit">USD</span><button type="button" class="qs-balance-refresh" id="qsRefreshPortfolio" aria-label="Refresh balances and prices" title="Refresh balances and prices"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M6.1 7a7 7 0 0 1 11.6-1L20 9M4 15l2.3 3A7 7 0 0 0 18 17"/></svg></button></div><p id="qsPortfolioEstimate" class="qs-portfolio-estimate" role="status">Estimated asset value · QMS Testnet</p>');
html = html.replace('<div class="portfolio-value"><span class="big" id="totalBig">', '<div class="portfolio-value"><span class="qs-portfolio-currency" id="qsPortfolioCurrency" aria-hidden="true" hidden>$</span><span class="big" id="totalBig">');
// Wallet metadata CSP needs the destination RPCs used by the verified bridge route.
html=html.replace('<p id="qsPortfolioEstimate"', '<p id="qsPortfolio24h" class="qs-portfolio-24h" role="status" hidden></p><p id="qsPortfolioEstimate"');
html=html.replaceAll("connect-src 'self'", "connect-src 'self' https://ethereum-sepolia-rpc.publicnode.com https://sepolia.drpc.org https://sepolia.gateway.tenderly.co");

html=html.replaceAll('from your set of 16.', 'from your current key batch.').replaceAll('16 keys per set','Keys per batch depend on account version');
html=html.replace('["batch","Batch"]','["batch","Batch"],["security","Security"]');
html=html.replace('a=>actFilter==="all"||a.type===actFilter','a=>(window.__QS_ACTIVITY_MATCH__?.(a,actFilter)??(actFilter==="all"||a.type===actFilter))');
html=html.replaceAll("'+c.name+'","'+htmlEscape(c.name)+'").replaceAll("'+c.name[0]+'","'+htmlEscape(c.name[0])+'");

html=html.replaceAll('class="mono" data-to="','class="mono" list="qsSavedRecipients" data-to="');

// Identify the network with its existing QMS logo in the wallet header.
html = html.replace(
  '<button class="chip"><span class="dot"></span>QMS Testnet</button>',
  '<button type="button" class="chip qs-network-chip"><img class="qs-network-logo" src="/tokens/qms.png" width="20" height="20" alt="">QMS Testnet</button>'
);

html = html.replace('<button type="button" class="chip qs-network-chip">', '<button type="button" class="chip qs-dapp-connect" id="qsConnectDapp">Connect dApp</button><button type="button" class="chip qs-network-chip">');

// Keep the Home deposit target fixed and animate a centered icon instead.
html = html.replace(
  /id="addFundsHome" aria-label="[^"]*">\+<\/button>/,
  'id="addFundsHome" aria-label="Deposit QMS from connected wallet"><svg class="qs-deposit-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>'
);
// Trade content lives in a shadow root, so its motion rules must be embedded there.
html = html.replace(
  "root.innerHTML='<style>'+exactCss+",
  () => "root.innerHTML='<style>'+exactCss+" + JSON.stringify(readEmbed(path.join(root, 'src/wallet-trade-motion.css'))+'\n'+readEmbed(path.join(root, 'src/styles/interactions.css'))+'\n'+readEmbed(path.join(root, 'src/wallet/swap-screen.css'))) + "+"
);

// Decorative status badges only. Navigation, action arrows and token/wallet logos stay intact.
html = html.replaceAll(
  '<span class="keys-icon">\'+ICON.key+\'</span>',
  '<span class="keys-icon"><span class="qs-emoji-badge qs-emoji-ecdsa" aria-hidden="true">\ud83d\udd11</span></span>'
);
html = html.replaceAll(
  '<div class="sign-note">\'+ICON.shield+',
  '<div class="sign-note"><span class="qs-emoji-badge qs-emoji-pq" aria-hidden="true">\ud83d\udee1\ufe0f</span>\'+'
);

// 1. Default theme to dark with a fresh versioned key so any old light setting is overridden once.
html = html.replace(
  /<meta name="theme-color" content="[^"]*">/,
  '<meta name="theme-color" content="#101010">'
);
html = html.replace(
  "<script>try{const saved=localStorage.getItem('quantumsafe.prototype.theme');document.documentElement.dataset.theme=saved==='dark'?'dark':'light';}catch{document.documentElement.dataset.theme='light';}</script>",
  `<script>try{const saved=localStorage.getItem('quantumsafe.wallet.theme.v2');document.documentElement.dataset.theme=saved==='light'?'light':'dark';}catch{document.documentElement.dataset.theme='dark';}</script>`
);
html = html.replaceAll("'quantumsafe.prototype.theme'", "'quantumsafe.wallet.theme.v2'");
html = html.replace(
  "applyTheme(document.documentElement.dataset.theme||'light');",
  "applyTheme(document.documentElement.dataset.theme||'dark');"
);

// Fix Swap NaN rate when live prices are 0, and Bridge -1 of 16 when leavesLeft is 0
html = html.replace(
  'const rate=TOKENS[swapState.from].price/TOKENS[swapState.to].price;',
  'const rate=TOKENS[swapState.to].price>0?(TOKENS[swapState.from].price/TOKENS[swapState.to].price):0;'
);
html = html.replaceAll(
  '"1 "+swapState.from+" = "+fmt(rate,rate<1?4:2)+" "+swapState.to',
  '(rate>0?("1 "+swapState.from+" = "+fmt(rate,rate<1?4:2)+" "+swapState.to):"Live rate on quote")'
);
html = html.replaceAll(
  '(leavesLeft-1)+" of 16"',
  '(leavesLeft>0?(leavesLeft-1)+" of 16":"—")'
);


html = html.replace(
  "<b>'+(leavesLeft-1)+' of 16</b>",
  "<b>'+(leavesLeft>0?(leavesLeft-1)+' of 16':'—')+'</b>"
);
html = html.replace(
  'const out=quoteOut(swapState.from,swapState.to,1);',
  'const out=quoteOut(swapState.from,swapState.to,1);'
);
html = html.replace(
  'function quoteOut(from,to,amt){ return amt * TOKENS[from].price / TOKENS[to].price; }',
  'function quoteOut(from,to,amt){ return TOKENS[to].price>0 ? (amt * TOKENS[from].price / TOKENS[to].price) : 0; }'
);
html = html.replace(
  '$("#rateTxt").textContent="1 "+f.sym+" = "+fmt(quoteOut(swapState.from,swapState.to,1), t.dec)+" "+t.sym;',
  'const _rq=quoteOut(swapState.from,swapState.to,1); $("#rateTxt").textContent=_rq>0?("1 "+f.sym+" = "+fmt(_rq, t.dec)+" "+t.sym):"Live rate on quote";'
);
html = html.replace(
  'function quote(from, to, amt){',
  'function quote(from, to, amt){ if(!(TOKENS[to]?.price>0)) return 0;'
);

html = html.replace(
  "<title>QuantumSafe — A little more peace of mind</title>",
  "<title>QuantumSafe Wallet · QMS Testnet</title>"
);
html = html.replaceAll('Interactive demo', 'Live');
html = html.replaceAll('Good to see you, Samir.', 'Good to see you.');
html = html.replaceAll('this week · demo', 'this week');

// 2. Add minimal strictly-scoped styles ONLY for the sidebar mode switch, live empty state,
//    onboarding cards, and WalletProvider's built-in dialogs (.modal-backdrop).
//    Zero overrides of any prototype layout/card/typography rules!
const extraCss = `
<style id="qs-bridge-styles">
.qs-foot-bar{display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;font-size:11px;color:var(--muted);margin-top:8px}
.qs-foot-btn{font:500 11px var(--body);color:var(--pink-2);padding:2px 7px;border-radius:999px;background:color-mix(in srgb,var(--pink) 12%,transparent);transition:background .15s}
.qs-foot-btn:hover{background:color-mix(in srgb,var(--pink) 20%,transparent)}
.qs-foot-link{color:var(--muted);font-size:11px;text-decoration:none}
.qs-foot-link:hover{color:var(--ink)}
.qs-act-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;min-height:310px;padding:28px 20px;gap:10px;color:var(--muted)}
.qs-act-empty h4{margin:4px 0 0;font:550 15px var(--display);color:var(--ink)}
.qs-act-empty p{margin:0;font-size:12.5px;max-width:26ch;line-height:1.5}
.qs-onb-opts{display:grid;gap:10px;margin:14px 0}
.qs-onb-opt{display:flex;align-items:center;gap:13px;width:100%;padding:14px 16px;border-radius:16px;border:1px solid var(--line,rgba(255,255,255,.1));background:rgba(127,127,127,.08);text-align:left;transition:transform .15s,border-color .15s,background .15s}
.qs-onb-opt:hover{transform:translateY(-1px);border-color:var(--pink);background:color-mix(in srgb,var(--pink) 10%,transparent)}
.qs-onb-opt .oi{width:38px;height:38px;border-radius:12px;display:grid;place-items:center;background:color-mix(in srgb,var(--pink) 16%,transparent);color:var(--pink-2);flex:none}.qs-onb-opt .oi svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.qs-onb-opt b{display:block;font-size:14px;color:var(--ink);font-weight:560}
.qs-onb-opt small{display:block;font-size:12px;color:var(--muted);margin-top:2px}
.qs-onb-opt .oa{margin-left:auto;color:var(--muted);font-size:15px}
.qs-onb-card{position:relative;overflow:hidden;border-radius:20px;padding:18px 20px;background:linear-gradient(135deg,#e342ca,#b3128e);color:#fff;margin:8px 0 14px}
.qs-onb-card small{display:block;opacity:.82;font-size:11.5px;margin-bottom:4px}
.qs-onb-card b{display:block;font:500 13.5px var(--mono);word-break:break-all}
.qs-err-box{padding:11px 13px;border-radius:12px;background:rgba(210,55,75,.14);border:1px solid rgba(210,55,75,.32);color:#ff9aa6;font-size:12.5px;margin:10px 0}
[data-theme="light"] .qs-err-box{color:#a82032}
/* Strictly scoped styling for WalletProvider's built-in security dialogs (SeedVaultDialog, BackupFilenameDialog, EcdsaSignExplainDialog) */
.modal-backdrop{position:fixed;inset:0;z-index:120;background:rgba(10,12,10,.72);backdrop-filter:blur(10px);display:grid;place-items:center;padding:16px}
.modal-backdrop .modal{position:relative;width:min(460px,100%);max-height:90dvh;overflow:auto;padding:24px;border-radius:24px;background:#1a1b1a;color:#f2f2ef;border:1px solid rgba(255,255,255,.12);box-shadow:0 28px 70px rgba(0,0,0,.55);opacity:1;transform:none}
[data-theme="light"] .modal-backdrop .modal{background:#fcfdf9;color:#171717;border-color:rgba(23,23,23,.1)}
.modal-backdrop h2,.modal-backdrop h3{font-family:var(--display);margin:0 0 8px;letter-spacing:-.03em}
.modal-backdrop p,.modal-backdrop .text-muted{font-size:13px;color:var(--muted);line-height:1.5;margin:0 0 12px}
.modal-backdrop .input,.modal-backdrop input[type="password"],.modal-backdrop input[type="text"]{width:100%;height:42px;padding:0 13px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:inherit;font:14px var(--body);margin:6px 0 12px}
[data-theme="light"] .modal-backdrop .input,[data-theme="light"] .modal-backdrop input{border-color:rgba(23,23,23,.16);background:#fff}
.modal-backdrop .btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:40px;padding:0 16px;border-radius:12px;font:550 13px var(--body);cursor:pointer;border:1px solid transparent}
.modal-backdrop .btn-primary{background:#e342ca;color:#fff}
.modal-backdrop .btn-secondary,.modal-backdrop .btn-outline{background:rgba(255,255,255,.08);color:inherit;border-color:rgba(255,255,255,.14)}
[data-theme="light"] .modal-backdrop .btn-secondary,[data-theme="light"] .modal-backdrop .btn-outline{background:#f2f3ee;border-color:rgba(23,23,23,.12)}
.modal-backdrop .row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.modal-backdrop .between{justify-content:space-between}
.modal-backdrop .stack{display:flex;flex-direction:column;gap:10px}
.modal-backdrop .alert{padding:11px 13px;border-radius:12px;background:rgba(227,66,202,.12);border:1px solid rgba(227,66,202,.28);font-size:12.5px}
.modal-backdrop .alert-error{background:rgba(210,55,75,.14);border-color:rgba(210,55,75,.32)}
</style>
`;

html = html.replace('</head>', extraCss + '\n</head>');

// Contact names are user input, including names loaded from browser storage.
html = html.replaceAll("'+c.name+'", "'+htmlEscape(c.name)+'").replaceAll("'+c.name[0]+'", "'+htmlEscape(c.name[0])+'");

// 3. Inject the hidden React/Wagmi bridge mount right after <div class="toast" id="toast"></div>
html = html.replace(
  '<div class="toast" id="toast"></div>',
  '<div class="toast" id="toast"></div>\n<div id="qs-wallet-bridge" style="display:contents"></div>'
);

// Old prototype handlers can run before the bridge has resolved a saved token.
html = html.replaceAll('TOKENS[sendState.sym]', "(TOKENS[sendState.sym]||TOKENS.QMS||{sym:'QMS',bal:0,price:0,dec:6})");
for (const expr of ['fmt(p.amtIn,f.dec)','fmt(p.amtOut,t.dec)','fmt(p.amtIn,TOKENS[p.from].dec)','fmt(p.amtOut,TOKENS[p.to].dec)']) {
  const amount = expr.includes('amtIn') ? 'p.amtIn' : 'p.amtOut';
  html = html.replaceAll(expr, '(window.qsDisplayAmount||compactAmt)('+amount+',6)');
}

// Guard the retained trade-panel quote helper before live tokens are available.
html = html.replace(/function quoteOut\(from,to,amt\)\{[^}]*\}/g,
  'function quoteOut(from,to,amt){ const a=Number(TOKENS[from]?.price)||0,b=Number(TOKENS[to]?.price)||0; return a>0&&b>0?amt*a/b:0; }');
for (const selector of ['swapState.from','swapState.to','bridgeState.sym']) {
  html = html.replaceAll('TOKENS['+selector+']', '(TOKENS['+selector+']||{sym:'+selector+',bal:0,price:0,dec:6})');
}
// Retained prototype USD handlers also run during live token-table updates.
html = html.replace(/\b(f|t|token)\.price\b/g, '($1?.price ?? 0)');
html = html.replaceAll('t().price', '(t()?.price ?? 0)');
html = html.replaceAll('TOKENS[from].price', '(TOKENS[from]?.price ?? 0)').replaceAll('TOKENS[to].price', '(TOKENS[to]?.price ?? 0)');
html = html.replace(/(\$\("#sendBal"\)\.textContent\s*=\s*)fmt\(t\.bal,\s*t\.dec\)/g,
  '$1window.qsDisplayAmount(t.balanceExact ?? t.bal)');

// Home funding belongs to the connected owner; Receive remains a separate action.
html = html.replaceAll('Add funds ? view demo receive address', 'Deposit QMS from connected wallet');

// Embed responsive trade styles inside the isolated swap/bridge shadow root.
let responsiveTradeEmbedded = false;
html = html.replace(/const exactCss=("[^\n]+");/, (_match, literal) => {
  responsiveTradeEmbedded = true;
  return 'const exactCss=' + JSON.stringify(JSON.parse(literal) + '\n' + readEmbed(path.join(root, 'src/wallet-responsive-trade.css'))) + ';';
});
if (!responsiveTradeEmbedded) throw new Error('Trade stylesheet not found; responsive wallet build stopped.');

// 4. Inject the Live Wallet Bridge controller right before the final renderLeaves(); go(...);
const bridgeController = readEmbed(path.join(root, 'src/wallet-controller.js')).replace('// LIVE_FLOW_ENHANCEMENTS', () => readEmbed(path.join(root, 'src/wallet-flow-ui.js')));

const controllerAnchor='renderLeaves();\ngo(location.hash.slice(1) || "home");';
if(!html.includes(controllerAnchor))throw new Error('Live wallet controller anchor missing; wallet build stopped.');
html = html.replace(controllerAnchor, () => bridgeController);

html = html.replace('</head>', () => '<style>' + readEmbed(path.join(root, 'src/wallet-flow.css')) + '\n' + readEmbed(path.join(root, 'src/wallet/startup.css')) + '\n' + readEmbed(path.join(root, 'src/styles/interactions.css')) + '\n' + readEmbed(path.join(root, 'src/styles/wallet-details.css')) + '</style></head>');
html = html.replace('<body>', () => '<body>' + readEmbed(path.join(root, 'src/wallet/startup.html')));

html=html.replace('</body>','<aside id="qsOperationDock" class="qs-operation-dock" role="status" aria-live="polite" aria-label="Transaction status" hidden></aside></body>');

// 5. Load the Vite module bridge right before </body>
html = html.replace(
  '</body>',
  '<script type="module" src="/src/wallet-entry.jsx"></script>\n</body>'
);

// Serve embedded fonts from self so the strict font-src policy also works.
const fontDir=path.join(root,'public/generated');fs.mkdirSync(fontDir,{recursive:true});
const fonts=new Map();
html=html.replace(/data:font\/woff2;base64,([A-Za-z0-9+/=]+)/g,(_match,data)=>{
  if(!fonts.has(data)){const name='wallet-font-'+(fonts.size+1)+'.woff2';fs.writeFileSync(path.join(fontDir,name),Buffer.from(data,'base64'));fonts.set(data,name);}
  return '/generated/'+fonts.get(data);
});
const policies=JSON.parse(fs.readFileSync(path.join(root,'vercel.json'),'utf8')).headers.flatMap(entry=>entry.headers).find(header=>header.key==='Content-Security-Policy').value;
const metaPolicy=policies.replace(/;?\s*frame-ancestors[^;]*/g,'');
html=html.replace('<head>','<head><meta http-equiv="Content-Security-Policy" content="'+metaPolicy+'">');
// Strict script-src self: bundle all retained prototype code as modules.
const inlineScripts=[];
html=html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi,(tag,attrs,code)=>{
  if(/\bsrc\s*=/i.test(attrs))return tag;
  if(code.trim())inlineScripts.push(code);
  return '';
});
if(inlineScripts.length!==2)throw new Error('Expected theme and wallet runtime scripts');
const generatedHeader='// Generated by scripts/build-wallet-html.mjs. Edit the builder/prototype sources.\n';
fs.writeFileSync(path.join(root,'src/wallet-theme.generated.js'),generatedHeader+inlineScripts[0],'utf8');
fs.writeFileSync(path.join(root,'src/wallet-runtime.generated.js'),generatedHeader+inlineScripts[1],'utf8');
fs.writeFileSync(path.join(root,'src/wallet-bootstrap.generated.js'),generatedHeader+"import './wallet-theme.generated.js';\nimport './wallet/startup.js';\n",'utf8');
html=html.replace('src="/src/wallet-entry.jsx"','src="/src/wallet-bootstrap.generated.js"');
html=html.replace('<html lang="en">','<html lang="en" data-theme="dark" data-wallet-starting>');
fs.writeFileSync(outPath, html, 'utf8');
console.log('Generated wallet.html:', html.length, 'bytes');
