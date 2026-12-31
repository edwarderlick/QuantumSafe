import {formatCompactTokenAmount} from './formatCompactAmount.js';
import { formatUnits } from 'viem';
import { normalizeBatchRow, normalizeBatchRows, aggregateBatchTotals, validateBatchBalances } from './batchTransfer.js';
import { gasReserveWei, parseTokenAmount } from './tokens.js';
import { usesWots } from './hybridValidator.js';

export function welcomeIntroKey(address) {
  return `quantumsafe_intro_seen_${String(address || '').toLowerCase()}`;
}

export function shouldShowWelcomeIntro(state, storage) {
  if (!state?.isConnected || !state.address) return false;
  if (state.isCorrectChain === false) return false;
  if (state.isAccountStateLoading || state.accountLookupError) return false;
  if (state.isAccountDeployed && !state.mustCreate) return false;
  if (!(state.mustCreate || !state.isAccountDeployed)) return false;
  try {
    return storage?.getItem?.(welcomeIntroKey(state.address)) !== '1';
  } catch {
    return true;
  }
}

export function markWelcomeIntroSeen(address, storage) {
  if (!address || !storage?.setItem) return;
  try {
    storage.setItem(welcomeIntroKey(address), '1');
  } catch {
    /* quota / private mode */
  }
}

export function accountLookupCanRetry(state) {
  return !!(state?.accountLookupError || state?.accountLookupSlow);
}
export function homeAssetCaption(state, count = 0) {
  const stage = walletStage(state);
  if (stage === 'connect') return 'QMS Testnet balances after you connect';
  if (stage === 'loading') return 'Checking QMS Testnet...';
  if (stage !== 'ready') return 'QMS Testnet balances';
  return state?.tokenBalancesLoading ? 'Refreshing token balances...' : state?.tokenError ? 'Last-known balances - refresh needed' : count + ' assets · QMS Testnet';
}
export function walletStage(state) {
  if (!state?.ready) return 'loading';
  if (!state.isConnected) return 'connect';
  if (!state.isCorrectChain) return 'network';
  const knownAccount = state.isAccountDeployed === true && !!state.smartAccountAddress;
  if (!knownAccount && (state.isAccountStateLoading || state.accountLookupError)) return 'loading';
  if (state.mustCreate || !state.isAccountDeployed) return 'create';
  return 'ready';
}
export function requireReady(state) {
  const stage = walletStage(state);
  if (stage !== 'ready') throw new Error({loading:'Wait for your account to finish loading.',connect:'Connect your owner wallet first.',network:'Switch your wallet to QMS Testnet first.',create:'Create your smart account first.'}[stage]);
  if (state.accountVerificationPending || state.accountLookupError) throw new Error('Wait for your account verification to finish, then try again.');
  if (state.pendingUserOp) throw new Error('A previous transaction is still pending. Resolve it in Security before sending again.');
}
export function reviewScope(state) {
  return [state.activeChainId, state.address?.toLowerCase(), state.smartAccountAddress?.toLowerCase(), state.activeValidator, !!state.useSponsoredSends].join(':');
}
export function assertReviewCurrent(review, state, now = Date.now()) {
  requireReady(state);
  if (!review || review.scope !== reviewScope(state)) throw new Error('Your wallet, network, or protection changed. Review this transaction again.');
  if (now - review.createdAt > (review.kind === 'swap' && !['wrap','unwrap'].includes(review.quote?.mode || review.quoteData?.mode || review.mode) ? 30000 : 120000)) throw new Error('This review has expired. Review again for current balances and pricing.');
}
export function uniqueTokenSymbol(symbol, address, taken) {
  const base = String(symbol || 'TOKEN');
  if (!taken.has(base.toUpperCase())) {
    taken.add(base.toUpperCase());
    return base;
  }
  const tagged = `${base}-${String(address || '').replace(/^0x/i, '').slice(0, 4)}`;
  taken.add(tagged.toUpperCase());
  return tagged;
}

export function spendingKeysForSend(sessionKeys, { now, isNative = true } = {}) {
  const nowTs = now ?? Math.floor(Date.now() / 1000);
  const keys = (sessionKeys || []).filter((key) => (
    key?.active
    && key.hasPrivateKey
    && !key.readError
    && Number.isSafeInteger(Number(key.validAfter))
    && Number.isSafeInteger(Number(key.validUntil))
    && Number(key.validUntil) > Number(key.validAfter)
    && nowTs >= Number(key.validAfter)
    && nowTs <= Number(key.validUntil)
  ));
  return { keys: isNative ? keys : [], primaryOnly: !isNative };
}

export function mergeLiveTokenTable(existing, liveTokens) {
  const next = { ...(existing || {}) };
  for (const key of Object.keys(next)) {
    if (!liveTokens || !(key in liveTokens)) delete next[key];
  }
  for (const [key, token] of Object.entries(liveTokens || {})) {
    next[key] = {
      ...(next[key] || {}),
      ...token,
      cls: token.cls || next[key]?.cls || 'custom',
      dec: token.dec ?? next[key]?.dec ?? 4,
    };
  }
  return next;
}

export function transferPlan(rows, tokens, account, nativeSymbol = 'QMS', batch = false) {
  const inputs = rows.map(row => {
    const token = tokens[row.sym];
    if (!token) throw new Error('Choose a supported asset.');
    return {recipient:row.to, amount:String(row.amt), assetId:token.address};
  });
  const options = {tokens:Object.values(tokens).map(t=>({...t,symbol:t.sym||t.symbol})), accountAddress:account, nativeSymbol};
  return batch ? normalizeBatchRows(inputs, options) : [normalizeBatchRow(inputs[0], options)];
}
export function planBalanceChanges(legs, tokens, state, kind = 'batch') {
  const balances = Object.fromEntries(Object.values(tokens).filter(t=>t.address !== 'native').map(t=>[t.address.toLowerCase(),t.balanceWei]));
  try {
    validateBatchBalances(legs, {nativeBalance:tokens.QMS.balanceWei, tokenBalances:balances, gasReserve:gasReserveWei(usesWots(state.activeValidator)), sponsored:state.useSponsoredSends});
  } catch (error) {
    if(kind !== 'swap') throw error;
    const shortage = aggregateBatchTotals(legs).find(total => total.amountWei > BigInt(total.tokenAddress ? balances[total.tokenAddress.toLowerCase()] ?? 0n : tokens.QMS.balanceWei));
    throw Object.assign(new Error(shortage ? 'Not enough '+shortage.symbol+' balance' : 'Leave some QMS for swap network fees.'), {code:'SWAP_BALANCE'});
  }
  return aggregateBatchTotals(legs).map(total=>{
    const token=Object.values(tokens).find(t=>t.address.toLowerCase()===total.assetId.toLowerCase());
    return {sym:token.sym, amount:total.amount, before:formatUnits(token.balanceWei,token.decimals), after:formatUnits(token.balanceWei-total.amountWei,token.decimals), outgoing:true};
  });
}
export const SECURITY_ACTIVITY_TYPES=['deploy','switch','reseed','recovery','session','approval','revoke'];
export function activityMatchesFilter(item,filter='all'){
  if(filter==='all')return true;
  const kind=item?.raw?.type||item?.type;
  if(filter==='userops')return !!(item?.userOpHash||item?.raw?.userOpHash);
  if(filter==='security')return SECURITY_ACTIVITY_TYPES.includes(kind)||kind==='security';
  return item?.type===filter||(kind&&activityKind(kind)===filter);
}
export function gasPaymasterDisplay(state={}){
  const sponsored=!!state.isPaymasterSponsored&&state.sponsorSendsEnabled!==false;
  const raw=String(state.paymasterDeposit??'').trim().replace(/\s+QMS$/i,'');
  const deposit=/^\d+(?:\.\d+)?$/.test(raw)?formatCompactTokenAmount(raw,6)+' QMS':'Not available';
  return {status:sponsored?(state.paymasterPolicy?.allowlisted?'Sponsored (allowlisted)':'Sponsored (eligible)'):'Paid from your smart account',deposit};
}
export function activityKind(type) {
  return ({deposit:'recv',receive:'recv',send:'send',batch:'batch',swap:'swap',wrap:'swap',unwrap:'swap',bridge:'bridge'})[type] || 'security';
}

// Balances belong to an account on one chain; a refresh must not flash zeroes.
export function balanceScope(chainId, account) {
  return [Number(chainId),String(account || '').toLowerCase()].join(':');
}
export function startBalanceRefresh(previous, scope) {
  return {scope,status:'loading',items:previous?.scope===scope?previous.items:{},error:''};
}
export function failBalanceRefresh(previous, scope) {
  return {scope,status:'error',items:previous?.scope===scope?previous.items:{},error:'Token balances could not be loaded. Refresh before sending tokens.'};
}
export function requireAssetBalances(symbols, tokens, state) {
  if(!symbols.some(sym=>tokens[sym]?.address!=='native'))return;
  if(state.tokenBalancesLoading)throw new Error('Token balances are refreshing. Wait a moment, then review again.');
  if(state.tokenError)throw new Error(state.tokenError);
}

export function liveWalletIdentity(state, mode = 'live') {
  return [mode, Number(state?.activeChainId || 0), Number(state?.walletChainId || 0), String(state?.address || '').toLowerCase(), String(state?.smartAccountAddress || '').toLowerCase(), !!state?.isConnected].join(':');
}

export function liveViewStructureKey(state, mode = 'live') {
  const tokens = state?.tokens || {};
  const keys = Object.keys(tokens).sort().map((k) => `${k}:${String(tokens[k]?.address || '').toLowerCase()}`).join(',');
  return [liveWalletIdentity(state, mode), walletStage(state),!!state?.accountGenerationLoading,!!state?.validatorLoading,!!state?.keyDataLoading,state?.protocolVersion||'',keys, !!state?.isAccountDeployed, !!state?.mustCreate, !!state?.isCorrectChain].join('|');
}

export function liveSecurityDisplayKey(state) {
  const pending = state?.pendingValidatorSwitch;
  return [
    walletStage(state),
    String(state?.protocolVersion || ''),String(state?.keysPerBatch || ''),
    String(state?.activeValidator || ''),
    String(state?.validatorLabel || ''),
    String(pending?.targetScheme || pending?.target || ''),
    String(pending?.executeAfter || ''),
    !!state?.isPq,
    !!state?.accountLookupSlow,
    String(state?.accountLookupError || ''),
    !!state?.accountVerificationPending,
    state?.tokenApprovalsStatus||'',state?.tokenApprovalsError||'',
    (state?.tokenApprovals||[]).map(row=>[row.token?.address,row.spender,row.allowanceWei].join(':')).join(','),
    !!state?.sessionKeysSupported,
    (state?.sessionKeys||[]).map(key=>[key.keyAddress,key.active,key.readError,key.validAfter,key.validUntil,key.maxPerTx,key.maxTotal,key.spent,key.hasPrivateKey].map(String).join(':')).join(','),
    JSON.stringify(state?.recoveryState||{},(_key,value)=>typeof value==='bigint'?String(value):value),
    String(state?.pendingUserOp?.action||''),
    String(state?.pendingUserOp?.userOpHash||state?.pendingUserOp?.userOp?.callData||'').slice(0,80),
  ].join('|');
}

export function liveQuietDisplayKey(state) {
  const tokens = state?.tokens || {};
  const tokenPart = Object.keys(tokens).sort().map((k) => {
    const t = tokens[k] || {};
    return [k, String(t.balanceWei ?? t.bal ?? ''), Number(t.price) || 0, t.decimals ?? 18].join('=');
  }).join('|');
  // A pending receipt can become confirmed without changing its transaction ID.
  const act = JSON.stringify(state?.activity || [], (_key, value) => typeof value === 'bigint' ? String(value) : value);
  const pending = state?.pendingUserOp?.userOpHash || state?.pendingUserOp?.hash || '';
  return [
    tokenPart,
    act,
    Number(state?.signaturesLeft ?? 0),
    String(state?.ownerBalance || ''),
    String(state?.tokenError || ''),
    !!state?.tokenBalancesLoading,
    !!state?.accountLookupSlow,
    String(state?.accountLookupError || ''),
    !!state?.activitySyncing,
    String(state?.activityError || ''),
    String(state?.validatorLabel || ''),
    !!state?.needsMigration,
    pending,
    !!state?.hasLocalEncryptedWots,
    !!state?.isPaymasterSponsored,
    state?.sponsorSendsEnabled !== false,
    String(state?.paymasterDeposit??''),
    String(state?.activeKeyEpoch??''),
    !!state?.isLastKeyReserved,
    JSON.stringify(state?.contacts||[]),
  ].join('::');
}

export function shouldRemountLiveView(prevStructure, nextStructure) {
  return String(prevStructure || '') !== String(nextStructure || '');
}

export function activityEmptyState({ stage, filter = 'all', syncing = false, error = '', accountLookupError = '', accountLookupSlow = false } = {}) {
  if (stage === 'loading') {
    return { title: 'Looking up your account', body: 'Checking QMS Testnet for this owner wallet. Activity appears after the account is found.', cta: accountLookupCanRetry({accountLookupError,accountLookupSlow}) ? 'Retry' : '', action: 'lookup' };
  }
  if (stage === 'connect') {
    return { title: 'Connect to see activity', body: 'Connect the owner wallet for your QuantumSafe account to load sends, swaps, and receives from QMS Testnet.', cta: 'Connect wallet', action: 'onboard' };
  }
  if (stage === 'network') {
    return { title: 'Switch to QMS Testnet', body: 'Activity is loaded from chain 19480. Switch networks, then this list can sync.', cta: 'Switch network', action: 'onboard' };
  }
  if (stage === 'create') {
    return { title: 'Create your smart account', body: 'There is no deployed account for this owner yet. Create it, then sends and receives will show here.', cta: 'Create account', action: 'onboard' };
  }
  if (syncing) {
    return { title: 'Syncing activity', body: 'Reading UserOps and transfers from QMS Testnet. This can take a few seconds.', cta: '', action: 'none' };
  }
  if (error) {
    return { title: 'Activity could not load', body: error, cta: 'Try again', action: 'sync' };
  }
  if (filter && filter !== 'all') {
    return { title: 'Nothing in this filter', body: 'There are no matching transactions. Show all history, or make a transfer.', cta: 'Show all', action: 'filter-all' };
  }
  return { title: 'No transactions yet', body: 'Get testnet QMS from the faucet, then receive it at your smart account. Your first send, swap, or receive will appear here.', cta: 'Receive tokens', action: 'receive' };
}

export function securitySetupState(stage, state = {}) {
  if (stage === 'ready') return null;
  return {
    loading: { title: 'Finding your account', body: 'Wait for the account check to finish before changing protection or downloading a backup.', cta: accountLookupCanRetry(state) ? 'Retry' : '' },
    connect: { title: 'Connect before you choose protection', body: 'Connect your owner wallet, then create a smart account. After that you can choose ECDSA, W-OTS+, or Hybrid and download a backup.', cta: 'Connect wallet' },
    network: { title: 'Switch to QMS Testnet first', body: 'Protection and backups belong to your QMS Testnet account. Switch networks, then return here.', cta: 'Switch network' },
    create: { title: 'Create an account first', body: 'Your owner wallet is connected. Create the smart account, then you can choose a signing engine and save an encrypted backup.', cta: 'Create account' },
  }[stage] || { title: 'Finish setup first', body: 'Connect and create an account before using Security.', cta: 'Continue setup' };
}

export function homeFundsHint({ stage, nativeBalance = 0, tokenError = '', tokenLoading = false } = {}) {
  if (stage !== 'ready') return null;
  if (tokenLoading) return { title: 'Refreshing balances', body: 'Token amounts on QMS Testnet are updating.', cta: '', action: '' };
  if (tokenError) return { title: 'Balances need a refresh', body: tokenError, cta: 'Refresh balances', action: 'refresh' };
  if (!(Number(nativeBalance) > 0)) {
    return {
      title: 'Get testnet QMS',
      body: 'Claim test QMS from the faucet, then receive it here. You need QMS to send, swap, or pay gas.',
      cta: 'Open faucet',
      action: 'faucet',
      secondary: 'Receive address',
      secondaryAction: 'receive',
    };
  }
  return null;
}

function noticeAmount(value, symbol = 'QMS') {
  if (value == null || value === '') return '';
  if (typeof value === 'bigint') {
    const whole = value / 1000000000000000000n;
    const frac = (value % 1000000000000000000n).toString().padStart(18, '0').replace(/0+$/, '').slice(0, 4);
    return `${whole}${frac ? `.${frac}` : ''} ${symbol}`.trim();
  }
  const text = String(value).trim();
  if (!text) return '';
  return /\s/.test(text) ? text : `${text} ${symbol}`;
}

export function legacyFundsSummary({
  legacyAccountBalance,
  legacyAccounts,
  nativeSymbol = 'QMS',
  extraTokens = [],
} = {}) {
  let amount = noticeAmount(legacyAccountBalance, nativeSymbol);
  if (!amount && legacyAccounts?.[0]?.balance != null) {
    amount = noticeAmount(legacyAccounts[0].balance, nativeSymbol);
  }
  const extras = (extraTokens || []).map((token) => {
    if (!token) return '';
    if (typeof token === 'string') return token;
    return noticeAmount(token.amount ?? token.balance, token.symbol || nativeSymbol);
  }).filter(Boolean);
  return [amount, ...extras].filter(Boolean).join(' · ');
}

export function homeNoticeBanners(state = {}) {
  const stage = walletStage(state);
  const banners = [];
  if (stage === 'loading') {
    banners.push({
      id: 'loading',
      tone: 'info',
      icon: 'clock',
      title: 'Finding your account',
      body: state.accountLookupError || state.lastError || 'Checking QMS Testnet for this owner wallet.',
      cta: accountLookupCanRetry(state) ? 'Retry' : '',
      action: 'lookup',
    });
  } else if (stage === 'connect') {
    banners.push({
      id: 'connect',
      tone: 'info',
      icon: 'shield',
      title: 'Connect your wallet',
      body: 'Start here. Connect MetaMask, Rabby, or WalletConnect, then create your smart account.',
      cta: 'Connect wallet',
      action: 'onboard',
    });
  } else if (stage === 'network') {
    const chainName = state.walletChainName || 'another network';
    banners.push({
      id: 'network',
      tone: 'warn',
      icon: 'swap',
      title: 'Switch to QMS Testnet',
      body: `This wallet is on ${chainName}. Switch networks to use your account.`,
      cta: 'Switch network',
      action: 'onboard',
    });
  } else if (stage === 'create') {
    banners.push({
      id: 'create',
      tone: 'info',
      icon: 'key',
      title: 'Create your account',
      body: 'One confirmation in your wallet deploys the account. After that you can add funds and send or swap.',
      cta: 'Create account',
      action: 'onboard',
    });
  }
  if (stage === 'ready' && state.accountLookupError) {
    banners.push({id:'account-sync',tone:'warn',icon:'clock',title:'Account sync paused',
      body:'Your account is still here. Retry to verify its latest status before signing.',cta:'Retry',action:'lookup'});
  }
  if (state.pendingUserOp) {
    banners.push({
      id: 'pending',
      tone: 'warn',
      icon: 'clock',
      title: 'Transaction pending',
      body: 'Check its status before sending again.',
      cta: 'Open Security',
      action: 'security',
    });
  }
  if (state.needsMigration && state.legacyAccountAddress) {
    const funds = legacyFundsSummary(state);
    banners.push({
      id: 'migrate',
      tone: 'warn',
      icon: 'recv',
      title: 'Funds on a previous account',
      body: funds
        ? `${funds} can be moved to this account.`
        : 'Tokens on a previous account can be moved here.',
      cta: 'Move funds',
      action: 'migrate',
    });
  }
  if (stage === 'ready' && state.isPq && state.wotsLedgerDamaged) {
    banners.push({
      id: 'ledger',
      tone: 'warn',
      icon: 'key',
      title: 'Signing record needs attention',
      body: 'Open Security before you sign another transfer.',
      cta: 'Open Security',
      action: 'security',
    });
  } else if (stage === 'ready' && state.isPq && !state.hasLocalEncryptedWots) {
    banners.push({
      id: 'backup',
      tone: 'warn',
      icon: 'shield',
      title: 'Restore your backup',
      body: 'This browser does not have your encrypted signing-key vault.',
      cta: 'Restore backup',
      action: 'restore',
    });
  }
  if (stage === 'ready' && state.isPq && !state.keyDataLoading && !state.validatorLoading && !state.accountGenerationLoading && state.signaturesLeft != null && Number.isFinite(Number(state.signaturesLeft)) && (state.isLastKeyReserved || Number(state.signaturesLeft) <= 3)) {
    banners.push({
      id: 'reseed',
      tone: 'warn',
      icon: 'key',
      title: 'Refresh signing keys',
      body: state.isLastKeyReserved ? 'Your final key is reserved for rotation. Refresh your batch before sending again.' : String(Math.max(0,Number(state.signaturesLeft)||0))+' signing keys left. Refresh your batch before they run out.',
      cta: 'Refresh signing keys',
      action: 'reseed',
    });
  }
  const fundsHint = homeFundsHint({
    stage,
    nativeBalance: state.tokens?.QMS?.bal ?? state.nativeBalance,
    tokenError: state.tokenError,
    tokenLoading: state.tokenBalancesLoading,
  });
  if (fundsHint?.action === 'faucet' || fundsHint?.action === 'receive') {
    banners.push({
      id: 'faucet',
      tone: 'info',
      icon: 'recv',
      ...fundsHint,
      ...((state.ownerBalanceWei != null ? BigInt(state.ownerBalanceWei)>0n : Number(state.ownerBalanceRaw)>0) ? {tertiary:'Deposit from wallet',tertiaryAction:'deposit'} : {}),
    });
  }
  if (state.tokenError) {
    banners.push({
      id: 'balances',
      tone: 'warn',
      icon: 'clock',
      title: 'Balances need a refresh',
      body: String(state.tokenError),
      cta: 'Refresh balances',
      action: 'refresh',
    });
  }
  return banners;
}


export function validatorEngineLabel(engine) { return ({pq:'W-OTS+',hybrid:'Hybrid',ecdsa:'ECDSA'})[engine] || 'Validator'; }

export function swapBalanceError(amount, token, symbol) {
  if(!String(amount ?? '').trim() || Number(amount) === 0) return '';
  if(!token) return 'Token balance is unavailable. Refresh balances.';
  try {
    const value = parseTokenAmount(String(amount), Number(token.decimals ?? 18));
    const insufficient = token.balanceWei != null
      ? value > BigInt(token.balanceWei)
      : Number(amount) > Number(token.balanceExact ?? token.bal ?? 0);
    return insufficient ? 'Not enough '+(token.sym || symbol || 'token')+' balance' : '';
  } catch (error) { return error.message; }
}

export function accountLookupIdentity(state={}){
 const missing=!state.isAccountDeployed&&(!!state.accountLookupError||!!state.accountLookupNotFound);
 return {missing,label:state.isAccountDeployed?'My wallet':missing?'No account yet':state.isAccountStateLoading?'Checking account':'Setup account',address:state.isAccountDeployed?state.smartAccountAddress:state.address};
}
export function sidebarFooterStatus(state={}){
 const network='Live · QMS Testnet';
 if(!state?.isConnected)return network;
 if(state.isCorrectChain===false)return network+' · Switch network';
 if(state.isAccountDeployed&&state.smartAccountAddress){
  if(Number(state.protocolVersion)===2)return network+' · v2 account';
  if(state.blockNumber!=null&&String(state.blockNumber)!=='')return network+' · Block '+state.blockNumber;
  return network+' · Account ready';
 }
 if(state.accountLookupError&&!state.accountLookupNotFound)return network+' · Lookup failed';
 if(state.accountLookupNotFound&&!state.isAccountStateLoading)return network+' · No account';
 if(state.mustCreate&&!state.isAccountStateLoading)return network+' · No account';
 if(state.isAccountStateLoading||state.accountLookupNotFound){
  if(state.accountLookupSlow||state.accountScanProgress||state.accountLookupNotFound)return network+' · Still checking';
  return network+' · Checking accounts';
 }
 return network;
}
export function accountFoundToast(state={}){
 if(!state.isAccountDeployed||!state.smartAccountAddress||state.accountVerificationPending||state.accountGenerationLoading||state.validatorLoading||!state.protocolVersion)return '';
 const protection={ecdsa:'ECDSA',pq:'W-OTS+',hybrid:'Hybrid'}[state.activeValidator];if(!protection)return '';
 const address=state.smartAccountAddress;return 'Account found \u00b7 v'+state.protocolVersion+' '+protection+' \u00b7 '+address.slice(0,6)+'\u2026'+address.slice(-4);
}
