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
