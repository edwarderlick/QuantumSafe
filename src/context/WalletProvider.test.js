import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const WALLET_CONTEXT_SRC = readFileSync(new URL('./WalletContext.jsx', import.meta.url), 'utf8');

test('WalletProvider declares chainId before any useEffect that depends on it', () => {
  const start = WALLET_CONTEXT_SRC.indexOf('export function WalletProvider');
  assert.ok(start >= 0);
  const body = WALLET_CONTEXT_SRC.slice(start);
  const decl = body.search(/const chainId\s*=/);
  assert.ok(decl >= 0, 'WalletProvider must declare const chainId');
  const depRe = /useEffect\(\s*\(\)\s*=>[\s\S]*?,\s*\[([^\]]*)\]\s*\)/g;
  let match;
  const early = [];
  while ((match = depRe.exec(body))) {
    if (/\bchainId\b/.test(match[1]) && match.index < decl) {
      early.push(match[1].trim());
    }
  }
  assert.deepEqual(early, [], `chainId used in useEffect deps before declaration: ${early.join('; ')}`);
});

test('WalletProvider renders without a chainId temporal-dead-zone crash', async () => {
  const stub = (contents, loader = 'js') => ({ contents, loader, resolveDir: process.cwd() });
  const { outputFiles } = await build({
    entryPoints: ['src/context/WalletContext.jsx'],
    absWorkingDir: process.cwd(),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    write: false,
    jsx: 'automatic',
    logLevel: 'silent',
    plugins: [{
      name: 'wallet-provider-test-stubs',
      setup(builder) {
        builder.onResolve({ filter: /^wagmi$/ }, () => ({ path: 'wagmi', namespace: 'wp-stub' }));
        builder.onResolve({ filter: /^wagmi\/connectors$/ }, () => ({ path: 'wagmi/connectors', namespace: 'wp-stub' }));
        builder.onResolve({ filter: /config\/wagmi/ }, () => ({ path: 'config/wagmi', namespace: 'wp-stub' }));
        builder.onResolve({ filter: /contracts\/accountService/ }, () => ({ path: 'accountService', namespace: 'wp-stub' }));
        builder.onResolve({ filter: /components\/(BackupFilenameDialog|SeedVaultDialog|EcdsaSignExplainDialog)$/ }, (args) => ({
          path: args.path,
          namespace: 'wp-dialog',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'wp-dialog' }, () => stub('export default function Dialog(){return null;}'));
        builder.onLoad({ filter: /.*/, namespace: 'wp-stub' }, (args) => {
          if (args.path === 'wagmi/connectors') {
            return stub('export function injected(){return {};}');
          }
          if (args.path === 'config/wagmi') {
            return stub('export function getWalletConnectConnector(){return Promise.resolve({});}');
          }
          if (args.path === 'accountService') {
            return stub(`
              const asyncNull = async () => null;
              export const checkIsAccountDeployed = asyncNull;
              export const deploySmartAccount = asyncNull;
              export const resumePendingAccountCreate = asyncNull;
              export const clearRecoveryRoot = asyncNull;
              export const predictProtectionAccountAddress = asyncNull;
              export const discoverOwnerAccounts = async () => [];
              export const discoverOwnerAccountRecords = async () => [];
              export const switchValidator = asyncNull;
              export const getAccountVersion = asyncNull;
              export const getPendingValidatorSwitch = asyncNull;
              export const getRecoveryStateOnChain = asyncNull;
              export const proposeValidatorSwitch = asyncNull;
              export const executeValidatorSwitch = asyncNull;
              export const cancelValidatorSwitch = asyncNull;
              export const generateRecoveryBackup = asyncNull;
              export const commitRecoveryRoot = asyncNull;
              export const recoverPqRootWithBackup = asyncNull;
              export const sendTransferUserOp = asyncNull;
              export const rescueLegacyAccountFunds = asyncNull;
              export const reseedPQValidatorKey = asyncNull;
              export const prepareReseedKey = asyncNull;
              export const prepareNextPqBatch = asyncNull;
              export const getAvailableWotsLeaves = async () => 16;
              export const markOnChainWotsBatchInstalled = asyncNull;
              export const getActiveValidator = async () => 'ecdsa';
              export const getAccountEntryPoint = asyncNull;
              export const predictEcdsaAccountAddress = async () => '';
              export const isLegacyBrickedAccount = async () => false;
              export const estimateLegacyRescueGasBuffer = async () => 0n;
              export const getPublicClient = () => ({ getBalance: async () => 0n });
              export const depositToSmartAccount = asyncNull;
              export const topUpPaymasterDeposit = asyncNull;
              export const getPaymasterDeposit = asyncNull;
              export const getStuckFallbackBalance = asyncNull;
              export const discoverStartupAccount = asyncNull;
              export const resolveSmartAccount = asyncNull;
              export const getNonceOrThrow = asyncNull;
              export const discoverRetiredAccounts = async () => [];
              export const getPaymasterSenderEligibility = async () => false;
              export const getPaymasterSponsorState = asyncNull;
              export const getLegacyRescueReadiness = asyncNull;
              export const resubmitPendingUserOp = asyncNull;
              export const signAccountMessage = asyncNull;
              export const verifyAccountMessage = asyncNull;
              export const sendBatchTransfer = asyncNull;
              export const executeAccountCalls = asyncNull;
              export const fetchSessionKeysSnapshot = async () => ({ keys: [] });
              export const getSessionKeysSupport = async () => false;
              export const manageSessionKey = asyncNull;
            `);
          }
          return stub(`
            export function useAccount(){
              return { address: undefined, isConnected: false, status: 'disconnected', chainId: undefined, connector: undefined };
            }
            export function useConnect(){
              return { connectAsync: async () => ({}), connectors: [], isPending: false, error: null };
            }
            export function useDisconnect(){ return { disconnect(){} }; }
            export function useChainId(){ return 19480; }
            export function useSwitchChain(){ return { switchChainAsync: async () => ({}) }; }
            export function useBalance(){ return { data: undefined, refetch: async () => ({}) }; }
            export function useWalletClient(){ return { data: undefined }; }
          `);
        });
      },
    }],
  });
  const module = { exports: {} };
  const localStorage = {
    getItem() { return null; },
    setItem() {},
    removeItem() {},
    clear() {},
  };
  const sandbox = {
    module,
    exports: module.exports,
    require: createRequire(import.meta.url),
    console,
    process,
    Buffer,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URL,
    localStorage,
    window: { localStorage, addEventListener() {}, removeEventListener() {}, ethereum: undefined },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    navigator: { onLine: true },
  };
  sandbox.global = sandbox;
  sandbox.globalThis = sandbox;
  runInNewContext(outputFiles[0].text, sandbox);
  const { WalletProvider } = module.exports;
  assert.equal(typeof WalletProvider, 'function');
  let html;
  try {
    html = renderToStaticMarkup(React.createElement(WalletProvider, null, React.createElement('span', null, 'wallet-ready')));
  } catch (err) {
    assert.fail(String(err?.stack || err));
  }
  assert.match(html, /wallet-ready/);
  assert.doesNotMatch(String(html), /Cannot access 'chainId' before initialization/);
});


test('Change passphrase without arguments opens the vault form before any update', async () => {
  const start=WALLET_CONTEXT_SRC.indexOf('  const changeWotsPassphraseAction = async (');
  const end=WALLET_CONTEXT_SRC.indexOf('  const hasLocalEncryptedWots',start);
  assert.ok(start>=0&&end>start);
  const prompts=[];let changed=false;
  const action=runInNewContext(WALLET_CONTEXT_SRC.slice(start,end)+'\nchangeWotsPassphraseAction;',{
    requireWallet(){},requireSupportedChain(){},smartAccountAddress:'account',activeChainId:19480,wotsIds:()=>['account'],
    promptVault:async config=>{prompts.push(config);return{saved:true};},
    changeWotsPassphrase:async()=>{changed=true;},setWotsStoreEpoch(){},
  });
  await action();assert.equal(changed,false);assert.equal(prompts[0].mode,'change-passphrase');assert.equal(prompts[0].account,'account');
});
test('The vault change form only updates keys after matching confirmation and acknowledgment', async () => {
  const start=WALLET_CONTEXT_SRC.indexOf('  const handleVaultSubmit = async (fields) =>');
  const end=WALLET_CONTEXT_SRC.indexOf('  const ensureWotsPrepared',start);
  assert.ok(start>=0&&end>start);
  let changeCount=0,completed=false,lastError=null,parameters;
  const submit=runInNewContext(WALLET_CONTEXT_SRC.slice(start,end)+'\nhandleVaultSubmit;',{
    vaultPrompt:{mode:'change-passphrase',ids:['account'],chainId:19480},setVaultBusy(){},setVaultError:value=>{lastError=value;},
    changeWotsPassphrase:async fields=>{parameters=fields;changeCount++;},setWotsStoreEpoch(){},finishVault(){completed=true;},
  });
  await submit({passphrase:'newpass1234',confirm:'mismatch',acknowledged:true});assert.equal(changeCount,0);assert.match(lastError.message,/do not match/);
  await submit({passphrase:'newpass1234',confirm:'newpass1234',acknowledged:false});assert.equal(changeCount,0);assert.match(lastError.message,/saved your passphrase/);
  await submit({currentPassphrase:'oldpass',passphrase:'newpass1234',confirm:'newpass1234',acknowledged:true,hint:'Memory clue'});
  assert.equal(changeCount,1);assert.equal(completed,true);assert.equal(parameters.currentPassphrase,'oldpass');assert.equal(parameters.newPassphrase,'newpass1234');assert.equal(parameters.chainId,19480);
});
