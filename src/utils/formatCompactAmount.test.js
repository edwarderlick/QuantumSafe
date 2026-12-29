import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { formatCompactTokenAmount } from './formatCompactAmount.js';

const cases = [
  ['0.0000004', 6, '<0.000001'],
  ['0.0491419', 6, '0.049141'],
  ['0.049141', 6, '0.049141'],
  ['0.049142', 6, '0.049142'],
  ['0.3', 6, '0.3'],
  ['0.2999999300303102156', 6, '0.299999'],
  ['0.1999999300303102156', 18, '0.199999'],
  ['1.9999999', 6, '1.999999'],
  ['0', 6, '0'],
  ['0.0', 6, '0'],
  ['10', 6, '10'],
  ['1.200000', 6, '1.2'],
  ['4e-7', 6, '<0.000001'],
  [4e-7, 6, '<0.000001'],
  ['0.004', 2, '<0.01'],
  ['-0.0491419', 6, '-0.049141'],
];

test('short amount display truncates instead of rounding', () => {
  for (const [value, dec, expected] of cases) {
    assert.equal(formatCompactTokenAmount(value, dec), expected, String(value));
  }
  assert.notEqual(formatCompactTokenAmount('0.0491419', 6), '0.049142');
  assert.notEqual(formatCompactTokenAmount('0.0000004', 6), '0');
  const min = '0.0491419';
  const shown = formatCompactTokenAmount(min, 6);
  assert.ok(Number(shown) <= Number(min), 'minimum received display never rounds up');
});

function evalSlice(source, startNeedle, endNeedle, call) {
  const start = source.indexOf(startNeedle);
  const end = endNeedle ? source.indexOf(endNeedle, start) : source.length;
  assert.ok(start >= 0, startNeedle);
  const slice = source.slice(start, end >= 0 ? end : source.length);
  assert.doesNotMatch(slice, /\.toFixed\s*\(/);
  const context = {};
  vm.createContext(context);
  vm.runInContext(`${slice}\nthis.result=${call};`, context);
  return context.result;
}

test('wallet review and live balance helpers use the same truncate rules', () => {
  const flow = readFileSync(new URL('../wallet-flow-ui.js', import.meta.url), 'utf8');
  const controller = readFileSync(new URL('../wallet-controller.js', import.meta.url), 'utf8');
  const review = (value, dec) => evalSlice(flow, 'function displayReviewAmt(', 'function tokenChipLabel(', `displayReviewAmt(${JSON.stringify(value)},${JSON.stringify(dec)})`);
  const compact = (value, dec) => evalSlice(controller, 'function compactTokAmt(', 'function isLiveEditing(', `compactTokAmt(${JSON.stringify(value)},${JSON.stringify(dec)})`);
  assert.equal(review('0.0000004', 6), '<0.000001');
  assert.equal(review('0.0491419', 6), '0.049141');
  assert.equal(review('0.2999999300303102156', 18), '0.299999');
  assert.equal(compact('0.0000004', 6), '<0.000001');
  assert.equal(compact('0.0491419', 6), '0.049141');
});


test('six-decimal display preserves small QMS and stablecoin balances without rounding up',()=>{
 assert.equal(formatCompactTokenAmount('0.005',6),'0.005');
 assert.equal(formatCompactTokenAmount('0.002489',6),'0.002489');
 assert.equal(formatCompactTokenAmount('0.002489999',6),'0.002489');
 assert.equal(formatCompactTokenAmount('0.000001',6),'0.000001');
});


test('generated Send input handler and Review truncate the same exact QMS balance',()=>{
 const html=readFileSync(new URL('../wallet-runtime.generated.js',import.meta.url),'utf8');
 const updater=html.match(/const upd = \(\) => \{[\s\S]*?\n  \};/);
 assert.ok(updater,'Send updater exists');
 const nodes={sendBal:{textContent:''},sendUsd:{textContent:''},sendLive:{className:'',innerHTML:''}};
 const token={sym:'QMS',bal:0.019498,balanceExact:'0.019497999999999999',balanceWei:19497999999999999n,dec:6,decimals:18,price:0};
 const context={sendState:{sym:'QMS'},to:{value:''},amt:{value:'0.001'},TOKENS:{QMS:token},$:id=>nodes[id.slice(1)],window:{qsDisplayAmount:v=>formatCompactTokenAmount(v,6)},usd:()=>'',fmt:()=>{throw Error('Rounding formatter must not be used');},miniRow:()=>''};
 vm.runInNewContext(updater[0]+';upd();',context);
 assert.equal(nodes.sendBal.textContent,'0.019497');
 assert.equal(nodes.sendBal.textContent,formatCompactTokenAmount(token.balanceExact,6));
});
test('every generated quoteOut copy tolerates missing tokens without price errors',()=>{
 const html=readFileSync(new URL('../wallet-runtime.generated.js',import.meta.url),'utf8');
 const copies=[...html.matchAll(/function quoteOut\(from,to,amt\)\{[^}]*\}/g)];assert.ok(copies.length>=1);
 for(const [source]of copies){
  const context={TOKENS:{QMS:{price:2}}};vm.runInNewContext(source+';this.quote=quoteOut;',context);
  assert.equal(context.quote('QMS','MISSING',1),0);assert.equal(context.quote('MISSING','QMS',1),0);
  context.TOKENS.USDC={price:1};assert.equal(context.quote('QMS','USDC',1),2);
 }
});
