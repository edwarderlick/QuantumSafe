import {readBalanceSnapshot,writeBalanceSnapshot} from './utils/fastAccountDiscovery.js';
import {readAccountRecords,keepAccountRecords,previousAccountRecords,newAccountGate,oldAccountExitPath,shouldShowV3UpgradeNotice,markV3UpgradeNoticeSeen} from './utils/newAccountEscape.js';
import {discoverFactoryAccountRecords} from './utils/accountDiscovery.js';
import {accountCtx,getSwitchSpendingKeysSnapshot,getMlDsaOwnerRecovery,getActiveValidator,getRecoveryStateOnChain,discoverOwnerAccountRecords} from './contracts/accountService.js';
import {getPreviousGenerations} from './contracts/addresses.js';
import {detectValidatorMode} from './utils/hybridValidator.js';
import {accountManifest} from './utils/premiumAccountState.js';
import {actualSwapReceived,formatChartPrice,portionOfAmount} from './utils/premiumParity.js';
import {submitReviewedMigration} from './utils/premiumMigration.js';
import {readQwapChart,readQwapSpot,readPortfolio24h,assetBalanceView,priceChange,chartPaths} from './utils/qwapChart.js';
import {validateSpendingKeyForm,spendingKeySummary} from './utils/spendingKeyForm.js';
import {createQuoridgeBridge,bridgeClients} from './utils/quoridgeBridge.js';
import {activityMatchesFilter,gasPaymasterDisplay} from './utils/premiumWalletFlow.js';
import {createWalletConnectDapp} from './utils/walletConnectDapp.js';
import {readTokenApprovals,submitApprovalRevoke,securityAccountScope,spendingKeysView,assertSpendingKeyAction} from './utils/premiumSecurityBridge.js';
import { SECURITY_ENGINES, securityProtectionAction } from './utils/securityUi.js';
import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { animate } from 'framer-motion';
import { installWalletDetailMotion } from './wallet/detail-motion.js';
import { WagmiProvider, useWalletClient } from 'wagmi';
import { QueryClientProvider } from '@tanstack/react-query';
import { formatUnits, getAddress, parseEther } from 'viem';
import { config, queryClient } from './config/wagmi';
import { WalletProvider, useWallet } from './context/WalletContext';
import { getPublicClient, fetchAccountUserOps, estimateLegacyRescueGasBuffer } from './contracts/accountService';
import { getContractAddresses, getExplorerAddressUrl, getExplorerTxUrl } from './contracts/addresses';
import { fetchCustomTokenBalances, parseTokenAmount, gasReserveWei, importCustomToken, removeCustomToken, listCustomTokens, listWalletTokens } from './utils/tokens';
import { listInjectedWallets, persistOwnerWalletMeta, readLastInjectedWallet, readOwnerWalletMeta, startInjectedWalletDiscovery } from './utils/injectedWallets.js';
import { validateSessionPolicy, ZERO_ADDRESS } from './utils/sessionKeys.js';
import { QWAP, QWAP_TOKENS, isQwapSupportedChain } from './utils/qwapConfig';
import { buildQwapSwapCalls, fetchQwapUsdPrices, quoteQwapSwap } from './utils/qwap';
import { activityTitle, loadActivity, relativeTime, mergeActivity, saveActivity, setActivityCursor } from './utils/activityLog';
import { activityReceivedLabel, readQwapSwapReceived } from './utils/qwapActivity';
import { ownerDepositPlan, maximumOwnerDeposit, submitOwnerDeposit } from './utils/premiumDeposit.js';
import { formatCompactTokenAmount } from './utils/formatCompactAmount.js';
import { addContact, renameContact, deleteContact, listContacts } from './utils/addressBook';
import { usesWots, validatorLabel } from './utils/hybridValidator';
import { humanizeUserError } from './utils/userErrors';
import { mustCreateFirst } from './utils/walletGates';
import { accountLookupIdentity, accountFoundToast, walletStage, homeAssetCaption, accountLookupCanRetry, reviewScope, assertReviewCurrent, requireReady, transferPlan, planBalanceChanges, activityKind, balanceScope, startBalanceRefresh, failBalanceRefresh, requireAssetBalances, activityEmptyState, securitySetupState, homeFundsHint, homeNoticeBanners, liveWalletIdentity, liveViewStructureKey, liveQuietDisplayKey, liveSecurityDisplayKey, uniqueTokenSymbol, spendingKeysForSend, shouldShowWelcomeIntro, markWelcomeIntroSeen, swapBalanceError, sidebarFooterStatus } from './utils/premiumWalletFlow';
import { pendingTransferPreview } from './utils/pendingUserOp.js';
import { tokenLogoSrc } from './utils/brandLogos';
import { readPendingCreate } from './utils/accountDeployment.js';
import { hashEip1271Message } from './utils/eip1271';
import { QMS_FAUCET_URL } from './contracts/addresses';

import { installWalletDialogFocus } from './utils/walletDialogFocus';

const QWAP_APPROVAL_ABI = [
  {
    type: 'function',
    name: 'allowance',
    stateMutability: 'view',
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'spender', type: 'address' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
  },
];

const CORE_META = {
  QMS: { sym: 'QMS', name: 'QMS', address: 'native', decimals: 18, dec: 6, cls: 'qms' },
  WQMS: { sym: 'WQMS', name: 'Wrapped QMS', address: QWAP_TOKENS[0].address, decimals: 18, dec: 6, cls: 'wqms' },
  USDC: { sym: 'USDC', name: 'USD Coin', address: QWAP_TOKENS[1].address, decimals: 6, dec: 6, cls: 'usdc' },
  USDT: { sym: 'USDT', name: 'Tether USD', address: QWAP_TOKENS[2].address, decimals: 6, dec: 6, cls: 'usdt' },
  WETH: { sym: 'WETH', name: 'Wrapped Ether', address: QWAP_TOKENS[4].address, decimals: 18, dec: 6, cls: 'weth' },
  WBTC: { sym: 'WBTC', name: 'Wrapped Bitcoin', address: QWAP_TOKENS[3].address, decimals: 8, dec: 6, cls: 'wbtc' },
};

function mapActivityItem(item, nativeSymbol) {
  const title = activityTitle(item, nativeSymbol || 'QMS');
  const pair = String(title).match(/(?:Swapped|Wrapped|Unwrapped)\s+([A-Za-z0-9]+)\s*(?:->|→|to)\s*([A-Za-z0-9]+)/i);
  const from = item.from || pair?.[1];
  const to = item.to || pair?.[2];
  const sym = item.symbol || from || nativeSymbol || 'QMS';
  const type = item.success === false ? 'failed' : item.unconfirmed ? 'pending' : activityKind(item.type);
  const pos = type === 'recv';
  const amtText = item.amount && ['send', 'recv', 'swap', 'batch', 'bridge'].includes(type)
    ? `${pos ? '+' : '-'}${formatCompactTokenAmount(item.amount,6)} ${sym}`
    : item.summary || '';
  return {
    id: item.id || item.txHash || String(item.ts || Math.random()),
    type,
    title,
    sub: `${item.chainName || 'QMS Testnet'} · ${relativeTime(item.ts)}${item.success === false ? ' · Reverted' : ''}`,
    val: amtText,
    val2: activityReceivedLabel({ ...item, amountOut: item.amountOut != null ? formatCompactTokenAmount(item.amountOut,6) : undefined, amountOutMin: item.amountOutMin != null ? formatCompactTokenAmount(item.amountOutMin,6) : undefined, symbolOut: item.symbolOut || to }),
    pos,
    from,
    to,
    txHash: item.txHash || '',
    userOpHash: item.userOpHash || '',
    ts: item.ts || 0,
    raw: item,
  };
}

function WalletBridge() {
  const wallet = useWallet();
  useEffect(()=>installWalletDialogFocus(document,window),[]);
  useEffect(()=>installWalletDetailMotion(document,window,animate),[]);
  useEffect(() => { startInjectedWalletDiscovery(window); }, []);
  const walletRef = useRef(wallet);
  walletRef.current = wallet;
  const {data:bridgeOwnerClient}=useWalletClient();
  const bridgeOwnerClientRef=useRef(bridgeOwnerClient);bridgeOwnerClientRef.current=bridgeOwnerClient;
  const quoridgeRef=useRef(null);
  if(!quoridgeRef.current)quoridgeRef.current=createQuoridgeBridge({
    ...bridgeClients(),getWallet:()=>walletRef.current,getWalletClient:()=>bridgeOwnerClientRef.current,
    storage:{getItem:key=>window.localStorage.getItem(key),setItem:(key,value)=>window.localStorage.setItem(key,value)},
    onChange:()=>{setRefreshTick(t=>t+1);window.dispatchEvent(new Event('qs:quoridge-update'));}
  });
  const dappServiceRef=useRef(null);
  if(!dappServiceRef.current)dappServiceRef.current=createWalletConnectDapp({
    projectId:import.meta.env.VITE_WALLETCONNECT_PROJECT_ID,
    getAccount:()=>walletRef.current.smartAccountAddress,
    getProtection:()=>walletRef.current.activeValidator,
    getScope:()=>securityAccountScope(walletRef.current),
    assertReady:()=>requireReady({...walletRef.current,ready:true,mustCreate:mustCreateFirst(walletRef.current)}),
    onChange:detail=>window.dispatchEvent(new CustomEvent('qs:dapp-update',{detail})),
    execute:async(request,scope)=>{
      const cur=walletRef.current;requireReady({...cur,ready:true,mustCreate:mustCreateFirst(cur)});
      if(securityAccountScope(cur)!==scope)throw new Error('Wallet changed. Review the request again.');
      if(request.value>(cur.smartAccountBalanceWei??0n))throw new Error('Not enough QMS balance.');
      const result=await cur.executeAccountCallsAction({calls:[{to:request.to,value:request.value,data:request.data}],usePaymaster:cur.useSponsoredSends});
      setRefreshTick(t=>t+1);return result;
    },
    sign:async(message,scope)=>{
      const cur=walletRef.current;requireReady({...cur,ready:true,mustCreate:mustCreateFirst(cur)});
      if(securityAccountScope(cur)!==scope)throw new Error('Wallet changed. Review the message again.');
      return cur.signAccountMessageAction({message,confirmedPq:true,expectedMode:cur.activeValidator});
    },
    verify:async(message,signature,scope)=>{
      const cur=walletRef.current;
      if(securityAccountScope(cur)!==scope)throw new Error('Wallet changed. Signature was not shared.');
      return cur.verifyAccountMessageAction({message,signature});
    },
  });
  useEffect(()=>{
    const service=dappServiceRef.current;
    service.syncScope().then(()=>{
      if(wallet.isConnected&&wallet.isAccountDeployed&&!wallet.accountVerificationPending&&!wallet.accountLookupError&&Number(wallet.activeChainId)===19480&&service.snapshot().setup.ready)return service.init();
    }).catch(()=>{});
  },[wallet.address,wallet.smartAccountAddress,wallet.activeChainId,wallet.isConnected,wallet.isAccountDeployed,wallet.accountVerificationPending,wallet.accountLookupError]);

  const [approvalSnapshot,setApprovalSnapshot]=useState({scope:'',status:'idle',rows:[],error:''});
  const approvalSequence=useRef(0);

  const [tokenSnapshot,setTokenSnapshot]=useState({scope:'',status:'idle',items:{},error:''});
  const scope=balanceScope(wallet.activeChainId,wallet.smartAccountAddress);
  const scopedTokens=tokenSnapshot.scope===scope?tokenSnapshot:null;
  const tokenBalances=scopedTokens?.items || {};
  const tokenError=scopedTokens?.error || '';
  const tokenBalancesLoading=!!wallet.isAccountDeployed&&(!scopedTokens||scopedTokens.status==='loading');
  const [usdPrices, setUsdPrices] = useState({});
  const [refreshTick, setRefreshTick] = useState(0);
  // Refresh read-only wallet data while visible, and immediately on returning.
  // Keep the mounted interface and the user's current form intact.
  useEffect(() => {
    let lastRefresh = 0;
    const refreshVisible = () => {
      const current = walletRef.current;
      if (document.visibilityState === 'hidden' || navigator.onLine === false || !current.isConnected || !current.isAccountDeployed || Date.now() - lastRefresh < 10000) return;
      lastRefresh = Date.now();
      current.refetchBalance?.();
      current.refetchSmartBalance?.();
      setRefreshTick(t => t + 1);
    };
    const timer = setInterval(refreshVisible, 30000);
    document.addEventListener('visibilitychange', refreshVisible);
    window.addEventListener('online', refreshVisible);
    window.addEventListener('focus', refreshVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
      window.removeEventListener('online', refreshVisible);
      window.removeEventListener('focus', refreshVisible);
    };
  }, []);
  const [activityFetch, setActivityFetch] = useState({scope:'',status:'idle',error:''});
  const activityScope=useRef('');
  useEffect(()=>{
    if(!wallet.isConnected||!wallet.isAccountDeployed||!wallet.smartAccountAddress){
      activityScope.current='';
      setActivityFetch({scope:'',status:'idle',error:''});
      return undefined;
    }
    const {address:owner,smartAccountAddress:account,activeChainId:chainId}=wallet;
    const scope=[owner,account,chainId].join(':');
    if(activityScope.current===scope)return undefined;
    activityScope.current=scope;
    let alive=true;
    setActivityFetch({scope,status:'loading',error:''});
    fetchAccountUserOps({accountAddress:account,chainId}).then(({items,scannedTo})=>{
      const cur=walletRef.current;
      if(!alive||[cur.address,cur.smartAccountAddress,cur.activeChainId].join(':')!==scope)return;
      saveActivity(owner,account,chainId,mergeActivity(loadActivity(owner,account,chainId),items));
      if(scannedTo!=null)setActivityCursor(account,chainId,scannedTo);
      setActivityFetch({scope,status:'ready',error:''});

    }).catch((err)=>{
      const cur=walletRef.current;
      if(!alive||[cur.address,cur.smartAccountAddress,cur.activeChainId].join(':')!==scope)return;
      activityScope.current='';
      setActivityFetch({scope,status:'error',error:humanizeUserError(err).message||'Activity could not be loaded from QMS Testnet.'});
    });
    return()=>{alive=false;};
  },[wallet.isConnected,wallet.isAccountDeployed,wallet.address,wallet.smartAccountAddress,wallet.activeChainId]);

  // Fetch live USD prices on QMS Testnet
  useEffect(() => {
    if(!wallet.isAccountDeployed||!wallet.smartAccountAddress)return undefined;
    let alive = true;
    const loadPrices = () => {
      fetchQwapUsdPrices(getPublicClient(wallet.activeChainId), wallet.activeChainId)
        .then((prices) => {
          if (alive) setUsdPrices(prices || {});
        })
        .catch(() => {
          if (alive) setUsdPrices({});
        });
    };
    loadPrices();
    const timer = setInterval(loadPrices, 60000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [wallet.activeChainId,wallet.isAccountDeployed,wallet.smartAccountAddress]);

  // Fetch real ERC-20 token balances when smart account is deployed
  useEffect(() => {
    let alive = true;
    if (!wallet.isAccountDeployed || !wallet.smartAccountAddress) {
      setTokenSnapshot({scope,status:'idle',items:{},error:''});
      return undefined;
    }
    setTokenSnapshot(prev=>startBalanceRefresh(prev,scope));
    fetchCustomTokenBalances(
      getPublicClient(wallet.activeChainId),
      wallet.activeChainId,
      wallet.smartAccountAddress
    )
      .then((rows) => {
        if (!alive) return;
        const map = {};
        for (const r of rows || []) {
          map[r.address.toLowerCase()] = {
            address: r.address,
            decimals: r.decimals,
            balanceWei: r.balance ?? 0n,
            balance: Number(formatUnits(r.balance ?? 0n, r.decimals)),
          };
        }
        setTokenSnapshot({scope,status:'ready',items:map,error:''});
      })
      .catch(() => {
        if(alive)setTokenSnapshot(prev=>failBalanceRefresh(prev,scope));
      });
    return () => {
      alive = false;
    };
  }, [
    wallet.isAccountDeployed,
    wallet.smartAccountAddress,
    wallet.activeChainId,
    wallet.lastTxHash,
    refreshTick,
  ]);

  // Publish reactive snapshot + real methods on window.__QS_BRIDGE__
  useEffect(() => {
    const w = wallet;
    const live = !!(w.isConnected && !mustCreateFirst(w));
    const pq = usesWots(w.activeValidator);
    const nativeSym = w.nativeSymbol || w.chainConfig?.symbol || 'QMS';
    const cachedPresentation=readBalanceSnapshot(w.address,w.activeChainId,w.smartAccountAddress,localStorage);
    const nativeWei=w.smartAccountBalanceLoading?(cachedPresentation?.tokens?.QMS?.balanceWei??0n):(w.smartAccountBalanceWei??0n);
    const nativeBal = w.isConnected && w.isAccountDeployed
      ? Number(formatUnits(nativeWei, 18))
      : 0;

    const tokens = {};
    const taken = new Set(Object.keys(CORE_META).map((k) => k.toUpperCase()));
    const customEntries = (() => {
      try {
        return (listCustomTokens(w.activeChainId, w.smartAccountAddress) || []).map((t) => {
          const coreHit = Object.values(CORE_META).find((m) => String(m.address).toLowerCase() === String(t.address).toLowerCase());
          const sym = coreHit ? coreHit.sym : uniqueTokenSymbol(t.symbol, t.address, taken);
          return [sym, {
            sym,
            name: t.name || t.symbol,
            address: t.address,
            decimals: t.decimals,
            dec: Math.min(Number(t.decimals) || 6, 6),
            cls: coreHit ? coreHit.cls : 'custom',
            custom: !coreHit,
          }];
        });
      } catch {
        return [];
      }
    })();
    for (const [sym, meta] of Object.entries({
      ...CORE_META,
      ...Object.fromEntries(customEntries),
    })) {
      const addrKey = meta.address === 'native' ? 'native' : meta.address.toLowerCase();
      const price = Number.isFinite(usdPrices[addrKey]) ? usdPrices[addrKey] : cachedPresentation?.tokens?.[sym]?.price||0;
      const cachedToken=cachedPresentation?.tokens?.[sym];
      const tb = tokenBalances[addrKey]||(cachedToken?{...cachedToken,balance:Number(formatUnits(cachedToken.balanceWei,cachedToken.decimals))}:null);
      const bal = sym === 'QMS' ? nativeBal : tb ? tb.balance : 0;
      const balanceWei = sym === 'QMS' ? nativeWei : (tb?.balanceWei ?? 0n);
      tokens[sym] = {
        sym: meta.sym,
        name: meta.name,
        address: meta.address,
        decimals: meta.decimals,
        dec: meta.dec,
        cls: meta.cls,
        logo: tokenLogoSrc({ address: meta.address, symbol: meta.sym, chainId: w.activeChainId }),
        bal,
        balanceWei,
        balanceExact: formatUnits(balanceWei,meta.decimals),
        price,
        chg: 0,
      };
    }

    if(w.isAccountDeployed&&!w.smartAccountBalanceLoading&&!tokenBalancesLoading&&!tokenError)writeBalanceSnapshot(w.address,w.activeChainId,w.smartAccountAddress,tokens,localStorage);
    let rawActivity = [];
    if (w.address && w.smartAccountAddress) {
      try {
        rawActivity = mergeActivity([], loadActivity(w.address, w.smartAccountAddress, w.activeChainId) || []);
      } catch {
        rawActivity = [];
      }
    }
    const bridgeActivity=quoridgeRef.current.list().map(r=>({
      ...r,id:'quoridge:'+r.txHash,type:'bridge',funding:'owner',source:'local',symbol:'QMS',chainName:'QMS Testnet',
      title:r.status==='delivered'?'Bridged owner-wallet QMS to Sepolia':r.status==='failed'?'Owner-wallet bridge reverted':'Bridge to Sepolia awaiting delivery',
      unconfirmed:!['delivered','failed'].includes(r.status),success:r.status!=='failed',bridgeStatus:r.status
    }));
    const activity = mergeActivity(rawActivity,bridgeActivity).map((item) => mapActivityItem(item, nativeSym));

    let contacts = [];
    const acctScope = w.smartAccountAddress || w.address || '';
    if (acctScope) {
      try {
        contacts = (listContacts(acctScope) || []).map((c) => ({
          id: c.id,
          name: c.name,
          addr: c.address,
        }));
      } catch {
        contacts = [];
      }
    }

    const state = {
      ready: true,
      tokenError,
      tokenBalancesLoading,balancesFromCache:!!cachedPresentation&&(tokenBalancesLoading||w.smartAccountBalanceLoading),
      isConnected: !!w.isConnected,
      isConnecting: !!w.isConnecting,
      isReconnecting: w.status === 'reconnecting' || w.status === 'connecting',
      isActionLoading: !!w.isActionLoading,
      isAccountStateLoading: !!w.isAccountStateLoading,
      accountDiscoveryStep:w.accountDiscoveryStep,accountLookupNotFound:!!w.accountLookupNotFound,accountScanProgress:w.accountScanProgress||null,
      accountLookupError: w.accountLookupError || '',
      accountLookupSlow: !!w.accountLookupSlow,
      accountVerificationPending: !!w.accountVerificationPending,
      pendingUserOp: w.pendingUserOp || null,
      wotsLedgerDamaged: !!w.wotsLedgerDamaged,
      isLastKeyReserved: !!w.isLastKeyReserved,
      isCorrectChain: !!w.isCorrectChain,
      walletChainId: Number(w.walletChainId || w.chainId || 0),
      walletChainName: w.walletChainName || '',
      isAccountDeployed: !!w.isAccountDeployed,
      isV2Account: !!w.isV2Account,
      mustCreate: mustCreateFirst(w),
      live,
      address: w.address || '',
      smartAccountAddress: w.smartAccountAddress || '',
      factoryPredictedAddress: w.factoryPredictedAddress || '',
      ownerBalance: w.balance || '',
      ownerBalanceWei: w.ownerBalanceWei ?? null,
      ownerBalanceRaw: w.rawBalance ?? null,
      mlDsaAvailable: !!w.contractAddresses?.mlDsaValidator && !!w.contractAddresses?.hybridMlDsaValidator,
      activeChainId: w.activeChainId,
      chainName: w.chainConfig?.name || 'QMS Testnet',
      nativeSymbol: nativeSym,
      activeValidator: w.validatorLoading?'unknown':w.activeValidator||'unknown',
      validatorLabel: w.validatorLoading?'Checking protection':validatorLabel(w.activeValidator),
      isPq: pq,
      signaturesLeft: w.keyDataLoading?null:Number(w.signaturesLeft ?? 0),
      keyBatch: Number(w.keyBatch ?? 1),
      activeKeyEpoch: Number(w.activeKeyEpoch) || null,
      pendingValidatorSwitch: w.pendingValidatorSwitch || null,
      hasLocalEncryptedWots: !!w.hasLocalEncryptedWots,
      useSponsoredSends: !!w.useSponsoredSends,
      sponsorSendsEnabled: w.sponsorSendsEnabled !== false,
      isPaymasterSponsored: !!w.isPaymasterSponsored,
      paymasterDeposit: w.paymasterDeposit || '',
      paymasterPolicy: w.paymasterPolicy || null,
      needsMigration: !!w.needsMigration,
      legacyAccountAddress: w.legacyAccountAddress || '',
      legacyAccountBalance: w.legacyAccountBalance || '',
      legacyAccounts: w.legacyAccounts || [],
      legacyWotsSeedMissing: !!w.legacyWotsSeedMissing,
      sessionKeysSupported: !!w.sessionKeysSupported,
      sessionKeys: w.sessionKeys || [],
      recoveryState: w.recoveryState || null,
      tokenApprovals: approvalSnapshot.scope===securityAccountScope(w)?approvalSnapshot.rows:[],
      tokenApprovalsStatus: approvalSnapshot.scope===securityAccountScope(w)?approvalSnapshot.status:'idle',
      tokenApprovalsError: approvalSnapshot.scope===securityAccountScope(w)?approvalSnapshot.error:'',
      accountVersion: w.accountVersion || '',
      v2AccountAddress: w.v2AccountAddress || '',v3AccountAddress:w.v3AccountAddress || '',
      protocolVersion: w.protocolVersion ?? null, keysPerBatch: w.keysPerBatch ?? null,
      accountGenerationLoading:!!w.accountGenerationLoading,validatorLoading:!!w.validatorLoading,keyDataLoading:!!w.keyDataLoading,
      connectError: w.connectError || '',
      lastError: w.lastError || '',
      pendingCreate: w.address ? readPendingCreate(w.address, w.activeChainId) : null,
      tokens,
      activity,
      contacts,
      faucetUrl: QMS_FAUCET_URL,
      accountContracts: w.accountContracts || null,accountEntryPoint:w.accountEntryPoint||null,
      activitySyncing: activityFetch.status === 'loading' && activityFetch.scope === [w.address, w.smartAccountAddress, w.activeChainId].join(':'),
      activityError: activityFetch.status === 'error' && activityFetch.scope === [w.address, w.smartAccountAddress, w.activeChainId].join(':') ? activityFetch.error : '',
    };

    const actions = {
      beginAccountSetup:()=>walletRef.current.beginAccountSetup(),
      refreshPreviousFunds:()=>walletRef.current.refreshPreviousFunds(),
      async loadAssetChart(sym,range,options={}) { const token=tokens[sym];if(!token)throw new Error('Choose a supported asset.');return readQwapChart({client:getPublicClient(walletRef.current.activeChainId),chainId:walletRef.current.activeChainId,token,range,signal:options.signal}); },
      async loadAssetSpot(sym,options={}) { const token=tokens[sym];if(!token)throw new Error('Choose a supported asset.');return readQwapSpot({client:getPublicClient(walletRef.current.activeChainId),chainId:walletRef.current.activeChainId,token,signal:options.signal}); },
      async loadPortfolio24h(options={}) { return readPortfolio24h({client:getPublicClient(walletRef.current.activeChainId),chainId:walletRef.current.activeChainId,tokens,signal:options.signal,storage:localStorage}); },
      dappSnapshot:()=>dappServiceRef.current.snapshot(),
      pairDapp:uri=>dappServiceRef.current.pair(uri),
      disconnectDapp:topic=>dappServiceRef.current.disconnect(topic),
      approveDapp:()=>dappServiceRef.current.approve(),
      rejectDapp:()=>dappServiceRef.current.reject(),
      async syncActivity() {
        const cur = walletRef.current;
        if (!cur.isConnected || !cur.isAccountDeployed) return;
        const {address:owner,smartAccountAddress:account,activeChainId:chainId}=cur;
        const scope=[owner,account,chainId].join(':');
        setActivityFetch({scope,status:'loading',error:''});
        try {
          const {items, scannedTo}=await fetchAccountUserOps({accountAddress:account,chainId});
          const now=walletRef.current;
          if([now.address,now.smartAccountAddress,now.activeChainId].join(':')!==scope)return;
          saveActivity(owner,account,chainId,mergeActivity(loadActivity(owner,account,chainId),items));
          if(scannedTo!=null)setActivityCursor(account,chainId,scannedTo);
          setActivityFetch({scope,status:'ready',error:''});
          setRefreshTick(t=>t+1);
        } catch (err) {
          const now=walletRef.current;
          if([now.address,now.smartAccountAddress,now.activeChainId].join(':')!==scope)return;
          setActivityFetch({scope,status:'error',error:humanizeUserError(err).message||'Activity could not be loaded from QMS Testnet.'});
          throw err;
        }
      },
      retryAccountLookup() { walletRef.current.retryAccountLookup(); },
      refresh() {
        walletRef.current.refetchBalance?.();
        walletRef.current.refetchSmartBalance?.();
        setRefreshTick((t) => t + 1);
      },
      async refreshPortfolio() {
        const cur=walletRef.current;
        if(!cur.isConnected||!cur.isAccountDeployed||!cur.smartAccountAddress)throw new Error('Connect your smart account to refresh balances.');
        const chainId=cur.activeChainId,account=cur.smartAccountAddress,owner=cur.address,key=balanceScope(chainId,account);
        setTokenSnapshot(prev=>startBalanceRefresh(prev,key));
        const client=getPublicClient(chainId);
        const results=await Promise.allSettled([
          fetchCustomTokenBalances(client,chainId,account),fetchQwapUsdPrices(client,chainId),
          Promise.all([cur.refetchBalance?.(),cur.refetchSmartBalance?.()]).then(rows=>{if(rows.some(r=>r?.isError))throw new Error('Native balance unavailable.');}),
        ]);
        const later=walletRef.current;
        if(balanceScope(later.activeChainId,later.smartAccountAddress)!==key||later.address!==owner)return {stale:true};
        if(results[0].status==='fulfilled'){
          const items={};for(const r of results[0].value||[])items[r.address.toLowerCase()]={address:r.address,decimals:r.decimals,balanceWei:r.balance??0n,balance:Number(formatUnits(r.balance??0n,r.decimals))};
          setTokenSnapshot({scope:key,status:'ready',items,error:''});
        }else setTokenSnapshot(prev=>failBalanceRefresh(prev,key));
        if(results[1].status==='fulfilled')setUsdPrices(results[1].value||{});
        return {partial:results.some(r=>r.status==='rejected')};
      },
      maxAmount(sym) {
        const t=tokens[sym];if(!t)throw new Error('Choose a supported asset.');
        const reserve=t.address==='native'&&!state.useSponsoredSends?gasReserveWei(usesWots(state.activeValidator)):0n;
        return formatUnits(t.balanceWei>reserve?t.balanceWei-reserve:0n,t.decimals);
      },
      quoteBridge(input){return quoridgeRef.current.quote(input);},
      submitBridge(input,onStage){return quoridgeRef.current.submit(input,onStage);},
      listBridgeTransfers(){return quoridgeRef.current.list();},
      refreshBridgeTransfer(hash){return quoridgeRef.current.refresh(hash);},
      async prepareReview(input) {
        requireReady(state);
        const review={...input,scope:reviewScope(state),createdAt:Date.now()};
        if(input.kind==='swap') {
          requireAssetBalances([input.from,input.to],tokens,state);
          const balanceError = swapBalanceError(input.exactAmount, tokens[input.from], input.from);
          if(balanceError)throw Object.assign(new Error(balanceError), {code:'SWAP_BALANCE'});
          const quote=await actions.quoteSwap({fromSym:input.from,toSym:input.to,amountStr:input.exactAmount,slippageBps:Number(input.slippageBps??100)});
          if(!quote)throw new Error('Choose two different assets.');
          const to=tokens[input.to];
          const legs=transferPlan([{to:QWAP.router,sym:input.from,amt:input.exactAmount}],tokens,state.smartAccountAddress);
          const changes=planBalanceChanges(legs,tokens,state,'swap');
          changes.push({sym:input.to,amount:formatUnits(quote.amountOutMin,to.decimals),before:formatUnits(to.balanceWei,to.decimals),after:formatUnits(to.balanceWei+quote.amountOutMin,to.decimals),outgoing:false});
          return {...review,createdAt:quote.quotedAt,quote,changes,quotedOutExact:formatUnits(quote.amountOutWei,to.decimals),quotedMinExact:formatUnits(quote.amountOutMin,to.decimals),amtOut:quote.outNum,to:input.to};
        }
        const rows=input.kind==='batch'?input.recipients:[{to:input.to,sym:input.sym,amt:input.exactAmount}];
        requireAssetBalances(rows.map(row=>row.sym),tokens,state);
        const legs=transferPlan(rows,tokens,state.smartAccountAddress,state.nativeSymbol,input.kind==='batch');
        return {...review,legs,changes:planBalanceChanges(legs,tokens,state)};
      },
      async submitReview(review) {
        const cur=walletRef.current;
        const current={...state,...cur,ready:true,mustCreate:mustCreateFirst(cur)};
        assertReviewCurrent(review,current);
        if(review.kind==='swap')return actions.executeSwap({fromSym:review.from,toSym:review.to,quoteData:review.quote});
        if(review.kind==='batch')return actions.sendBatch({rows:review.recipients});
        return actions.sendTransfer({to:review.to,amount:review.exactAmount,sym:review.sym,sessionKeyAddress:review.sessionKeyAddress||null});
      },
      async enablePasskey() { return walletRef.current.enablePasskeyUnlockAction(); },
      async changePassphrase() { return walletRef.current.changeWotsPassphraseAction(); },
      async resendPending() { return walletRef.current.resendPendingUserOpAction(); },
      async abandonPending() { return walletRef.current.abandonPendingUserOpAction(); },
      listInjectedWallets() {
        return listInjectedWallets();
      },
      persistOwnerWalletMeta(wallet) {
        persistOwnerWalletMeta(wallet);
      },
      lastInjectedWallet() {
        return readOwnerWalletMeta() || readLastInjectedWallet();
      },
      async connectBrowser(target) {
        return walletRef.current.connectBrowser(target);
      },
      async connectWalletConnect() {
        return walletRef.current.connectWalletConnect();
      },
      cancelConnect() {
        return walletRef.current.cancelConnect?.();
      },
      async disconnect() {
        return walletRef.current.disconnect();
      },
      setSponsorSendsEnabled(on) {
        walletRef.current.setSponsorSendsEnabled?.(!!on);
      },
      async topUpPaymaster(amount) {
        return walletRef.current.topUpPaymasterAction(amount);
      },
      async importCustomToken(address) {
        const cur = walletRef.current;
        const saved = await importCustomToken({
          client: getPublicClient(cur.activeChainId),
          chainId: cur.activeChainId,
          address,
          accountAddress: cur.smartAccountAddress,
        });
        setRefreshTick((t) => t + 1);
        return saved;
      },
      removeCustomToken(address) {
        const cur = walletRef.current;
        removeCustomToken(cur.activeChainId, address, cur.smartAccountAddress);
        setRefreshTick((t) => t + 1);
      },
      listCustomTokens() {
        const cur = walletRef.current;
        return listCustomTokens(cur.activeChainId, cur.smartAccountAddress);
      },
      developerManifest(){return accountManifest(walletRef.current);},
      async recheckKeyRecords(){await walletRef.current.refreshV2StateAction();await walletRef.current.refreshWotsBudgetAction();setRefreshTick(t=>t+1);},
      async refreshTokenApprovals(spender){
        const cur=walletRef.current,scope=securityAccountScope(cur),seq=++approvalSequence.current;
        setApprovalSnapshot(previous=>({scope,status:'loading',rows:previous.scope===scope?previous.rows:[],error:''}));
        try{
          const result=await readTokenApprovals({state:cur,client:getPublicClient(cur.activeChainId),tokens:listWalletTokens(cur.activeChainId,cur.smartAccountAddress),spender});
          if(seq===approvalSequence.current&&securityAccountScope(walletRef.current)===scope)setApprovalSnapshot({...result,status:'ready'});
          return result;
        }catch(error){
          if(seq===approvalSequence.current&&securityAccountScope(walletRef.current)===scope)setApprovalSnapshot({scope,status:'error',rows:[],error:humanizeUserError(error).message||error.message});
          throw error;
        }
      },
      async revokeTokenApproval({tokenAddress,spender,scope}){
        const cur=walletRef.current;
        const result=await submitApprovalRevoke({getState:()=>walletRef.current,scope,tokenAddress,spender,revoke:args=>cur.revokeTokenApprovalAction(args),refresh:()=>actions.refreshTokenApprovals()});
        const token=listWalletTokens(cur.activeChainId,cur.smartAccountAddress).find(t=>t.address.toLowerCase()===tokenAddress.toLowerCase());
        saveActivity(cur.address,cur.smartAccountAddress,cur.activeChainId,mergeActivity(loadActivity(cur.address,cur.smartAccountAddress,cur.activeChainId),[{type:'revoke',title:'Revoked '+(token?.symbol||'token')+' approval',txHash:result.txHash,userOpHash:result.userOpHash,tokenAddress,spender,success:true,source:'local',ts:Date.now()}]));
        setRefreshTick(t=>t+1);return result;
      },
      async loadSwitchSpendingKeys(scope){
        const cur=walletRef.current;assertSpendingKeyAction({...cur,sessionKeysSupported:true},scope);
        const result=await getSwitchSpendingKeysSnapshot(cur.smartAccountAddress,cur.activeChainId);
        if(scope!==securityAccountScope(walletRef.current))throw new Error('Your wallet changed. Review spending keys again.');
        return result;
      },
      async refreshSessionKeys(){return walletRef.current.refreshSessionKeysAction();},
      async createSessionKey(policy,scope) {
        const cur = walletRef.current;
        assertSpendingKeyAction(cur,scope);
        const result = await cur.createSessionKeyAction(policy);
        let sessionRefreshFailed=false;
        try { await cur.refreshSessionKeysAction(); } catch { sessionRefreshFailed=true; }
        setRefreshTick((t) => t + 1);
        return {...result,sessionRefreshFailed};
      },
      async revokeSessionKey(keyAddress,scope) {
        assertSpendingKeyAction(walletRef.current,scope);
        const result = await walletRef.current.revokeSessionKeyAction(keyAddress);
        try { await walletRef.current.refreshSessionKeysAction(); } catch { /* Confirmed revocation remains valid. */ }
        setRefreshTick((t) => t + 1);
        return result;
      },
      async clearSessionKeyLocally(keyAddress) {
        const result = await walletRef.current.clearSessionKeyLocallyAction(keyAddress);
        setRefreshTick((t) => t + 1);
        return result;
      },
      async loadMlDsaOwnerRecovery(scope) {
        const cur=walletRef.current;
        if(scope!==securityAccountScope(cur))throw new Error('Your wallet changed. Review this setting again.');
        const result=await getMlDsaOwnerRecovery({accountAddress:cur.smartAccountAddress,chainId:cur.activeChainId});
        if(scope!==securityAccountScope(walletRef.current))throw new Error('Your wallet changed. Review this setting again.');
        return result;
      },
      async setMlDsaOwnerRecovery(enabled,validator,scope) {
        if(scope!==securityAccountScope(walletRef.current))throw new Error('Your wallet changed. Review this setting again.');
        return walletRef.current.setMlDsaOwnerRecoveryAction(enabled,validator);
      },
      async rotateMlDsaKey() { return walletRef.current.rotateMlDsaKeyAction(); },
      async signAccountMessage(message, confirmedPq) {
        return walletRef.current.signAccountMessageAction({
          message,
          confirmedPq,
          expectedMode: walletRef.current.activeValidator,
        });
      },
      async verifyAccountMessage(message, signature) {
        return walletRef.current.verifyAccountMessageAction({ message, signature });
      },
      async generateRecoveryBackup(passphrase) {
        return walletRef.current.generateRecoveryBackupAction(passphrase);
      },
      async selectAccountGeneration(version) { return walletRef.current.selectAccountGenerationAction(version); },
      async clearRecoveryRoot() { return walletRef.current.clearRecoveryRootAction(); },
      async commitRecoveryRoot(recoveryRoot) {
        return walletRef.current.commitRecoveryRootAction(recoveryRoot, walletRef.current.useSponsoredSends);
      },
      async recoverPqRoot(backupDoc, passphrase) {
        return walletRef.current.recoverPqRootAction({ backupDoc, passphrase });
      },
      async previewLegacyMove(destination) {
        const cur=walletRef.current,from=cur.legacyAccountAddress;
        if(!from || !cur.isAccountDeployed)throw new Error('Create the destination account first.');
        const to=getAddress(String(destination).trim().toLowerCase());
        if(to.toLowerCase()===from.toLowerCase())throw new Error('Choose a different destination account.');
        const [balance,reserve]=await Promise.all([getPublicClient(cur.activeChainId).getBalance({address:from}),estimateLegacyRescueGasBuffer(from,cur.activeChainId)]);
        if(balance<=reserve)throw new Error('The previous account needs more QMS to cover the move and network gas.');
        return {from,to,owner:cur.address,chainId:cur.activeChainId,balanceWei:String(balance),reserveWei:String(reserve),amountWei:String(balance-reserve),at:Date.now()};
      },
      async rescueLegacyFunds(destination,plan) {
        const result = await submitReviewedMigration({
          getState:()=>walletRef.current,destination,plan,
          readBalance:(address,chainId)=>getPublicClient(chainId).getBalance({address}),
          submit:to=>walletRef.current.rescueLegacyFundsAction(to),
        });
        setRefreshTick((t) => t + 1);
        return result;
      },
      buildSessionPolicy({ perTx, total, hours, target }) {
        const start = Math.floor(Date.now() / 1000);
        const duration = Math.floor(Number(hours) * 3600);
        return validateSessionPolicy({
          validAfter: start,
          validUntil: start + duration,
          maxPerTx: parseEther(String(perTx || '0')),
          maxTotal: parseEther(String(total || '0')),
          allowedTarget: String(target || '').trim() || ZERO_ADDRESS,
        }, walletRef.current.smartAccountAddress, start);
      },
      async switchToQms() {
        return walletRef.current.switchToQms();
      },
      async depositFromWallet(amount, scope) {
        const cur=walletRef.current;
        return submitOwnerDeposit({state:{...state,...cur,ready:true,mustCreate:mustCreateFirst(cur)},amount,scope,
          depositAction:value=>cur.depositAction(value),refresh:()=>{cur.refetchBalance?.();cur.refetchSmartBalance?.();setRefreshTick(t=>t+1);}});
      },
      newAccountGate(options){newAccountGate(options,{...walletRef.current,isCorrectChain:walletRef.current.isCorrectChain});},
      oldAccountExitPath,
      newestRecordedAccount(){const cur=walletRef.current;return readAccountRecords(cur.address,cur.activeChainId,localStorage).find(r=>r.previous===false)?.address||'';},
      async accountEscapeDetails(accountAddress){
        const cur=walletRef.current,chainId=cur.activeChainId,owner=cur.address,account=accountAddress||cur.smartAccountAddress;
        if(!cur.isConnected||!account)throw Error('Connect your old account first.');
        const {client,addrs}=await accountCtx(account,chainId),validator=await getActiveValidator(account,chainId),activeValidator=detectValidatorMode(validator,addrs);
        if(!['ecdsa','pq','hybrid','mldsa','hybrid-mldsa'].includes(activeValidator))throw Error('Could not read this account protection. Retry before starting a new account.');
        const [native,rows,recovery]=await Promise.all([client.getBalance({address:account}),Promise.all(listWalletTokens(chainId,account).filter(t=>t.address!=='native').map(async t=>({...t,balance:await client.readContract({address:t.address,abi:[{type:'function',name:'balanceOf',stateMutability:'view',inputs:[{name:'account',type:'address'}],outputs:[{name:'',type:'uint256'}]}],functionName:'balanceOf',args:[account]})}))),getRecoveryStateOnChain(account,chainId,usesWots(activeValidator)?validator:undefined,{includeLeaves:false})]);
        if(walletRef.current.address!==owner||walletRef.current.activeChainId!==chainId)throw Error('Wallet changed. Open the account again.');
        return {address:account,protocolVersion:addrs.protocolVersion||3,activeValidator,recoveryState:{...recovery.state,supported:recovery.supported},balances:[{sym:'QMS',exact:formatUnits(native,18)},...rows.filter(row=>row.address!=='native').map(row=>({sym:row.symbol,exact:formatUnits(BigInt(row.balance),row.decimals)}))]};
      },
      async listPreviousAccounts(){
        const cur=walletRef.current,owner=cur.address,chainId=cur.activeChainId;if(!owner)return [];
        const suites=[getContractAddresses(chainId),...getPreviousGenerations(chainId).filter(g=>g.operational)],rows=[];
        for(const suite of suites){const found=await discoverFactoryAccountRecords({client:getPublicClient(chainId),factory:suite.accountFactory,hashBasedValidator:suite.hashBasedValidator,owner,chainId,fromBlock:BigInt(suite.hashBasedValidatorDeployBlock||0)});rows.push(...found.map(row=>({...row,protocolVersion:suite.protocolVersion||(suite.accountFactory.toLowerCase()===getContractAddresses(chainId).accountFactory.toLowerCase()?3:2)})));}
        if(walletRef.current.address!==owner||walletRef.current.activeChainId!==chainId)throw Error('Wallet changed. Open your accounts again.');
        const merged=keepAccountRecords(owner,chainId,rows,localStorage);return Promise.all(previousAccountRecords(merged,cur.smartAccountAddress).map(async row=>({...row,qmsBalance:formatUnits(await getPublicClient(chainId).getBalance({address:row.address}),18)})));
      },
      async selectPreviousAccount(target){return walletRef.current.selectRecordedAccountAction(target);},
      async restorePreviousAccount(target){const cur=walletRef.current,owner=cur.address,chainId=cur.activeChainId;const records=readAccountRecords(owner,chainId,localStorage);if(!records.some(r=>r.address.toLowerCase()===target.toLowerCase()))throw Error('Open the Previous accounts list first.');const result=await cur.restoreWotsKeyAction(target);setRefreshTick(t=>t+1);return result;},
      async deployAccount(opts) {
        const res = await walletRef.current.deployAccountAction(opts?.protection || 'ecdsa', null, opts || {});
        setRefreshTick((t) => t + 1);
        return res;
      },
      async sendTransfer({ to, amount, sym, sessionKeyAddress = null }) {
        const cur = walletRef.current;
        const meta = tokens[sym];
        if (!meta) throw new Error('Choose a supported asset.');
        parseTokenAmount(amount, meta.decimals);
        const isErc20 = meta.address !== 'native';
        if (sessionKeyAddress && isErc20) throw new Error('Session keys support native transfers only.');
        const res = await cur.sendTransferAction({
          recipient: getAddress(to.trim().toLowerCase()),
          amount: String(amount),
          usePaymaster: cur.useSponsoredSends,
          tokenAddress: isErc20 ? meta.address : null,
          tokenDecimals: meta.decimals,
          tokenSymbol: meta.sym,
          sessionKeyAddress: sessionKeyAddress || null,
        });
        setRefreshTick((t) => t + 1);
        return res;
      },
      async sendBatch({ rows }) {
        const cur = walletRef.current;
        const norm = transferPlan(rows, tokens, cur.smartAccountAddress, cur.nativeSymbol || 'QMS', true);
        const res = await cur.sendBatchTransferAction({
          rows: norm,
          usePaymaster: cur.useSponsoredSends,
        });
        setRefreshTick((t) => t + 1);
        return res;
      },
      hashEip1271Message(message) {
        return hashEip1271Message(message);
      },
      async quoteSwap({ fromSym, toSym, amountStr, slippageBps = 100 }) {
        const cur = walletRef.current;
        if (!isQwapSupportedChain(cur.activeChainId)) {
          throw new Error('Swaps are available on QMS Testnet only.');
        }
        const fromMeta = tokens[fromSym];
        const toMeta = tokens[toSym];
        if (!fromMeta || !toMeta || fromSym === toSym) return null;
        const amountInWei = parseTokenAmount(amountStr, fromMeta.decimals);
        if (amountInWei <= 0n) return null;
        const client = getPublicClient(cur.activeChainId);
        const tokenList = Object.values(tokens)
          .filter((m) => m.address !== 'native')
          .map((m) => ({ address: m.address, decimals: m.decimals, symbol: m.sym, name: m.name }));
        const quotedFor = reviewScope({
          ...state,
          address: cur.address,
          smartAccountAddress: cur.smartAccountAddress,
          activeChainId: cur.activeChainId,
          activeValidator: cur.activeValidator,
          useSponsoredSends: cur.useSponsoredSends,
        });
        const data = await quoteQwapSwap({
          client,
          chainId: cur.activeChainId,
          tokenIn: fromMeta.address,
          tokenOut: toMeta.address,
          amountInWei,
          slippageBps,
          tokens: tokenList,
        });
        const later = walletRef.current;
        const laterScope = reviewScope({
          ...state,
          address: later.address,
          smartAccountAddress: later.smartAccountAddress,
          activeChainId: later.activeChainId,
          activeValidator: later.activeValidator,
          useSponsoredSends: later.useSponsoredSends,
        });
        if (laterScope !== quotedFor) throw new Error('Quote expired or wallet changed. Review the swap again.');
        let allowance = 0n;
        if (fromMeta.address !== 'native' && data.mode === 'swap' && cur.smartAccountAddress) {
          try {
            allowance = await client.readContract({
              address: fromMeta.address,
              abi: QWAP_APPROVAL_ABI,
              functionName: 'allowance',
              args: [cur.smartAccountAddress, QWAP.router],
            });
          } catch {
            allowance = 0n;
          }
        }
        const afterAllow = walletRef.current;
        if (reviewScope({
          ...state,
          address: afterAllow.address,
          smartAccountAddress: afterAllow.smartAccountAddress,
          activeChainId: afterAllow.activeChainId,
          activeValidator: afterAllow.activeValidator,
          useSponsoredSends: afterAllow.useSponsoredSends,
        }) !== quotedFor) throw new Error('Quote expired or wallet changed. Review the swap again.');
        return {
          ...data,
          allowance,
          scope: quotedFor,
          outNum: Number(formatUnits(data.amountOutWei, toMeta.decimals)),
          minOutNum: Number(formatUnits(data.amountOutMin, toMeta.decimals)),
        };
      },
      async executeSwap({ fromSym, toSym, quoteData }) {
        const cur = walletRef.current;
        const fromMeta = tokens[fromSym];
        const toMeta = tokens[toSym];
        if (!fromMeta || !toMeta) throw new Error('Choose two different assets.');
        if (!quoteData || quoteData.scope !== reviewScope({...state, address:cur.address, smartAccountAddress:cur.smartAccountAddress, activeChainId:cur.activeChainId, activeValidator:cur.activeValidator,useSponsoredSends:cur.useSponsoredSends}) || Date.now() - quoteData.quotedAt > (['wrap','unwrap'].includes(quoteData.mode)?120000:30000)) throw new Error('Quote expired or wallet changed. Review the swap again.');
        const calls = buildQwapSwapCalls({
          smartAccountAddress: cur.smartAccountAddress,
          tokenIn: fromMeta.address,
          tokenOut: toMeta.address,
          amountInWei: quoteData.amountInWei,
          amountOutMin: quoteData.amountOutMin,
          path: quoteData.path,
          currentAllowance: quoteData.allowance ?? 0n,
          chainId: cur.activeChainId,
        });
        const res = await cur.executeAccountCallsAction({ calls, usePaymaster:cur.useSponsoredSends });
        const receipt=res.receipt||(res.txHash?await getPublicClient(cur.activeChainId).getTransactionReceipt({hash:res.txHash}).catch(()=>null):null);
        const amountOut=['wrap','unwrap'].includes(quoteData.mode)?formatUnits(quoteData.amountInWei,toMeta.decimals):toMeta.address==='native'?readQwapSwapReceived(receipt?.logs,{account:cur.smartAccountAddress,outputToken:'native',decimals:toMeta.decimals})?.amountOut:actualSwapReceived(receipt,toMeta.address,cur.smartAccountAddress,toMeta.decimals);
        setRefreshTick((t) => t + 1);
        return {...res,activity:amountOut!=null?{...res.activity,amountOut,amountOutExact:true}:res.activity};
      },
      canFundValidatorSwitch() { const cur=walletRef.current; return (cur.smartAccountBalanceWei ?? 0n) >= gasReserveWei(usesWots(cur.activeValidator)); },
      async switchValidator(scheme) {
        const cur = walletRef.current;
        if (usesWots(scheme) && (cur.smartAccountBalanceWei ?? 0n) < gasReserveWei(usesWots(cur.activeValidator))) throw new Error('Add QMS to your smart account first. Receive QMS before proposing protection.');
        const res = await walletRef.current.switchValidatorAction(scheme, walletRef.current.useSponsoredSends);
        setRefreshTick((t) => t + 1);
        return res;
      },
      async executePendingSwitch() {
        const res = await walletRef.current.executeValidatorSwitchAction(walletRef.current.useSponsoredSends);
        setRefreshTick((t) => t + 1);
        return res;
      },
      async cancelPendingSwitch() {
        const res = await walletRef.current.cancelValidatorSwitchAction(walletRef.current.useSponsoredSends);
        setRefreshTick((t) => t + 1);
        return res;
      },
      async reseedKeys() {
        const res = await walletRef.current.reseedKeyAction();
        setRefreshTick((t) => t + 1);
        return res;
      },
      async downloadBackup() {
        return walletRef.current.backupWotsKeyAction();
      },
      async restoreBackup() {
        return walletRef.current.restoreWotsKeyAction();
      },
      listContacts(){const cur=walletRef.current;return listContacts(cur.smartAccountAddress||cur.address).map(c=>({...c,addr:c.address}));},
      renameContact(id,name,expectedAccount){
        const cur=walletRef.current,scope=cur.smartAccountAddress||cur.address;
        if(!cur.isConnected||!scope||expectedAccount&&expectedAccount.toLowerCase()!==scope.toLowerCase())throw new Error('Wallet changed. Open your contacts again.');
        const result=renameContact(id,name,scope);setRefreshTick(t=>t+1);return result;
      },
      addContact({ name, address, expectedAccount }) {
        const cur = walletRef.current;
        const scope = cur.smartAccountAddress || cur.address;
        if (!cur.isConnected||!scope||expectedAccount&&expectedAccount.toLowerCase()!==scope.toLowerCase()) throw new Error('Connect the same wallet to save contacts.');
        const res = addContact({ name, address }, scope);
        setRefreshTick((t) => t + 1);
        return res;
      },
      deleteContact(id,expectedAccount) {
        const cur = walletRef.current;
        const scope = cur.smartAccountAddress || cur.address;
        if (!cur.isConnected||!scope||expectedAccount&&expectedAccount.toLowerCase()!==scope.toLowerCase()) throw new Error('Wallet changed. Open your contacts again.');
        deleteContact(id, scope);
        setRefreshTick((t) => t + 1);
      },
      async makeQrDataUrl(addr) {
        const mod = await import('qrcode');
        const QR = mod?.default && typeof mod.default.toDataURL === 'function' ? mod.default : mod;
        return QR.toDataURL(getAddress(addr.toLowerCase()), {
          margin: 1,
          width: 240,
          errorCorrectionLevel: 'M',
          color: { dark: '#171717', light: '#ffffff' },
        });
      },
      getExplorerTxUrl(hash) {
        return getExplorerTxUrl(hash, walletRef.current.activeChainId);
      },
      getExplorerAddressUrl(addr) {
        return getExplorerAddressUrl(addr, walletRef.current.activeChainId);
      },
      humanizeError(err) {
        if(err?.code === 'SWAP_BALANCE')return err.message;
        const info = humanizeUserError(err);
        return [info?.message, info?.next].filter(Boolean).join(' ') || err?.shortMessage || err?.message || 'Transaction failed.';
      },
    };

    window.__QS_BRIDGE__ = {
      state,
      actions,
      helpers: {
        accountLookupIdentity, accountFoundToast, sidebarFooterStatus, pendingTransferPreview,
        assetBalanceView, priceChange, chartPaths, formatChartPrice, portionOfAmount,
        validateSpendingKeyForm,
        spendingKeySummary,
        walletStage,
        activityMatchesFilter,
        gasPaymasterDisplay,
        formatDappQms:value=>formatCompactTokenAmount(formatUnits(value,18),6),
        dappBalancePreview:value=>{const balance=walletRef.current.smartAccountBalanceWei??0n;return 'QMS balance: '+formatCompactTokenAmount(formatUnits(balance,18),6)+' -> '+formatCompactTokenAmount(formatUnits(balance-value,18),6)+' before network fees.';},
        homeAssetCaption,
        accountLookupCanRetry,
        securityEngines: SECURITY_ENGINES,
        securityAccountScope,
        spendingKeysView,
        securityProtectionAction,
        activityEmptyState,
        securitySetupState,
        homeFundsHint,
        homeNoticeBanners,
        liveWalletIdentity,
        liveViewStructureKey,
        liveQuietDisplayKey,
        liveSecurityDisplayKey,
        spendingKeysForSend,
        ownerDepositPlan,
        maximumOwnerDeposit,
        swapBalanceError,
        shouldShowV3UpgradeNotice,markV3UpgradeNoticeSeen,
      shouldShowWelcomeIntro: (s) => shouldShowWelcomeIntro(s, typeof localStorage !== 'undefined' ? localStorage : null),
        markWelcomeIntroSeen: (addr) => markWelcomeIntroSeen(addr, typeof localStorage !== 'undefined' ? localStorage : null),
        persistOwnerWalletMeta: (wallet) => persistOwnerWalletMeta(wallet),
        readOwnerWalletMeta: () => readOwnerWalletMeta() || readLastInjectedWallet(),
      },
    };
    window.dispatchEvent(new CustomEvent('qs:bridge-update', { detail: state }));
  }, [
    wallet,
    tokenBalances,
    tokenError,
    tokenBalancesLoading,
    usdPrices,
    refreshTick,
    activityFetch,
    approvalSnapshot,
  ]);

  return null;
}

const mountEl = document.getElementById('qs-wallet-bridge');
if (mountEl) {
  ReactDOM.createRoot(mountEl).render(
    <React.StrictMode>
      <WagmiProvider config={config}>
        <QueryClientProvider client={queryClient}>
          <WalletProvider>
            <WalletBridge />
          </WalletProvider>
        </QueryClientProvider>
      </WagmiProvider>
    </React.StrictMode>
  );
}
