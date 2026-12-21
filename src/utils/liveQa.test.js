import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { build, buildSync } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseEther } from 'viem';
import { activeSpendingKeys, ZERO_ADDRESS } from './sessionKeys.js';
import { activityStats, normalizeActivity, ACTIVITY_TYPES } from './activityLog.js';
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
