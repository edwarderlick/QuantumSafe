import { vaultValidation } from './vaultValidation.js';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { build, buildSync } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { encodeFunctionData, parseEther } from 'viem';
import { EntryPointABI, QuantumSafeAccountABI } from '../contracts/abis.js';
import { getContractAddresses } from '../contracts/addresses.js';
import { decodeNativeActivity, decodeUserOpActivity, enrichChainUserOps } from './chainActivity.js';
import { activeSpendingKeys, sessionEligibility, ZERO_ADDRESS } from './sessionKeys.js';
import { activityStats, mergeActivity, normalizeActivity, ACTIVITY_TYPES } from './activityLog.js';
import { createReadCache } from './readCache.js';
import { rememberSigningExplanation, skipSigningExplanation } from './signingPreferences.js';

const { outputFiles } = buildSync({ entryPoints: ['src/components/SpendingKeySelector.jsx'], bundle: true, platform: 'node', format: 'cjs', packages: 'external', write: false, logLevel: 'silent' });
const module = { exports: {} };
runInNewContext(outputFiles[0].text, { module, exports: module.exports, require: createRequire(import.meta.url) });
const SpendingKeySelector = module.exports.default;
const sessionBundle = await build({ entryPoints: ['src/components/SessionKeysCard.jsx'], bundle: true, platform: 'node', format: 'cjs', packages: 'external', write: false, logLevel: 'silent', plugins: [{ name: 'presentation-fixtures', setup(builder) {
  builder.onResolve({ filter: /^react$/ }, () => ({ path: 'react', external: true }));
  builder.onResolve({ filter: /context\/WalletContext$|^\.\/ui$|^\.\/(ConfirmDialog|ActionTxModal)$|\/motion$/ }, (args) => ({ path: args.path, namespace: 'qa' }));
  builder.onLoad({ filter: /.*/, namespace: 'qa' }, (args) => ({ contents: args.path.endsWith('WalletContext') ? 'export function useWallet(){return __qaWallet;}' : args.path.endsWith('/motion') ? 'export function useTxStages(){return 0;}' : args.path === './ui' ? "import React from 'react'; export const AddressCopy=({value})=>React.createElement('span',null,value); export const Alert=({children})=>React.createElement('div',null,children); export const Badge=Alert; export const Button=({children,disabled})=>React.createElement('button',{disabled},children);" : 'export default function Dialog(){return null;}' }));
} }] });
const sessionModule = { exports: {} };
const sessionContext = { module: sessionModule, exports: sessionModule.exports, require: createRequire(import.meta.url), __qaWallet: {} };
runInNewContext(sessionBundle.outputFiles[0].text, sessionContext);
const SessionKeysCard = sessionModule.exports.default;
const key = { keyAddress: '0x1111111111111111111111111111111111111111', active: true, hasPrivateKey: true, validAfter: 100, validUntil: 200, maxPerTx: parseEther('0.01'), maxTotal: parseEther('0.05'), spent: parseEther('0.01'), gasReserved: parseEther('0.005'), allowedTarget: ZERO_ADDRESS };
const render = (props = {}) => renderToStaticMarkup(React.createElement(SpendingKeySelector, { keys: [key], value: '', symbol: 'QMS', onChange() {}, ...props }));

describe('live QA spending-key selector', () => {
  it('includes the upcoming gas fee in the remaining spending budget', () => {
    const session = { ...key, maxTotal: parseEther('0.03') };
    const transfer = { session, account: '0x2222222222222222222222222222222222222222', recipient: '0x3333333333333333333333333333333333333333', value: parseEther('0.01'), now: 150 };
    assert.equal(sessionEligibility(transfer).eligible, true);
    assert.equal(sessionEligibility({ ...transfer, gasCost: parseEther('0.005') }).eligible, true);
    const check = sessionEligibility({ ...transfer, gasCost: parseEther('0.005') + 1n });
    assert.equal(check.eligible, false);
    assert.match(check.reason, /fees.*remaining total limit/);
  });
  it('shows active keys before an amount or recipient exists', () => {
    assert.equal(activeSpendingKeys([key], 150).length, 1);
    assert.match(render(), /Primary key/);
    assert.match(render(), /Spending key/);
    assert.match(render(), /aria-label="Transfer signer"/);
  });
  it('excludes revoked, unavailable, scheduled, expired and missing-secret keys', () => {
    for (const patch of [{ active: false }, { readError: true }, { hasPrivateKey: false }, { validAfter: 151 }, { validUntil: 149 }]) {
      assert.equal(activeSpendingKeys([{ ...key, ...patch }], 150).length, 0);
    }
    assert.equal(activeSpendingKeys([key], 100).length, 1);
    assert.equal(activeSpendingKeys([key], 200).length, 1);
    assert.equal(render({ keys: [] }), '');
  });
  it('shows the selected limits, reserved-gas-adjusted budget and recipient lock', () => {
    const html = render({ keys: [{ ...key, allowedTarget: '0x000000000000000000000000000000000000dEaD' }], value: key.keyAddress });
    assert.match(html, /0.01 QMS/);
    assert.match(html, /0.035 QMS/);
    assert.match(html, /Only 0x0000…dEaD/);
  });
  it('disables selection and explains batch/token restrictions', () => {
    assert.match(render({ disabled: true }), /disabled=""/);
    assert.match(render({ disabled: true, primaryOnly: true }), /single native QMS transfers only/);
  });
  it('does not show batch/token restriction copy merely while busy', () => {
    const html = render({ disabled: true, value: key.keyAddress });
    assert.ok(!html.includes('Batch and token sends use your primary key'));
    assert.match(html, /Remaining: 0.035 QMS/);
  });
});

describe('live QA activity summaries', () => {
  it('counts confirmed mixed batches once and sums only native legs', () => {
    const stats = activityStats([
      { type: 'send', amount: '0.1' },
      { type: 'batch', batch: { rows: [{ amount: '0.2' }, { amount: '0.05', tokenAddress: null }, { amount: '500', tokenAddress: key.keyAddress }] } },
      { type: 'batch', success: false, batch: { rows: [{ amount: '10' }] } },
      { type: 'send', amount: '20', unconfirmed: true },
      { type: 'send', amount: '30', tokenAddress: key.keyAddress },
    ]);
    assert.equal(stats.sends, 3);
    assert.ok(Math.abs(stats.volume - 0.35) < 1e-12);
  });
  it('labels historical recovery-root updates as Recovery', () => {
    const row = normalizeActivity({ type: 'switch', title: 'Updated PQ recovery root' });
    assert.equal(row.type, 'recovery');
    assert.equal(ACTIVITY_TYPES[row.type].label, 'Recovery');
    assert.equal(ACTIVITY_TYPES[row.type].group, 'security');
  });
});

describe('chain-synced native transfer activity', () => {
  const account = '0x1111111111111111111111111111111111111111';
  const recipient = '0x2222222222222222222222222222222222222222';
  const otherRecipient = '0x3333333333333333333333333333333333333333';
  const entryPoint = '0x4444444444444444444444444444444444444444';
  const txHash = `0x${'ab'.repeat(32)}`;
  const opHash = `0x${'cd'.repeat(32)}`;
  const call = (to, amount, data = '0x') => encodeFunctionData({ abi: QuantumSafeAccountABI, functionName: 'execute', args: [to, parseEther(amount), data] });
  const batch = (targets, amounts, datas = targets.map(() => '0x')) => encodeFunctionData({ abi: QuantumSafeAccountABI, functionName: 'executeBatch', args: [targets, amounts.map((amount) => parseEther(amount)), datas] });
  const operation = (callData, nonce = 0n, sender = account) => ({ sender, nonce, initCode: '0x', callData, callGasLimit: 100000n, verificationGasLimit: 100000n, preVerificationGas: 21000n, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n, paymasterAndData: '0x', signature: '0x' });
  const transaction = (ops) => ({ to: entryPoint, input: encodeFunctionData({ abi: EntryPointABI, functionName: 'handleOps', args: [ops, recipient] }) });
  const event = (patch = {}) => ({ id: txHash, txHash, userOpHash: opHash, account, nonce: '0', success: true, source: 'chain', type: 'userop', ...patch });
  const sync = (items, tx) => enrichChainUserOps({ items, client: { getTransaction: async () => tx }, entryPoint, symbol: 'QMS' });

  it('labels validator proposals as protection activity without counting transfers', () => {
    const addresses = getContractAddresses(19480);
    for(const [validator,label] of [[addresses.hybridValidator,'Hybrid'],[addresses.hashBasedValidator,'W-OTS+']]) {
      const callData=encodeFunctionData({abi:QuantumSafeAccountABI,functionName:'proposeValidatorSwitch',args:[validator,'0x']});
      const item=decodeUserOpActivity(event(),transaction([operation(callData)]),entryPoint,'QMS');
      assert.equal(item.title,'Proposed '+label+' protection');assert.equal(item.type,'switch');
      assert.equal(activityStats([item]).sends,0);assert.equal(activityStats([item]).volume,0);
    }
  });
  it('decodes spending-key authorization as Security activity without transfer volume', () => {
    const callData = encodeFunctionData({ abi: QuantumSafeAccountABI, functionName: 'addSessionKey', args: [recipient, 100, 200, parseEther('0.01'), parseEther('0.05'), ZERO_ADDRESS] });
    const item = decodeUserOpActivity(event(), transaction([operation(callData)]), entryPoint, 'QMS');
    assert.equal(item.type, 'session');
    assert.equal(item.title, 'Authorized spending key');
    assert.ok(item.note.includes(recipient));
    assert.equal(ACTIVITY_TYPES[item.type].group, 'security');
    assert.equal(activityStats([item]).sends, 0);
    assert.equal(activityStats([item]).volume, 0);
  });

  it('decodes spending-key revocation without changing send or batch counters', () => {
    const callData = encodeFunctionData({ abi: QuantumSafeAccountABI, functionName: 'revokeSessionKey', args: [recipient] });
    const item = decodeUserOpActivity(event(), transaction([operation(callData)]), entryPoint, 'QMS');
    assert.equal(item.type, 'session');
    assert.equal(item.title, 'Revoked spending key');
    assert.ok(item.note.includes(recipient));
    const sent = { type: 'send', amount: '0.1', success: true };
    assert.equal(activityStats([sent, item]).sends, 1);
    assert.equal(activityStats([sent, item]).volume, 0.1);
  });

  it('counts a native execute synced without local storage and preserves exact wei precision', async () => {
    const items = mergeActivity([], await sync([event()], transaction([operation(call(recipient, '1.000000000000000001'))])));
    assert.equal(items.length, 1);
    assert.equal(items[0].type, 'send');
    assert.equal(items[0].amount, '1.000000000000000001');
    assert.equal(items[0].to, recipient);
    assert.equal(items[0].symbol, 'QMS');
    assert.equal(activityStats(items).sends, 1);
    assert.equal(activityStats(items).volume, 1);
  });

  it('counts a three-recipient executeBatch once with all recipients and native totals', async () => {
    const targets = [recipient, otherRecipient, entryPoint];
    const items = mergeActivity([], await sync([event()], transaction([operation(batch(targets, ['0.1', '0.2', '0.05']))])));
    assert.equal(items[0].type, 'batch');
    assert.deepEqual(items[0].batch.rows.map((row) => row.recipient), targets);
    assert.deepEqual(items[0].batch.rows.map((row) => row.amount), ['0.1', '0.2', '0.05']);
    assert.equal(items[0].batch.totals[0].amount, '0.35');
    assert.equal(activityStats(items).sends, 1);
    assert.ok(Math.abs(activityStats(items).volume - 0.35) < 1e-12);
  });

  it('matches by sender and exact nonce, retaining multiple UserOps in one transaction', async () => {
    const nonce = 9007199254740993n;
    const events = [event({ nonce: String(nonce) }), event({ nonce: String(nonce + 1n), userOpHash: `0x${'ef'.repeat(32)}` })];
    const tx = transaction([operation(call(entryPoint, '50'), nonce, otherRecipient), operation(call(recipient, '0.1'), nonce), operation(call(otherRecipient, '0.2'), nonce + 1n)]);
    let reads = 0;
    const incoming = await enrichChainUserOps({ items: events, client: { getTransaction: async () => { reads++; return tx; } }, entryPoint, symbol: 'QMS' });
    assert.equal(reads, 1);
    const firstSync = mergeActivity([], incoming);
    const repeatedSync = mergeActivity(firstSync, incoming);
    assert.equal(repeatedSync.length, 2);
    assert.equal(activityStats(repeatedSync).sends, 2);
    assert.ok(Math.abs(activityStats(repeatedSync).volume - 0.3) < 1e-12);
    assert.equal(decodeUserOpActivity(event({ nonce: Number(nonce) }), tx, entryPoint, 'QMS').type, 'userop');
  });

  it('upgrades existing generic event rows and merges local metadata without duplicates', async () => {
    const generic = event();
    const incoming = await sync([generic], transaction([operation(call(recipient, '0.4'))]));
    const merged = mergeActivity([{ ...generic, source: 'local', note: 'My transfer' }], incoming);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].type, 'send');
    assert.equal(merged[0].note, 'My transfer');
    assert.equal(activityStats(merged).volume, 0.4);
  });

  it('does not double-count explorer internal transfer traces for decoded batches', async () => {
    const items = await sync([event(), { id: txHash, txHash, type: 'send', source: 'chain', amount: '0.1', to: recipient }], transaction([operation(batch([recipient, otherRecipient], ['0.1', '0.2']))]));
    const merged = mergeActivity([], items);
    assert.equal(merged.length, 1);
    assert.equal(activityStats(merged).sends, 1);
    assert.ok(Math.abs(activityStats(merged).volume - 0.3) < 1e-12);
  });

  it('counts only plain native legs in a mixed batch and identifies partial metadata', () => {
    const metadata = decodeNativeActivity(batch([recipient, otherRecipient], ['0.2', '5'], ['0x', '0x1234']), 'QMS');
    assert.equal(metadata.batch.rows.length, 1);
    assert.equal(metadata.batch.totals[0].amount, '0.2');
    assert.match(metadata.note, /other batch calls/);
    assert.equal(activityStats([{ ...metadata, success: true }]).volume, 0.2);
  });

  it('leaves reverted, unconfirmed, malformed and non-transfer operations out of send counters', () => {
    const tx = transaction([operation(call(recipient, '5'))]);
    for (const item of [event({ success: false }), event({ unconfirmed: true }), event({ nonce: '1' }), event({ account: otherRecipient })]) {
      assert.equal(decodeUserOpActivity(item, tx, entryPoint, 'QMS').type, 'userop');
    }
    assert.equal(decodeUserOpActivity(event(), { ...tx, to: otherRecipient }, entryPoint, 'QMS').type, 'userop');
    assert.equal(decodeNativeActivity('0x1234', 'QMS'), null);
    assert.equal(decodeNativeActivity(call(recipient, '0'), 'QMS'), null);
    assert.equal(decodeNativeActivity(call(recipient, '1', '0x1234'), 'QMS'), null);
    assert.equal(decodeNativeActivity(batch([recipient], ['1', '2']), 'QMS'), null);
  });

  it('preserves generic event rows when the transaction RPC is unavailable', async () => {
    const items = await enrichChainUserOps({ items: [event()], client: { getTransaction: async () => { throw new Error('RPC unavailable'); } }, entryPoint, symbol: 'QMS' });
    assert.equal(items[0].type, 'userop');
    assert.equal(activityStats(items).sends, 0);
  });
});

describe('live QA spending-key card copy', () => {
  it('explains the account-creation prerequisite in plain English', () => {
    sessionContext.__qaWallet = { sessionKeysSupported: false, activeChainId: 19480 };
    const html = renderToStaticMarkup(React.createElement(SessionKeysCard));
    assert.match(html, /Create your smart account first to set up temporary spending keys\./);
  });
  it('hides revoked-key revoke actions and shortens recipient locks', () => {
    sessionContext.__qaWallet = { sessionKeysSupported: true, activeChainId: 19480, nativeSymbol: 'QMS', sessionKeys: [{ ...key, active: false, allowedTarget: '0x000000000000000000000000000000000000dEaD' }] };
    const html = renderToStaticMarkup(React.createElement(SessionKeysCard));
    assert.match(html, /Revoked/);
    assert.ok(!html.includes('Revoke on-chain'));
    assert.match(html, /Only 0x0000…dEaD/);
  });
});

describe('live QA cached discovery and signing preference', () => {
  it('coalesces reads, isolates account/chain scopes and refreshes expired results', async () => {
    let time = 0, reads = 0;
    const cache = createReadCache(60, () => time);
    const read = () => ++reads;
    assert.deepEqual(await Promise.all([cache('19480:alice', read), cache('19480:alice', read)]), [1, 1]);
    assert.equal(await cache('19480:bob', read), 2);
    assert.equal(await cache('84532:alice', read), 3);
    time = 61;
    assert.equal(await cache('19480:alice', read), 4);
  });
  it('retries a rejected cached read', async () => {
    const cache = createReadCache();
    await assert.rejects(cache('account', () => Promise.reject(new Error('RPC'))), /RPC/);
    assert.equal(await cache('account', () => 'fresh'), 'fresh');
  });
  it('remembers opt-out, supports reset, and tolerates blocked storage', () => {
    const previous = globalThis.localStorage;
    const map = new Map();
    try {
      globalThis.localStorage = { getItem: (k) => map.get(k), setItem: (k, v) => map.set(k, v) };
      assert.equal(skipSigningExplanation(), false);
      rememberSigningExplanation(true);
      assert.equal(skipSigningExplanation(), true);
      rememberSigningExplanation(false);
      assert.equal(skipSigningExplanation(), false);
      globalThis.localStorage = { getItem() { throw Error(); }, setItem() { throw Error(); } };
      assert.equal(skipSigningExplanation(), false);
      assert.doesNotThrow(() => rememberSigningExplanation(true));
    } finally { globalThis.localStorage = previous; }
  });
});

describe('production HTTP security policy', () => {
  it('sets security headers while allowing fonts, QR exports, QMS and WalletConnect', () => {
    const config = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url)));
    const headers = Object.fromEntries(config.headers.find((rule) => rule.source === '/(.*)').headers.map(({ key, value }) => [key, value]));
    assert.equal(headers['X-Frame-Options'], 'DENY');
    assert.equal(headers['X-Content-Type-Options'], 'nosniff');
    assert.equal(headers['Referrer-Policy'], 'strict-origin-when-cross-origin');
    assert.equal(headers['Permissions-Policy'], 'camera=(), microphone=(), geolocation=()');
    const csp = headers['Content-Security-Policy'];
    const directives = Object.fromEntries(csp.split(';').map((part) => part.trim().split(/\s+/)).map(([key, ...sources]) => [key, sources]));
    assert.ok(directives['connect-src'].includes('https://api.web3modal.org'));
    assert.ok(directives['img-src'].includes('https://api.web3modal.org'));
    assert.ok(directives['font-src'].includes('https://fonts.reown.com'));
    for (const required of ["script-src 'self'", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", 'fonts.googleapis.com', 'fonts.gstatic.com', 'data:', 'blob:', 'https://rpc.testnet.qms.finance', 'wss://*.walletconnect.com', 'wss://*.walletconnect.org', 'wss://*.reown.com']) assert.ok(csp.includes(required));
    assert.ok(!csp.includes('unsafe-eval'));
  });
});


describe('deployment activity reconciliation',()=>{
 it('merges local and chain creation records with the same transaction and type',async()=>{
  const {mergeActivity,activityStats}=await import('./activityLog.js');
  const rows=mergeActivity([{id:'local',type:'deploy',source:'local',txHash:'0xABC',title:'Created smart account',ts:1}],
    [{id:'chain',type:'deploy',source:'chain',txHash:'0xabc',blockNumber:12,ts:2}]);
  assert.equal(rows.length,1);assert.equal(rows[0].title,'Created smart account');assert.equal(rows[0].blockNumber,12);
  assert.equal(activityStats(rows).total,1);assert.equal(activityStats(rows).sends,0);
  assert.equal(mergeActivity([], [...rows,{...rows[0],id:'old-duplicate'}]).length,1);
 });
 it('keeps different operation types and user operations in one transaction distinct',async()=>{
  const {mergeActivity}=await import('./activityLog.js');
  const rows=mergeActivity([],[{type:'deploy',txHash:'0x1'},{type:'send',txHash:'0x1',userOpHash:'0x2'},{type:'send',txHash:'0x1',userOpHash:'0x3'}]);
  assert.equal(rows.length,3);
 });
});


const navBundle = await build({entryPoints:['src/components/Layout.jsx'],bundle:true,platform:'node',format:'cjs',packages:'external',write:false,logLevel:'silent',plugins:[{name:'navbar-fixtures',setup(builder){
 builder.onResolve({filter:/^react$/},()=>({path:'react',external:true}));
 builder.onResolve({filter:/context\/WalletContext$|^\.\/ui$|^\.\.\/motion$/},args=>({path:args.path,namespace:'nav-qa'}));
 builder.onLoad({filter:/.*/,namespace:'nav-qa'},args=>({contents:args.path.endsWith('WalletContext')?'export const useWallet=()=>__qaNavbarWallet;':args.path.endsWith('/motion')?'export const SPRING={};export const EASE={};':
  "import React from 'react';export const Icon=()=>null;export const LogoMark=()=>React.createElement('span',null,'Q');export const BrandLockup=LogoMark;export const WalletLogo=LogoMark;export const WalletLogoRow=LogoMark;export const ChainLogo=LogoMark;export const detectInjectedWallet=()=>null;export const BRAND_NAME='QuantumSafe';"}));
}}]});
const navModule={exports:{}};const navContext={module:navModule,exports:navModule.exports,require:createRequire(import.meta.url),__qaNavbarWallet:{}};
runInNewContext(navBundle.outputFiles[0].text,navContext);
describe('standalone-wallet landing navigation',()=>{
 it('shows QMS Testnet LIVE and a single Open wallet link for connected and disconnected visitors',()=>{
  const {StaticRouter}=createRequire(import.meta.url)('react-router-dom/server');
  for(const isConnected of [false,true]){
   navContext.__qaNavbarWallet={chainConfig:{chainId:19480,name:'QMS Testnet',shortName:'QMS',contracts:getContractAddresses(19480)},isConnected,isAccountDeployed:true,isCorrectChain:true,address:'0x1111111111111111111111111111111111111111',shortAddress:'0x111...111'};
   const html=renderToStaticMarkup(React.createElement(StaticRouter,{location:'/'},React.createElement(navModule.exports.NavBar)));
   assert.match(html,/QMS Testnet/);assert.match(html,/LIVE/);assert.match(html,/href="\/wallet.html#home"/);
   assert.equal((html.match(/>Open wallet</g)||[]).length,1);assert.doesNotMatch(html,/header-direct-disconnect-btn|0x111/);
  }
 });
});

const vaultBundle=await build({entryPoints:['src/components/SeedVaultDialog.jsx'],bundle:true,platform:'node',format:'cjs',packages:'external',write:false,logLevel:'silent',plugins:[{name:'vault-layout-fixtures',setup(builder){
 builder.onResolve({filter:/^react$/},()=>({path:'react',external:true}));
 builder.onResolve({filter:/\.css$/},args=>({path:args.path,namespace:'vault-css'}));builder.onLoad({filter:/.*/,namespace:'vault-css'},()=>({contents:''}));
 builder.onResolve({filter:/^react-dom$|^\.\/ui$|crypto\/(seedVault|passkeyVault)$|utils\/userErrors$/},args=>({path:args.path,namespace:'vault-qa'}));
 builder.onLoad({filter:/.*/,namespace:'vault-qa'},args=>({contents:args.path==='react-dom'?'export const createPortal=children=>children;':args.path.endsWith('passkeyVault')?'export const passkeySupport=()=>({supported:false});':args.path.endsWith('seedVault')?'export const MAX_PASSPHRASE_HINT_LENGTH=80;export const MIN_PASSPHRASE_LENGTH=10;export const peekBackupPassphraseHint=()=>null;':args.path.endsWith('userErrors')?'export const humanizeUserError=()=>({title:"Error"});':
  "import React from 'react';export const Button=({children,disabled,type})=>React.createElement('button',{disabled,type},children);export const Alert=({children,title,icon})=>React.createElement('aside',null,icon,title,children);export const ErrorDetails=()=>null;export const Icon=()=>null;"}));
}}]});
const vaultModule={exports:{}};runInNewContext(vaultBundle.outputFiles[0].text,{module:vaultModule,exports:vaultModule.exports,require:createRequire(import.meta.url),document:{body:{}}});
describe('compact vault layouts',()=>{
 it('keeps setup, unlock, restore and saved-backup actions outside the field scrolling region',()=>{
  for(const mode of ['setup','unlock','restore','backup-confirm']){
   const html=renderToStaticMarkup(React.createElement(vaultModule.exports.default,{open:true,mode,busy:false,onSubmit(){},onCancel(){},onDownloadAgain(){}}));
   assert.match(html,/qs-vault-grid/);assert.match(html,/qs-vault-intro/);assert.match(html,/qs-vault-fields/);assert.match(html,/qs-vault-actions/);assert.match(html,/>Cancel</);
   assert.ok(html.indexOf('qs-vault-actions')>html.indexOf('qs-vault-fields'));
   if(mode==='setup'){assert.match(html,/Save this passphrase/);assert.doesNotMatch(html,/Save this passphrase \u2014/);}
   if(mode==='restore')assert.match(html,/type="file"/);
   if(mode==='backup-confirm')assert.match(html,/<button[^>]*disabled[^>]*>Continue/);
  }
 });
});


describe('vault status emoji semantics',()=>{
 it('uses warning, backup and lock badges while keeping actions and labels intact',()=>{
  for(const [mode,glyph]of [['setup','\ud83d\udd10'],['unlock','\ud83d\udd10'],['restore','\ud83d\udcbe'],['backup-confirm','\ud83d\udcbe'],['restore-conflict','\u26a0\ufe0f']]){
   const html=renderToStaticMarkup(React.createElement(vaultModule.exports.default,{open:true,mode,busy:false,onSubmit(){},onCancel(){},onDownloadAgain(){}}));
   assert.ok(html.includes(glyph),mode+' has a native status emoji');
   assert.match(html,/aria-hidden="true"/);assert.match(html,/aria-labelledby="seed-vault-title"/);assert.match(html,/>Cancel</);
   if(mode==='setup'){assert.ok(html.includes('\u26a0\ufe0f'));assert.match(html,/Save this passphrase/);assert.match(html,/It cannot be reset/);}
  }
  const restored=missing=>renderToStaticMarkup(React.createElement(vaultModule.exports.default,{open:true,mode:'restore-warn',spentLedgerMissing:missing,onSubmit(){},onCancel(){}}));
  assert.ok(restored(false).includes('\u2705'));
  assert.ok(restored(true).includes('\u26a0\ufe0f'));
  assert.ok(!restored(true).includes('\u2705'));
 });
});


// Drive the component's own field callbacks without a wallet, browser vault or DOM.
function vaultFormHarness(mode) {
 const slots=[];let cursor=0;const submissions=[];
 const props={open:true,mode,busy:false,onSubmit:fields=>submissions.push(fields),onCancel(){},onDownloadAgain(){}};
 function tree(){
  cursor=0;const originals={useState:React.useState,useEffect:React.useEffect,useRef:React.useRef};
  try {
   React.useState=initial=>{const index=cursor++;if(!(index in slots))slots[index]=typeof initial==='function'?initial():initial;return[slots[index],value=>{slots[index]=typeof value==='function'?value(slots[index]):value;}];};
   React.useEffect=()=>{};
   React.useRef=initial=>{const index=cursor++;if(!(index in slots))slots[index]={current:initial};return slots[index];};
   return vaultModule.exports.default(props);
  }finally{Object.assign(React,originals);}
 }
 function find(predicate,node=tree()){
  if(!node||typeof node!=='object')return null;
  if(predicate(node))return node;
  for(const child of React.Children.toArray(node.props?.children)){const result=find(predicate,child);if(result)return result;}
  return null;
 }
 return{props,submissions,html:()=>renderToStaticMarkup(tree()),find,
  change(id,value){const field=find(el=>el.props?.id===id);assert.ok(field,'Field exists: '+id);field.props.onChange({target:{value}});},
  acknowledge(value=true){find(el=>el.type==='input'&&el.props.type==='checkbox').props.onChange({target:{checked:value}});},
  submit(){find(el=>el.type==='form').props.onSubmit({preventDefault(){}});},
  disabled(){return find(el=>el.props?.type==='submit').props.disabled;},
 };
}

describe('live vault validation',()=>{
 it('explains the exact 8/10 deficit, updates mismatches, and never submits until the checkbox is checked',()=>{
  const h=vaultFormHarness('setup');assert.equal(h.disabled(),true);h.submit();assert.equal(h.submissions.length,0);
  h.change('qs-vault-passphrase','12345678');let html=h.html();assert.match(html,/8 \/ 10/);assert.match(html,/2 more needed/);assert.match(html,/aria-invalid="true"/);
  h.change('qs-vault-confirm','wrong');assert.match(h.html(),/Passphrases do not match/);h.submit();assert.equal(h.submissions.length,0);
  h.change('qs-vault-passphrase','1234567890');assert.match(h.html(),/10\+ characters/);assert.doesNotMatch(h.html(),/2 more needed/);
  h.change('qs-vault-confirm','1234567890');assert.match(h.html(),/Passphrases match/);assert.match(h.html(),/Check saved-passphrase box/);assert.equal(h.disabled(),true);
  h.acknowledge();assert.equal(h.disabled(),false);h.submit();assert.equal(h.submissions.length,1);assert.equal(h.submissions[0].passphrase,'1234567890');
  h.change('qs-vault-passphrase','tiny');assert.equal(h.disabled(),true);assert.match(h.html(),/Passphrases do not match/);
 });
 it('accepts an existing short unlock passphrase without claiming it has been verified',()=>{
  const h=vaultFormHarness('unlock');assert.equal(h.disabled(),true);assert.match(h.html(),/Enter passphrase/);
  h.change('qs-vault-passphrase','oldpass');assert.equal(h.disabled(),false);assert.match(h.html(),/Use your saved passphrase/);assert.doesNotMatch(h.html(),/Passphrase needs at least/);
  h.submit();assert.equal(h.submissions[0].passphrase,'oldpass');
 });
 it('shows file reading errors and requires a readable backup before restoring',async()=>{
  const h=vaultFormHarness('restore');h.change('qs-vault-passphrase','oldpass');assert.equal(h.disabled(),true);
  const file=()=>h.find(el=>el.type==='input'&&el.props.type==='file');
  await file().props.onChange({target:{files:[{name:'broken.json',text:async()=>{throw Error('unreadable');}}]}});
  assert.match(h.html(),/Could not read this file/);assert.equal(h.disabled(),true);h.submit();assert.equal(h.submissions.length,0);
  let finish;const reading=file().props.onChange({target:{files:[{name:'backup.json',text:()=>new Promise(resolve=>{finish=resolve;})}]}});
  assert.match(h.html(),/Reading backup file/);assert.equal(h.disabled(),true);
  finish('{"backup":"fixture"}');await reading;assert.equal(h.disabled(),false);h.submit();assert.equal(h.submissions[0].raw,'{"backup":"fixture"}');
 });
 it('keeps the latest backup selection when an older file finishes later',async()=>{
  const h=vaultFormHarness('restore');h.change('qs-vault-passphrase','oldpass');let finish;
  const file=()=>h.find(el=>el.type==='input'&&el.props.type==='file');
  const old=file().props.onChange({target:{files:[{name:'old.json',text:()=>new Promise(resolve=>{finish=resolve;})}]}});
  await file().props.onChange({target:{files:[{name:'new.json',text:async()=>'{"backup":"new"}'}]}});
  finish('{"backup":"old"}');await old;h.submit();assert.equal(h.submissions[0].raw,'{"backup":"new"}');
 });
 it('validates current and new passphrases before submitting a change',()=>{
  const h=vaultFormHarness('change-passphrase');assert.match(h.html(),/Enter current passphrase/);
  h.change('qs-vault-current','oldpass');h.change('qs-vault-passphrase','12345678');assert.match(h.html(),/2 more needed/);
  h.change('qs-vault-passphrase','1234567890');h.change('qs-vault-confirm','1234567890');h.acknowledge();assert.equal(h.disabled(),false);
  h.submit();assert.equal(h.submissions[0].currentPassphrase,'oldpass');assert.equal(h.submissions[0].passphrase,'1234567890');
 });
 it('explains every disabled mode and requires saved-backup confirmation before replacement',()=>{
  for(const mode of ['setup','migrate','unlock','restore','change-passphrase','backup-confirm','restore-conflict']){
   const result=vaultValidation({mode});assert.equal(result.disabled,true,mode);assert.ok(result.hint.length>0);assert.ok(result.issues.length>0);
  }
  assert.equal(vaultValidation({mode:'restore-conflict',saved:true}).disabled,false);
  assert.equal(vaultValidation({mode:'unlock',passphrase:'existing',busy:true}).hint,'Working. Please wait.');
 });
});
