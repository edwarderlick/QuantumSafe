import {readSpendingKeyReminder} from '../utils/spendingKeyReminder.js';
import { usesMlDsa, mlDsaVerificationGas, encodeHybridMlDsaSignature, expandMlDsaPublicKey } from '../crypto/mlDsa.js';
import { signFromMlDsaVault, exportMlDsaRecords } from '../crypto/mlDsaVault.js';
import * as mlDsaSession from '../crypto/seedSession.js';
import { MLDSAValidatorABI } from './mlDsaAbi.js';
import {discoverAccountFast,ownerIndexedAccounts,scanFactoryAccountsFast} from '../utils/fastAccountDiscovery.js';
import {createdAccountFromReceipt,discoverFactoryAccounts,discoverFactoryAccountRecords} from '../utils/accountDiscovery.js';
import {scheduledHttp} from '../utils/rpcReads.js';
import { accountSigningHash, supportsAccountMessages, signupProtection, protocolParameters } from '../utils/v3Protocol.js';
import { CHAINS_CONFIG, generationForEntryPoint, operationalEntryPoint } from './addresses.js';
import { createReadCache } from '../utils/readCache.js';
import { enrichChainUserOps, decodeNativeActivity } from '../utils/chainActivity.js';
import { normalizeAccountCalls, encodeAccountCalls, decodeAccountCalls, preflightAccountCalls } from '../utils/accountCalls.js';
import { hashEip1271Message, isEip1271Valid, assertMessageSignature, signAndSpendMessageLeaf } from '../utils/eip1271.js';
import { recoverMessageAddress } from 'viem';
import { accountUsesEntryPoint, assertAccountRoute } from '../utils/accountRouting.js';
import { preflightAccountDeployment, readPendingCreate, writePendingCreate, clearPendingCreate, shouldClearFailedPendingCreate } from '../utils/accountDeployment.js';
import { reportTxStage } from '../utils/transactionProgress.js';
import { readUserOpOutcome, userOpEvent } from '../utils/userOpReceipt.js';
import { assertUserOpFunds, assertWalletChain, handleOpsGas, preflightAccountCall } from '../utils/transactionSafety.js';
import { normalizeBatchRows, aggregateBatchTotals, validateBatchBalances, encodeBatchTransfer, preflightBatchTransfer, verifyMinedBatchTokens, batchMetadata, decodeBatchTransfer } from '../utils/batchTransfer.js';
import { listLocalSessionKeys, normalizeSessionKey, sessionEligibility, signSessionUserOp, validateSessionPolicy } from '../utils/sessionKeys.js';
import { supportsSessionKeys } from '../utils/v2Account.js';
import { detectValidatorMode, usesWots, encodeHybridSignature, validatorSwitchConfig, signHybridOwner, hybridAvailable } from '../utils/hybridValidator.js';
/**
 * QuantumSafe Account Service & ERC-4337 UserOp Dispatcher
 * Interfaces with EntryPoint, AccountFactory, Validators, and Paymaster on supported chains.
 */

import {
  createPublicClient,
  http,
  encodeAbiParameters,
  encodeFunctionData,
  keccak256,
  concat,
  parseEther,
  formatEther,
  pad,
  toHex,
  parseEventLogs,
  toEventSelector,
  parseAbiItem,
  decodeAbiParameters,
  decodeFunctionData,
  isAddress,
  getAddress,
  toBytes,
  hexToBytes,
} from 'viem';
import { qmsTestnet, baseSepolia, arbitrumSepolia } from '../config/wagmi.js';
import {
  DEFAULT_CHAIN_ID,
  QMS_CHAIN_ID,
  BASE_SEPOLIA_CHAIN_ID,
  getChainConfig,
  getContractAddresses,
  getLegacyContractAddresses,
  getPreviousGenerationByEntryPoint,
  getPreviousGenerations,
  isKnownHashValidator,
} from './addresses.js';
import { mergeActivity } from '../utils/activityLog.js';
import { isUnspendableLegacyBalance } from '../utils/legacyMoved.js';
import {
  encodeErc20Transfer,
  gasReserveWei,
  readTokenBalance,
  simulateErc20Transfer,
  listWalletTokens,
  readTokenMeta,
  validateTokenSendFunds,
  parseTokenAmount,
} from '../utils/tokens.js';
import {
  EntryPointABI,
  QuantumSafeAccountFactoryABI,
  QuantumSafeAccountABI,
  ECDSAValidatorABI,
  HashBasedValidatorABI,
  BasicPaymasterABI,
} from './abis.js';
import {
  bindRotationDigest,
  buildBatchFromSeed,
  generatePQKeyBatch,
  getStoredBatch,
  readExistingWotsSeed,
  requireSessionSeed,
  signWotsUserOp,
  findWotsBatchForRoot,
  copyWotsBatch,
  wotsRootMismatchError,
} from '../crypto/wots.js';
import { createRandomEncryptedSeed, getSessionSeed } from '../crypto/seedSession.js';
import {
  chooseReseedBatchNumber,
  listWotsBatches,
  markBatchInstalled,
  markBatchPrepared,
  markBatchesInstalledByRoots,
  MAX_WOTS_BATCH,
  pickPreparedPqBatch,
  readBatchMeta,
  wasBatchInstalled,
} from '../crypto/seedStore.js';
import {
  MAX_WOTS_LEAVES,
  clearIncompleteAfterNewBatchLanded,
  isIncompleteSpentLedger,
  lastLeafReservedError,
  markLeafSpent,
  readSpentMap,
  selectLeafIndex,
  summarizeSpentLeaves,
  withWotsAccountLock,
} from '../utils/spentLeaves.js';
import {
  clearPendingUserOp,
  deserializeUserOp,
  pendingFeeBelowBase,
  pendingFeeStaleError,
  pendingIsMoveFundsTo,
  pendingNonceUsed,
  pendingReseedBlockedError,
  pendingReseedCannotRetryError,
  planReseedAttempt,
  previousKeyUsedMessage,
  readPendingUserOp,
  resolvePendingUserOp,
  writePendingUserOp,
} from '../utils/pendingUserOp.js';
import {
  isPaymasterSenderEligible,
  paymasterRejectReason,
  userOpMaxCost,
} from '../utils/paymasterEligibility.js';
import { collectLocalPqLedger, comparePqState } from '../utils/pqState.js';
import {
  clearPendingSwitchRecord,
  computeRecoveryDigest,
  createRecoveryBackupDocument,
  isV2AccountVersion,
  normalizePendingValidatorSwitch,
  normalizeRecoveryState,
  parseRecoveryBackupDocument,
  readPendingSwitchRecord,
  signWotsDigestWithBatch,
  verifyInitDataMatchesHash,
  writePendingSwitchRecord,
} from '../utils/v2Account.js';
import { decryptSeedHex, encryptSeedHex, randomSeedHex } from '../crypto/seedVault.js';

function throttledHttp(url){return scheduledHttp(http,url);}
const publicClients = {
  [qmsTestnet.id]: createPublicClient({
    chain: qmsTestnet,
    transport: throttledHttp(qmsTestnet.rpcUrls.default.http[0]),
  }),
  [baseSepolia.id]: createPublicClient({
    chain: baseSepolia,
    transport: throttledHttp(baseSepolia.rpcUrls.default.http[0]),
  }),
  [arbitrumSepolia.id]: createPublicClient({
    chain: arbitrumSepolia,
    transport: throttledHttp(arbitrumSepolia.rpcUrls.default.http[0]),
  }),
};

export function getPublicClient(chainId = DEFAULT_CHAIN_ID) {
  return publicClients[Number(chainId)] || publicClients[DEFAULT_CHAIN_ID];
}

/** @deprecated QMS Testnet client. Prefer getPublicClient(chainId). */
export const publicClient = publicClients[DEFAULT_CHAIN_ID];

function chainCtx(chainId = DEFAULT_CHAIN_ID) {
  const cfg = getChainConfig(chainId);
  return {
    chainId: cfg.chainId,
    cfg,
    addrs: getContractAddresses(cfg.chainId),
    client: getPublicClient(cfg.chainId),
  };
}


/** Route by immutable account EntryPoint, not by today's factory. No keys are cached here. */
export async function accountCtx(accountAddress, chainId = DEFAULT_CHAIN_ID) {
  const base=chainCtx(chainId);
  if (!accountAddress) return {...base,...protocolParameters(Number(chainId) === QMS_CHAIN_ID ? 3 : 1)};
  const entryPoint=await getAccountEntryPoint(accountAddress,chainId);
  const generation=generationForEntryPoint(chainId,entryPoint);
  if (!generation) throw new Error('Could not identify this account generation. Refresh before signing.');
  return {...base,addrs:generation,...protocolParameters(generation.protocolVersion ?? 1)};
}

/** Winternitz OTS validation is ~466k gas; 350k OOGs and looks like a bad signature. */
const PQ_VERIFICATION_GAS = 550_000n;
const ECDSA_VERIFICATION_GAS = 220_000n;

async function readLiveBaseFee(chainId = DEFAULT_CHAIN_ID) {
  const { client } = chainCtx(chainId);
  try {
    const block = await client.getBlock({ blockTag: 'latest' });
    if (block?.baseFeePerGas != null) return BigInt(block.baseFeePerGas);
  } catch {
    /* fall through */
  }
  try {
    const gp = await client.getGasPrice();
    if (gp) return BigInt(gp);
  } catch {
    /* fall through */
  }
  return 0n;
}

/** Outer wallet txs: headroom so L2 sequencers do not reject below a ticking baseFee. */
async function walletGasFees(chainId = DEFAULT_CHAIN_ID) {
  const base = await readLiveBaseFee(chainId);
  const resolved = base > 0n ? base : 1_000_000_000n;
  const priority = 10_000_000n;
  const headroom = 100_000_000n;
  return {
    maxFeePerGas: resolved * 3n + headroom + priority,
    maxPriorityFeePerGas: priority,
  };
}

/**
 * Inner UserOp fees billed against the paymaster deposit.
 * Small buffer above live baseFee (not a 1 gwei hardcode, which overpays Base/Arb).
 * QMS floor stays 1 gwei so a quiet testnet still includes.
 */
async function userOpGasFees(chainId = DEFAULT_CHAIN_ID) {
  const base = await readLiveBaseFee(chainId);
  const qms = Number(chainId) === QMS_CHAIN_ID;
  const floor = qms ? 1_000_000_000n : 20_000_000n;
  const priority = qms ? 1_000_000n : 10_000n;
  const twentieth = base / 5n;
  const minBump = qms ? 50_000_000n : 1_000_000n;
  const bump = twentieth > minBump ? twentieth : minBump;
  const priced = base + bump + priority;
  const floored = floor + priority;
  return {
    maxFeePerGas: priced > floored ? priced : floored,
    maxPriorityFeePerGas: priority,
  };
}

function isUnderpricedFeeError(err) {
  const s = `${err?.shortMessage || ''} ${err?.message || ''} ${err?.details || ''}`;
  return /max fee per gas less than block base fee|0x66eee/i.test(s);
}

function humanizeFeeError(err) {
  if (!isUnderpricedFeeError(err)) return null;
  return 'The wallet set maxFeePerGas below this network’s current base fee. Confirm again. If the wallet overrides gas, raise max fee above the base fee shown in the error.';
}

async function hasCode(address, chainId = DEFAULT_CHAIN_ID) {
  if (!address) return false;
  try {
    const bytecode = await getPublicClient(chainId).getBytecode({ address });
    return !!(bytecode && bytecode !== '0x');
  } catch {
    return false;
  }
}

export async function assertEntryPointLive(chainId = DEFAULT_CHAIN_ID, entryPointAddress) {
  const { addrs, cfg } = chainCtx(chainId);
  const ep = entryPointAddress || addrs.entryPoint;
  const live = await hasCode(ep, chainId);
  if (live) return;
  const err = new Error(
    `${cfg.name} EntryPoint has no contract code. The explorer can still mark handleOps as success because it is a call to an empty address. No UserOperation ran, and no ${cfg.symbol} moved. Contracts must be redeployed before sends work.`
  );
  err.code = 'INFRA_MISSING';
  throw err;
}

export function isHashFallbackAccount(ownerAddress, accountAddress, salt = 0n, chainId = DEFAULT_CHAIN_ID) {
  if (!ownerAddress || !accountAddress) return false;
  return deriveFallbackAddress(ownerAddress, salt, chainId).toLowerCase() === accountAddress.toLowerCase();
}

function receiptFailed(receipt) {
  const s = receipt?.status;
  return s === 'reverted' || s === 0 || s === 0n || s === '0x0' || s === '0';
}

function assertMined(receipt, hash, what, chainId = DEFAULT_CHAIN_ID) {
  if (receiptFailed(receipt)) {
    const { cfg } = chainCtx(chainId);
    const err = new Error(`${what} reverted on ${cfg.name}. No state changed. Tx: ${hash}`);
    err.txHash = hash;
    err.receipt = receipt;
    throw err;
  }
}

export async function getNonceOrThrow(accountAddress, chainId = DEFAULT_CHAIN_ID, entryPointAddress) {
  const { client, addrs } = await accountCtx(accountAddress, chainId);
  const ep = entryPointAddress || addrs.entryPoint;
  try {
    return await client.readContract({
      address: ep,
      abi: EntryPointABI,
      functionName: 'getNonce',
      args: [accountAddress, 0n],
    });
  } catch (e) {
    const err = new Error('Could not read this account nonce from EntryPoint. Refresh and try again.');
    err.cause = e;
    throw err;
  }
}

function userOpGasLimit(userOp) {
  return (
    BigInt(userOp.callGasLimit) +
    BigInt(userOp.verificationGasLimit) * (userOp.protocolVersion === 3 && userOp.paymasterAndData && userOp.paymasterAndData !== '0x' ? 3n : 1n) +
    BigInt(userOp.preVerificationGas)
  );
}

async function readPaymasterSponsorState(sender, chainId = DEFAULT_CHAIN_ID) {
  const { client, addrs, cfg } = await accountCtx(sender, chainId);
  const pm = addrs.basicPaymaster;
  const factory = addrs.accountFactory;
  try {
    const [
      sponsorAll,
      sponsorFactoryAccounts,
      sponsored,
      blacklisted,
      isFactoryAccount,
      maxOpCost,
      maxSponsoredGas,
      maxCostPerAccount,
      maxOpsPerAccount,
      accountOps,
      accountSpent,
      deposit,
    ] = await Promise.all([
      client.readContract({ address: pm, abi: BasicPaymasterABI, functionName: 'sponsorAll' }),
      client.readContract({ address: pm, abi: BasicPaymasterABI, functionName: 'sponsorFactoryAccounts' }),
      client.readContract({ address: pm, abi: BasicPaymasterABI, functionName: 'sponsoredAccounts', args: [sender] }),
      client.readContract({ address: pm, abi: BasicPaymasterABI, functionName: 'blacklistedAccounts', args: [sender] }),
      client.readContract({
        address: factory,
        abi: QuantumSafeAccountFactoryABI,
        functionName: 'isAccount',
        args: [sender],
      }),
      client.readContract({ address: pm, abi: BasicPaymasterABI, functionName: 'maxOpCost' }),
      client.readContract({ address: pm, abi: BasicPaymasterABI, functionName: 'maxSponsoredGas' }),
      client.readContract({ address: pm, abi: BasicPaymasterABI, functionName: 'maxCostPerAccount' }),
      client.readContract({ address: pm, abi: BasicPaymasterABI, functionName: 'maxOpsPerAccount' }),
      client.readContract({ address: pm, abi: BasicPaymasterABI, functionName: 'accountOps', args: [sender] }),
      client.readContract({ address: pm, abi: BasicPaymasterABI, functionName: 'accountSpent', args: [sender] }),
      client.readContract({ address: pm, abi: BasicPaymasterABI, functionName: 'getDeposit' }),
    ]);
    return {
      sponsorAll,
      sponsorFactoryAccounts,
      sponsored,
      blacklisted,
      isFactoryAccount,
      maxOpCost,
      maxSponsoredGas,
      maxCostPerAccount,
      maxOpsPerAccount,
      accountOps,
      accountSpent,
      deposit,
      symbol: cfg.symbol,
    };
  } catch (e) {
    const err = new Error('Could not read paymaster sponsorship rules. Refresh and try again.');
    err.cause = e;
    throw err;
  }
}

async function assertAccountCanPrefund(userOp, chainId = DEFAULT_CHAIN_ID, entryPointAddress) {
  const { client, addrs } = await accountCtx(userOp.sender, chainId);
  await assertUserOpFunds(client, userOp, entryPointAddress || addrs.entryPoint);
}

async function ensureUserOpCanPay(userOp, chainId = DEFAULT_CHAIN_ID, { skipPaymasterCheck = false, entryPointAddress } = {}) {
  userOp.protocolVersion=(await accountCtx(userOp.sender,chainId)).protocolVersion;
  if (!skipPaymasterCheck && userOp.paymasterAndData && userOp.paymasterAndData !== '0x') {
    await assertPaymasterCanSponsor(userOp, chainId);
  }
  if (!userOp.paymasterAndData || userOp.paymasterAndData === '0x') {
    await assertAccountCanPrefund(userOp, chainId, entryPointAddress);
  }
}

/**
 * Attach the paymaster only when on-chain rules would accept this UserOp.
 * Otherwise strip it so the smart account pays (allowlist-only default).
 */
export async function getPaymasterSponsorState(sender, chainId = DEFAULT_CHAIN_ID) {
  if (!sender) return null;
  return readPaymasterSponsorState(sender, chainId);
}

/** View-only: whether BasicPaymaster would treat this sender as eligible. */
export async function getPaymasterSenderEligibility(sender, chainId = DEFAULT_CHAIN_ID) {
  if (!sender) return false;
  try {
    const state = await readPaymasterSponsorState(sender, chainId);
    return isPaymasterSenderEligible({
      blacklisted: state.blacklisted,
      sponsorAll: state.sponsorAll,
      sponsored: state.sponsored,
      sponsorFactoryAccounts: state.sponsorFactoryAccounts,
      isFactoryAccount: state.isFactoryAccount,
    });
  } catch {
    return false;
  }
}

async function attachPaymasterIfEligible(userOp, chainId = DEFAULT_CHAIN_ID) {
  const pm = userOp?.paymasterAndData;
  if (!pm || pm === '0x') return userOp;
  const state = await readPaymasterSponsorState(userOp.sender, chainId);
  const eligible = isPaymasterSenderEligible({
    blacklisted: state.blacklisted,
    sponsorAll: state.sponsorAll,
    sponsored: state.sponsored,
    sponsorFactoryAccounts: state.sponsorFactoryAccounts,
    isFactoryAccount: state.isFactoryAccount,
  });
  const reason = paymasterRejectReason({
    eligible,
    gasLimit: userOpGasLimit(userOp),
    maxSponsoredGas: state.maxSponsoredGas,
    maxCost: userOpMaxCost(userOp),
    maxOpCost: state.maxOpCost,
    accountOps: state.accountOps,
    maxOpsPerAccount: state.maxOpsPerAccount,
    accountSpent: state.accountSpent,
    maxCostPerAccount: state.maxCostPerAccount,
    deposit: state.deposit,
  });
  if (!reason) return userOp;
  const stripped = { ...userOp, paymasterAndData: '0x' };
  await assertAccountCanPrefund(stripped, chainId);
  return stripped;
}

async function assertPaymasterCanSponsor(userOp, chainId = DEFAULT_CHAIN_ID) {
  const resolved = await attachPaymasterIfEligible(userOp, chainId);
  if (resolved.paymasterAndData !== userOp.paymasterAndData) {
    userOp.paymasterAndData = resolved.paymasterAndData;
  }
}

function humanizeHandleOpsError(err) {
  const raw = [err?.shortMessage, err?.message, err?.cause?.shortMessage, err?.cause?.message, err?.details]
    .filter(Boolean)
    .join(' | ');
  if (/paymaster deposit too low/i.test(raw)) {
    return 'The paymaster deposit on EntryPoint is too small to sponsor this UserOp. Top up the paymaster in Settings, then retry.';
  }
  if (/paymaster validation failed/i.test(raw)) {
    return 'The paymaster is not sponsoring this account (allowlist only). If the smart account holds enough native token, try again and the app will pay gas from the account instead of the paymaster.';
  }
  if (/account validation failed|signature validation failed/i.test(raw)) {
    return 'The smart account rejected the signature. For Winternitz OTS, this browser must have the same local one-time keys that were registered on-chain. For ECDSA, connect the owner wallet that created the account.';
  }
  if (/invalid nonce/i.test(raw)) {
    return 'This UserOp nonce was already used. Refresh and try again.';
  }
  if (/insufficient deposit/i.test(raw)) {
    return 'The paymaster is not sponsoring this account, and the smart account has no EntryPoint deposit. Deposit native tokens to the smart account, then try again.';
  }
  if (/failed to pay missing funds/i.test(raw)) {
    return 'The smart account could not pre-fund the EntryPoint. Deposit native tokens into the smart account first.';
  }
  if (/empty ops/i.test(raw)) {
    return 'No UserOperation was sent to EntryPoint.';
  }
  if (/user rejected|rejected the request|denied transaction|user denied|action_rejected/i.test(raw)) {
    return 'You canceled this in your wallet. Nothing was sent.';
  }
  if (/userop canceled|user cancelled|user canceled/i.test(raw)) {
    return 'You canceled this in your wallet. Nothing was sent.';
  }
  if (/execution reverted/i.test(raw)) {
    return 'The network reversed this request. Check the amount and destination, then try again.';
  }
  return err?.shortMessage || err?.message || 'EntryPoint.handleOps reverted.';
}

const factoryDiscoveryCache=createReadCache(15000);
export async function discoverOwnerAccounts(ownerAddress,chainId=DEFAULT_CHAIN_ID){const {addrs,cfg}=chainCtx(chainId);return factoryDiscoveryCache(String(chainId)+':'+ownerAddress.toLowerCase(),()=>discoverFactoryAccounts({client:getPublicClient(chainId),factory:addrs.accountFactory,hashBasedValidator:addrs.hashBasedValidator,owner:ownerAddress,chainId,fromBlock:BigInt(cfg.hashBasedValidatorDeployBlock||0)}));}
export async function discoverOwnerAccountRecords(ownerAddress,chainId=DEFAULT_CHAIN_ID,options={}){const {addrs,cfg}=chainCtx(chainId);return discoverFactoryAccountRecords({client:getPublicClient(chainId),factory:addrs.accountFactory,hashBasedValidator:addrs.hashBasedValidator,owner:ownerAddress,chainId,fromBlock:BigInt(cfg.hashBasedValidatorDeployBlock||0),...options});}
export async function discoverStartupAccount({ownerAddress,chainId=DEFAULT_CHAIN_ID,storedAddress,salt=0n,storage=typeof localStorage!=='undefined'?localStorage:null,signal,onStep,timeoutMs=0}){
 const client=getPublicClient(chainId),cfg=getChainConfig(chainId),suites=[{...getContractAddresses(chainId),protocolVersion:Number(chainId)===19480?3:1},...getPreviousGenerations(chainId).filter(g=>g.operational)];
 const verify=async row=>{if(signal?.aborted)return null;if(!await checkIsAccountDeployed(row.address,chainId))return null;const entryPoint=await getAccountEntryPoint(row.address,chainId),suite=generationForEntryPoint(chainId,entryPoint);if(!suite?.operational)return null;return {...row,address:checksumAddress(row.address),entryPoint,suite,deployed:true};};
 return discoverAccountFast({owner:ownerAddress,chainId,storage,storedAddress,signal,onStep,timeoutMs,verify,
  predict:async()=>{const results=await Promise.all(suites.flatMap(suite=>[...new Set([String(salt),'0'])].map(async salt=>({address:await client.readContract({address:suite.accountFactory,abi:QuantumSafeAccountFactoryABI,functionName:'getAddress',args:[suite.ecdsaValidator,encodeAbiParameters([{type:'address'}],[ownerAddress]),BigInt(salt)]}),salt,validator:suite.ecdsaValidator,suite}))));return results;},
  indexed:signal=>Number(chainId)===19480?ownerIndexedAccounts({owner:ownerAddress,chainId,suites,client,abi:QuantumSafeAccountFactoryABI,explorer:cfg.explorerUrl,signal}):null,
  scan:(signal,opts)=>scanFactoryAccountsFast({client,suites:opts?.v3Only?suites.filter(suite=>Number(suite.protocolVersion)>=3):suites,owner:ownerAddress,chainId,storage,signal,verify,onStep})
 });
}

function checksumAddress(value) {
  if (!value || !isAddress(value, { strict: false })) return null;
  try {
    return getAddress(value);
  } catch {
    try {
      return getAddress(value.toLowerCase());
    } catch {
      return null;
    }
  }
}

/**
 * Picks an account on the active EntryPoint: a stored current contract first,
 * then the ECDSA CREATE2 address (for first-time create / pre-fund).
 */
export async function resolveSmartAccount({ ownerAddress, storedAddress, salt = 0n, chainId = DEFAULT_CHAIN_ID }) {
  const { addrs } = chainCtx(chainId);
  const ecdsaPredicted = ownerAddress
    ? await predictSmartAccountAddress(ownerAddress, addrs.ecdsaValidator, salt, chainId)
    : null;
  const stored = checksumAddress(storedAddress);

  if (stored && ownerAddress && !isHashFallbackAccount(ownerAddress, stored, salt, chainId)) {
    if (await checkIsAccountDeployed(stored, chainId) &&
        operationalEntryPoint(chainId, await getAccountEntryPoint(stored, chainId))) {
      return { address: stored, deployed: true, source: 'stored' };
    }
  }

  if(Number(chainId)===19480&&ownerAddress){
    const accounts=await factoryDiscoveryCache(String(chainId)+':'+ownerAddress.toLowerCase(),()=>discoverFactoryAccounts({client:getPublicClient(chainId),factory:addrs.accountFactory,hashBasedValidator:addrs.hashBasedValidator,owner:ownerAddress,chainId,fromBlock:BigInt(CHAINS_CONFIG[chainId]?.hashBasedValidatorDeployBlock||0)}));
    for(const account of accounts)if(await checkIsAccountDeployed(account,chainId)&&accountUsesEntryPoint(await getAccountEntryPoint(account,chainId),addrs.entryPoint))return {address:account,deployed:true,source:'factory-log'};
  }
  if (ecdsaPredicted && (await checkIsAccountDeployed(ecdsaPredicted, chainId))) {
    return { address: checksumAddress(ecdsaPredicted), deployed: true, source: 'ecdsa-create2' };
  }

  for (const suite of getPreviousGenerations(chainId).filter(g=>g.operational)) {
    for (const candidateSalt of [...new Set([BigInt(salt),0n,1n])]) {
      const candidate=await getPublicClient(chainId).readContract({address:suite.accountFactory,abi:QuantumSafeAccountFactoryABI,functionName:'getAddress',args:[suite.ecdsaValidator,encodeAbiParameters([{type:'address'}],[ownerAddress]),candidateSalt]});
      if (await checkIsAccountDeployed(candidate,chainId) && accountUsesEntryPoint(await getAccountEntryPoint(candidate,chainId),suite.entryPoint)) return {address:candidate,deployed:true,source:'previous-operational'};
    }
  }
  return {
    address: checksumAddress(ecdsaPredicted) || '',
    deployed: false,
    source: 'ecdsa-create2',
  };
}

export async function assertLiveSmartAccount({ ownerAddress, accountAddress, salt = 0n, chainId = DEFAULT_CHAIN_ID }) {
  const { cfg } = chainCtx(chainId);
  if (!accountAddress || !isAddress(accountAddress, { strict: false })) {
    throw new Error('No smart account address yet. Create your smart account first.');
  }
  if (ownerAddress && isHashFallbackAccount(ownerAddress, accountAddress, salt, chainId)) {
    const err = new Error(
      `This address was guessed while the factory was offline. ${cfg.symbol} there is not an ERC-4337 account. Create the real smart account from Create account, then retry.`
    );
    err.code = 'FALLBACK_ACCOUNT';
    throw err;
  }
  if (!(await checkIsAccountDeployed(accountAddress, chainId))) {
    throw new Error(
      `Your smart account is not deployed on ${cfg.name}. Open Create account and deploy it. handleOps cannot run against an empty address.`
    );
  }
}

function isDoomedWotsSignature(reason) {
  return /signature validation failed|account validation failed|same local one-time keys|Winternitz OTS signature was rejected|WOTS_ROOT_MISMATCH/i.test(
    String(reason || '')
  );
}

function isPrefundFailure(reason) {
  return /failed to pay missing funds|could not pre-fund|insufficient deposit|ACCOUNT_PREFUND_LOW|needs about .* for UserOp gas/i.test(
    String(reason || '')
  );
}

function isDoomedHandleOpsSim(err) {
  const s = [err?.message, err?.shortMessage, err?.cause?.message, err?.cause?.shortMessage, err?.code]
    .filter(Boolean)
    .join(' | ');
  return isPrefundFailure(s) || /invalid nonce/i.test(s);
}

function failUserOp({ hash, userOpHash, receipt, outcome, reason = '' }) {
  const reverted = receiptFailed(receipt);
  let msg;
  if (outcome.found && !outcome.success) {
    msg = `The UserOperation ran, but the inner call failed (setValidator/execute reverted). Outer handleOps still shows success on the explorer. Tx: ${hash}`;
  } else if (reverted) {
    msg = reason
      ? `${reason} Tx: ${hash}`
      : `EntryPoint.handleOps reverted, so no UserOperation executed. MetaMask “failed” is the real result — this is not an explorer false success. Tx: ${hash}`;
  } else {
    msg = `The outer transaction was mined without a UserOperationEvent. No UserOp executed. Tx: ${hash}`;
  }
  const revErr = new Error(msg);
  revErr.txHash = hash;
  revErr.userOpHash = userOpHash;
  revErr.receipt = receipt;
  revErr.isUserOpReverted = Boolean(outcome.found);
  revErr.isUserOpMissing = !outcome.found;
  if (isPrefundFailure(msg) || isPrefundFailure(reason)) {
    revErr.code = 'ACCOUNT_PREFUND_LOW';
  }
  throw revErr;
}

function isEip7702Code(code) {
  return typeof code === 'string' && code.toLowerCase().startsWith('0xef0100');
}

async function signerIsDelegated(address, chainId = DEFAULT_CHAIN_ID) {
  if (!address) return false;
  try {
    const code = await getPublicClient(chainId).getBytecode({ address });
    return isEip7702Code(code);
  } catch {
    return false;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function findLandedUserOp({ userOpHash, chainId, entryPoint }) {
  if (!userOpHash || !entryPoint) return { found: false, success: false };
  const { client } = chainCtx(chainId);
  try {
    const latest = await client.getBlockNumber();
    const fromBlock = latest > 200n ? latest - 200n : 0n;
    const logs = await client.getLogs({
      address: entryPoint,
      fromBlock,
      toBlock: latest,
      event: userOpEvent,
      args: { userOpHash },
    });
    if (!logs?.length) return { found: false, success: false };
    return readUserOpOutcome({ logs, transactionHash: logs[0].transactionHash }, userOpHash, entryPoint);
  } catch {
    return { found: false, success: false };
  }
}

async function simulateHandleOps(walletClient, userOp, beneficiary, chainId = DEFAULT_CHAIN_ID, entryPointAddress) {
  const { client, addrs } = await accountCtx(userOp.sender, chainId);
  const ep = entryPointAddress || addrs.entryPoint;
  await assertEntryPointLive(chainId, ep);
  try {
    await client.simulateContract({
      account: walletClient.account || beneficiary,
      address: ep,
      abi: EntryPointABI,
      functionName: 'handleOps',
      args: [[userOp], beneficiary],
      gas: handleOpsGas(userOp),
    });
  } catch (err) {
    const e = new Error(humanizeHandleOpsError(err));
    e.cause = err;
    e.code = 'HANDLE_OPS_SIM_FAIL';
    throw e;
  }
}

async function submitHandleOps(walletClient, userOp, beneficiary, chainId = DEFAULT_CHAIN_ID, entryPointAddress) {
  const { addrs } = await accountCtx(userOp.sender, chainId);
  const ep = entryPointAddress || addrs.entryPoint;
  await assertAccountRoute(() => getAccountEntryPoint(userOp.sender, chainId), ep);
  const delegated = await signerIsDelegated(beneficiary, chainId);
  if (!delegated) await simulateHandleOps(walletClient, userOp, beneficiary, chainId, ep);
  await assertWalletChain(walletClient, chainId);
  const fees = await walletGasFees(chainId);
  reportTxStage('approval');
  const hash = await walletClient.writeContract({
    address: ep,
    abi: EntryPointABI,
    functionName: 'handleOps',
    args: [[userOp], beneficiary],
    gas: handleOpsGas(userOp),
    ...fees,
  });
  reportTxStage('submitted', { txHash: hash });
  return hash;
}

/**
 * Predicts the deterministic smart account address for a given owner, validator, and salt.
 */
/**
 * New-factory ECDSA CREATE2 address: getAddress(ecdsaValidator, abi.encode(owner), salt).
 * Salt 0 is the account Create deploys. Never uses a Winternitz OTS root or the keccak fallback.
 */
export async function predictEcdsaAccountAddress(ownerAddress, salt = 0n, chainId = DEFAULT_CHAIN_ID) {
  if (!ownerAddress) return null;
  const { client, addrs } = chainCtx(chainId);
  const initData = encodeAbiParameters([{ type: 'address' }], [ownerAddress]);
  try {
    const predicted = await client.readContract({
      address: addrs.accountFactory,
      abi: QuantumSafeAccountFactoryABI,
      functionName: 'getAddress',
      args: [addrs.ecdsaValidator, initData, salt],
    });
    return checksumAddress(predicted);
  } catch (err) {
    console.warn('predictEcdsaAccountAddress readContract failed:', err?.message);
    return null;
  }
}

export async function predictSmartAccountAddress(
  ownerAddress,
  validatorAddress,
  protection = 'ecdsa',
  expandedPublicKey,
  merkleRoot,
  salt = 0n,
  chainId = DEFAULT_CHAIN_ID
) {
  if (!ownerAddress) return null;
  const { client, addrs } = chainCtx(chainId);
  const validator = validatorAddress || addrs.ecdsaValidator;

  let initData;
  if (validator.toLowerCase() === addrs.hashBasedValidator.toLowerCase()) {
    const meta = readBatchMeta(ownerAddress, 1, chainId);
    const seed = readExistingWotsSeed(ownerAddress, 1, chainId);
    const merkleRoot = meta?.merkleRoot || (seed ? buildBatchFromSeed(seed, ownerAddress, 1).merkleRoot : null);
    if (!merkleRoot) return null;
    initData = encodeAbiParameters([{ type: 'bytes32' }], [merkleRoot]);
  } else {
    initData = encodeAbiParameters([{ type: 'address' }], [ownerAddress]);
  }

  try {
    const predicted = await client.readContract({
      address: addrs.accountFactory,
      abi: QuantumSafeAccountFactoryABI,
      functionName: 'getAddress',
      args: [validator, initData, salt],
    });
    return predicted;
  } catch (err) {
    console.warn('predictSmartAccountAddress readContract failed:', err?.message);
    return null;
  }
}

/**
 * On-chain scan of retired factories: ECDSA CREATE2 at salt 0 and 1, with code,
 * a previous-generation EntryPoint, and a non-zero native balance.
 */
const retiredDiscoveryCache = createReadCache();
export async function discoverRetiredAccounts(ownerAddress, chainId = DEFAULT_CHAIN_ID) {
  if (!ownerAddress) return [];
  return retiredDiscoveryCache(`${Number(chainId)}:${ownerAddress.toLowerCase()}`, () => scanRetiredAccounts(ownerAddress, chainId));
}

async function scanRetiredAccounts(ownerAddress, chainId = DEFAULT_CHAIN_ID) {
  if (!ownerAddress) return [];
  const { client, addrs } = chainCtx(chainId);
  const currentEp = addrs.entryPoint ? String(addrs.entryPoint).toLowerCase() : '';
  const gens = getPreviousGenerations(chainId);
  const initData = encodeAbiParameters([{ type: 'address' }], [ownerAddress]);
  const found = [];
  const seen = new Set();

  for (const gen of gens) {
    if (!gen?.accountFactory || !gen?.ecdsaValidator || !gen?.entryPoint) continue;
    const genEp = String(gen.entryPoint).toLowerCase();
    if (currentEp && genEp === currentEp) continue;
    for (const salt of [0n, 1n]) {
      try {
        const predicted = await client.readContract({
          address: gen.accountFactory,
          abi: QuantumSafeAccountFactoryABI,
          functionName: 'getAddress',
          args: [gen.ecdsaValidator, initData, salt],
        });
        const addr = getAddress(predicted);
        const key = addr.toLowerCase();
        if (seen.has(key)) continue;
        const [code, ep, bal] = await Promise.all([
          client.getBytecode({ address: addr }),
          getAccountEntryPoint(addr, chainId),
          client.getBalance({ address: addr }),
        ]);
        if (!code || code === '0x') continue;
        if (!ep || String(ep).toLowerCase() !== genEp) continue;
        if (currentEp && String(ep).toLowerCase() === currentEp) continue;
        if (isUnspendableLegacyBalance(bal, 0n)) continue;
        seen.add(key);
        found.push({
          address: addr,
          entryPoint: ep,
          salt,
          balance: bal,
        });
      } catch {
        /* factory missing or getAddress reverted on this generation */
      }
    }
  }
  return found;
}

function deriveFallbackAddress(ownerAddress, salt = 0n, chainId = DEFAULT_CHAIN_ID) {
  const { addrs } = chainCtx(chainId);
  try {
    const raw = keccak256(
      concat([
        addrs.accountFactory,
        ownerAddress,
        pad(toHex(salt), { size: 32 }),
      ])
    );
    return `0x${raw.slice(26)}`;
  } catch {
    return addrs.sampleAccount;
  }
}

export async function checkIsAccountDeployed(accountAddress, chainId = DEFAULT_CHAIN_ID) {
  if (!accountAddress) return false;
  try {
    const bytecode = await getPublicClient(chainId).getBytecode({ address: accountAddress });
    return !!(bytecode && bytecode !== '0x');
  } catch (err) {
    console.warn('checkIsAccountDeployed error:', err);
    return false;
  }
}

export async function getAccountEntryPoint(accountAddress, chainId = DEFAULT_CHAIN_ID) {
  if (!accountAddress) return null;
  try {
    return await getPublicClient(chainId).readContract({
      address: accountAddress,
      abi: QuantumSafeAccountABI,
      functionName: 'entryPoint',
    });
  } catch {
    return null;
  }
}

export async function getActiveValidator(accountAddress, chainId = DEFAULT_CHAIN_ID) {
  if (!accountAddress) return null;
  try {
    const val = await getPublicClient(chainId).readContract({
      address: accountAddress,
      abi: QuantumSafeAccountABI,
      functionName: 'activeValidator',
    });
    return val;
  } catch {
    return null;
  }
}

/**
 * Whether this browser can sign a Move-all-funds UserOp for a retired account.
 * ECDSA accounts need the owner wallet. Winternitz OTS accounts need the local seed
 * that matches on-chain pqPublicKeys.
 */
export async function getLegacyRescueReadiness(
  accountAddress,
  ownerAddress,
  chainId = DEFAULT_CHAIN_ID,
  extraIds = []
) {
  if (!accountAddress) {
    return { canSign: false, isPq: false, isEcdsa: false };
  }
  const currentVal = await getActiveValidator(accountAddress, chainId);
  if (!currentVal) {
    return { canSign: false, isPq: false, isEcdsa: false };
  }
  const val = String(currentVal).toLowerCase();
  const onChainEp = await getAccountEntryPoint(accountAddress, chainId);
  const gen = getPreviousGenerationByEntryPoint(onChainEp, chainId);
  const { addrs } = await accountCtx(accountAddress, chainId);
  const ecdsa = String(gen?.ecdsaValidator || addrs.ecdsaValidator || '').toLowerCase();
  const isEcdsa = val === ecdsa;
  const isPq = usesWots(detectValidatorMode(currentVal, gen || addrs));
  if (isEcdsa) return { canSign: true, isPq: false, isEcdsa: true };
  if (!isPq) return { canSign: false, isPq: false, isEcdsa: false };
  let expected;
  try {
    expected = await getPublicClient(chainId).readContract({
      address: currentVal,
      abi: HashBasedValidatorABI,
      functionName: 'pqPublicKeys',
      args: [accountAddress],
    });
  } catch {
    return { canSign: false, isPq: true, isEcdsa: false, code: 'WOTS_SEED_MISSING' };
  }
  const match = findWotsBatchForRoot(
    expected,
    [accountAddress, ownerAddress, ...(extraIds || [])].filter(Boolean),
    MAX_WOTS_BATCH,
    chainId
  );
  if (match) {
    if (String(match.seedId).toLowerCase() !== String(accountAddress).toLowerCase()) {
      copyWotsBatch(match.seedId, match.batchNumber, accountAddress, match.batchNumber, chainId);
    }
    return { canSign: true, isPq: true, isEcdsa: false };
  }
  return { canSign: false, isPq: true, isEcdsa: false, code: 'WOTS_SEED_MISSING' };
}

export async function isLegacyBrickedAccount(accountAddress, chainId = DEFAULT_CHAIN_ID) {
  if (!accountAddress) return false;
  const { client, addrs } = chainCtx(chainId);
  try {
    const pk = await client.readContract({
      address: addrs.hashBasedValidator,
      abi: HashBasedValidatorABI,
      functionName: 'pqPublicKeys',
      args: [accountAddress],
    });
    return pk?.toLowerCase() === '0xb730edbd95133aafa21a822b4a50cc47e7bca7933947ca9410efde3560199cca'.toLowerCase();
  } catch {
    return false;
  }
}

function leafReadError(e) {
  const err = new Error(
    e?.shortMessage ||
      e?.message ||
      'Could not read used Winternitz OTS leaves. Retry before sending — a failed read must not reuse a one-time key.'
  );
  err.code = 'LEAF_INDEX_RPC';
  err.cause = e;
  return err;
}

async function resolveActiveWotsValidator(accountAddress, chainId, override) {
  if (override) return override;
  const addrs = (await accountCtx(accountAddress, chainId)).addrs;
  const active = accountAddress ? await getActiveValidator(accountAddress, chainId) : null;
  return detectValidatorMode(active, addrs) === 'hybrid' ? addrs.hybridValidator : addrs.hashBasedValidator;
}

async function readWotsEpoch(accountAddress, chainId, validator) {
  const { client } = await accountCtx(accountAddress, chainId);
  try {
    const epoch = await client.readContract({
      address: validator,
      abi: HashBasedValidatorABI,
      functionName: 'currentEpoch',
      args: [accountAddress],
    });
    return Number(epoch);
  } catch (e) {
    throw leafReadError(e);
  }
}

async function readOnChainUsedFlags(accountAddress, chainId, validator) {
  const MAX_WOTS_LEAVES = (await accountCtx(accountAddress, chainId)).keyCount;
  const { client } = await accountCtx(accountAddress, chainId);
  try {
    return await Promise.all(Array.from({length:MAX_WOTS_LEAVES},(_,i)=>client.readContract({address:validator,abi:HashBasedValidatorABI,functionName:'isLeafUsed',args:[accountAddress,BigInt(i)]})));
  } catch(error){throw leafReadError(error);}
}

/**
 * Next Winternitz OTS leaf: skip on-chain used leaves and locally spent leaves.
 * The same UserOp hash may reuse its stored signature.
 */
export async function selectWotsLeafForHash(
  accountAddress,
  chainId = DEFAULT_CHAIN_ID,
  hashBasedValidator,
  userOpHash,
  { allowLastLeaf = false } = {}
) {
  if (!accountAddress) {
    const err = new Error('Cannot pick a Winternitz OTS leaf without a smart account address.');
    err.code = 'NO_ACCOUNT';
    throw err;
  }
  const { addrs } = await accountCtx(accountAddress, chainId);
  const validator = await resolveActiveWotsValidator(accountAddress, chainId, hashBasedValidator);
  const epoch = await readWotsEpoch(accountAddress, chainId, validator);
  const onChainUsed = await readOnChainUsedFlags(accountAddress, chainId, validator);
  const spentByIndex = readSpentMap(chainId, accountAddress, validator, epoch);
  const incompleteLedger = isIncompleteSpentLedger(chainId, accountAddress);
  const pick = selectLeafIndex({
    onChainUsed,
    spentByIndex,
    userOpHash,
    reserveLast: !allowLastLeaf,
    incompleteLedger,
  });
  return { ...pick, epoch, validator, onChainUsed };
}

export async function getNextUnusedLeafIndex(
  accountAddress,
  chainId = DEFAULT_CHAIN_ID,
  hashBasedValidator,
  userOpHash
) {
  const pick = await selectWotsLeafForHash(accountAddress, chainId, hashBasedValidator, userOpHash);
  return pick.leafIndex;
}

export async function getAvailableWotsLeaves(
  accountAddress,
  chainId = DEFAULT_CHAIN_ID,
  hashBasedValidator
) {
  if (!accountAddress) {
    return {
      remaining: MAX_WOTS_LEAVES,
      locallyBurned: 0,
      onChainUsed: 0,
      onChainUnused: MAX_WOTS_LEAVES,
      epoch: 0,
      ledgerDamaged: false,
    };
  }
  const { addrs } = await accountCtx(accountAddress, chainId);
  const validator = await resolveActiveWotsValidator(accountAddress, chainId, hashBasedValidator);
  try {
    const epoch = await readWotsEpoch(accountAddress, chainId, validator);
    const onChainUsed = await readOnChainUsedFlags(accountAddress, chainId, validator);
    const spentByIndex = readSpentMap(chainId, accountAddress, validator, epoch);
    try {
      await markOnChainWotsBatchInstalled({
        accountAddress,
        chainId,
        hashBasedValidator: validator,
      });
    } catch {
      /* installed flag is best-effort */
    }
    return { ...summarizeSpentLeaves(onChainUsed, spentByIndex), epoch, validator, ledgerDamaged: false };
  } catch (err) {
    if (err?.code === 'LEAF_SPEND_RECORD_FAILED') {
      return {
        remaining: 0,
        locallyBurned: 0,
        onChainUsed: 0,
        onChainUnused: 0,
        epoch: 0,
        validator,
        ledgerDamaged: true,
      };
    }
    console.warn('Could not read Winternitz OTS leaf budget:', err?.message);
    const remaining = await getOnChainRemainingSignatures(accountAddress, chainId, validator);
    return {
      remaining,
      locallyBurned: 0,
      onChainUsed: MAX_WOTS_LEAVES - remaining,
      onChainUnused: remaining,
      epoch: 0,
      ledgerDamaged: false,
    };
  }
}

export async function fetchPqStateSnapshot({
  accountAddress,
  ownerAddress,
  chainId = DEFAULT_CHAIN_ID,
} = {}) {
  const MAX_WOTS_LEAVES = (await accountCtx(accountAddress, chainId)).keyCount;
  const { client, addrs } = await accountCtx(accountAddress, chainId);
  const validatorAddr = accountAddress ? await getActiveValidator(accountAddress, chainId) : null;
  const mode = detectValidatorMode(validatorAddr, addrs);
  const isPq = usesWots(mode) || isKnownHashValidator(validatorAddr, chainId);
  const isEcdsa =
    !!validatorAddr &&
    String(validatorAddr).toLowerCase() === String(addrs.ecdsaValidator).toLowerCase();
  const onChain = {
    mode: usesMlDsa(mode) ? mode : mode === 'hybrid' ? 'hybrid' : isPq ? 'pq' : isEcdsa ? 'ecdsa' : 'unknown',
    validator: validatorAddr || '',
    merkleRoot: '',
    epoch: 0,
    usedLeaves: 0,
    remainingLeaves: MAX_WOTS_LEAVES,
  };
  if (isPq && validatorAddr && accountAddress) {
    try {
      onChain.merkleRoot = await client.readContract({
        address: validatorAddr,
        abi: HashBasedValidatorABI,
        functionName: 'pqPublicKeys',
        args: [accountAddress],
      });
    } catch {
      onChain.merkleRoot = '';
    }
    try {
      onChain.epoch = await readWotsEpoch(accountAddress, chainId, validatorAddr);
      const flags = await readOnChainUsedFlags(accountAddress, chainId, validatorAddr);
      onChain.usedFlags = flags;
      onChain.usedLeaves = flags.filter(Boolean).length;
      onChain.remainingLeaves = MAX_WOTS_LEAVES - onChain.usedLeaves;
    } catch (err) {
      onChain.readError = err?.shortMessage || err?.message || 'Could not read used leaves';
    }
  }
  const local = collectLocalPqLedger({
    chainId,
    account: accountAddress,
    validator: validatorAddr || addrs.hashBasedValidator,
    epoch: onChain.epoch,
    onChainRoot: onChain.merkleRoot,
    onChainUsedFlags: onChain.usedFlags,
    extraIds: [ownerAddress],
  });
  return {
    onChain,
    local,
    comparison: comparePqState({ onChain, local }),
    checkedAt: Date.now(),
  };
}

export async function resubmitPendingUserOp({
  walletClient,
  accountAddress,
  ownerAddress,
  chainId = DEFAULT_CHAIN_ID,
} = {}) {
  if (!walletClient) throw new Error('Wallet not connected');
  if (!accountAddress) {
    const err = new Error('Create your smart account first. This action needs a live ERC-4337 account.');
    err.code = 'ACCOUNT_NOT_DEPLOYED';
    throw err;
  }
  const pending = readPendingUserOp(chainId, accountAddress);
  if (!pending?.userOp) {
    const err = new Error('There is no pending signed UserOp in this browser for this account.');
    err.code = 'NO_PENDING_USEROP';
    throw err;
  }
  const userOp = deserializeUserOp(pending.userOp);
  let batchCheck = null;
  if (pending.action === 'contract calls') {
    const calls = decodeAccountCalls(userOp.callData);
    await assertContractCallsPrefund(userOp, calls, chainId, pending.entryPoint);
    await preflightAccountCalls({ client: getPublicClient(chainId), accountAddress, entryPoint: pending.entryPoint, calls });
  }
  if (pending.action === 'batch send') {
    batchCheck = await preflightBatchTransfer({ client: getPublicClient(chainId), accountAddress, entryPoint: pending.entryPoint, callData: userOp.callData });
    await assertBatchNativePrefund(userOp, chainId, pending.entryPoint);
  }
  let submitted;
  try {
    submitted = await submitSignedUserOp({
    walletClient,
    userOp,
    userOpHash: pending.userOpHash,
    ownerAddress,
    chainId,
    entryPoint: pending.entryPoint,
    accountAddress,
    reusedPending: true,
  });
  } catch (error) { if (pending.batch) error.batch = pending.batch; throw error; }
  const { hash, receipt, outcome } = submitted;
  const batchUnconfirmed = batchCheck ? !(await verifyMinedBatchTokens(getPublicClient(chainId), batchCheck.checks, receipt.blockNumber)) : false;
  return {
    batch: pending.batch || null,
    activity: pending.action === 'contract calls' ? decodeNativeActivity(userOp.callData, getChainConfig(chainId).symbol, { chainId, tokens: listWalletTokens(chainId, accountAddress) }) : null,
    batchUnconfirmed,
    txHash: hash,
    receipt,
    userOpHash: pending.userOpHash,
    pending,
    amountQms: pending.amount || '',
    recipientAddress: pending.recipient || '',
    tokenAddress: pending.tokenAddress || '',
    tokenSymbol: pending.symbol || '',
    actualGasUsed: Number(outcome.actualGasUsed || receipt.gasUsed),
    actualGasCost: outcome.actualGasCost || 0n,
  };
}

/**
 * Deploys a new QuantumSafe smart account via AccountFactory.
 */
export async function deploySmartAccount({
  walletClient,
  ownerAddress,
  validatorAddress,
  protection = 'ecdsa',
  merkleRoot,
  expandedPublicKey,
  salt = 0n,
  chainId = DEFAULT_CHAIN_ID,
  onStage,
  storage,
} = {}) {
  const { client, addrs, cfg } = chainCtx(chainId);
  if (!walletClient) throw new Error('Wallet not connected');
  if (!ownerAddress) throw new Error('Owner address is required');
  if (!(await hasCode(addrs.accountFactory, chainId))) {
    throw new Error(`Account factory is not deployed on ${cfg.name}. Redeploy contracts before creating an account.`);
  }

  const choice=signupProtection(protection);
  const initial=validatorSwitchConfig(choice.mode,addrs,ownerAddress,merkleRoot,expandedPublicKey);
  if (usesWots(choice.mode) && (!merkleRoot || /^0x0+$/.test(merkleRoot))) throw new Error('Save your encrypted key backup before creating this account.');
  const factoryValidator=initial.address;
  const initData=initial.initData;

  const predicted = await client.readContract({
    address: addrs.accountFactory,
    abi: QuantumSafeAccountFactoryABI,
    functionName: 'getAddress',
    args: [factoryValidator, initData, salt],
  });

  const stage = (name, extra) => {
    try { onStage?.(name, extra); } catch { /* UI stage paint must not abort deploy */ }
    reportTxStage(name, { ...extra, kind: 'create' });
  };

  if (await checkIsAccountDeployed(predicted, chainId)) {
    clearPendingCreate(ownerAddress, chainId, storage);
    stage('created', { accountAddress: predicted });
    return {
      txHash: null,
      receipt: null,
      accountAddress: predicted,
      alreadyDeployed: true,
    };
  }

  const pending = readPendingCreate(ownerAddress, chainId, storage);
  if (pending?.hash) {
    stage('submitted', { txHash: pending.hash });
    try {
      const receipt = await client.waitForTransactionReceipt({ hash: pending.hash });
      assertMined(receipt, pending.hash, 'Factory createAccount', chainId);
      const recoveredAddress=createdAccountFromReceipt(receipt,addrs.accountFactory)||pending.accountAddress;
      if(recoveredAddress&&await checkIsAccountDeployed(recoveredAddress,chainId)){clearPendingCreate(ownerAddress,chainId,storage);stage('created',{txHash:pending.hash,accountAddress:recoveredAddress});return {txHash:pending.hash,receipt,accountAddress:recoveredAddress,recovered:true};}
      if (await checkIsAccountDeployed(predicted, chainId)) {
        clearPendingCreate(ownerAddress, chainId, storage);
        stage('created', { txHash: pending.hash, accountAddress: predicted });
        return {
          txHash: pending.hash,
          receipt,
          accountAddress: predicted,
          alreadyDeployed: false,
          recovered: true,
        };
      }
      clearPendingCreate(ownerAddress, chainId, storage);
    } catch (err) {
      if (shouldClearFailedPendingCreate(err)) clearPendingCreate(ownerAddress, chainId, storage);
      const e = new Error(
        err?.shortMessage ||
          err?.message ||
          'The previous account-creation transaction did not finish. Check QMS Scan before trying again.'
      );
      e.cause = err;
      e.txHash = pending.hash;
      throw e;
    }
  }

  let deploymentGas;
  try {
    deploymentGas = await preflightAccountDeployment(client, {
      account: walletClient.account || ownerAddress,
      address: addrs.accountFactory,
      abi: QuantumSafeAccountFactoryABI,
      functionName: 'createAccount',
      args: [factoryValidator, initData, salt],
    });
  } catch (err) {
    const e = new Error(
      err?.shortMessage || err?.message || 'Factory createAccount would revert. The smart account was not deployed.'
    );
    e.cause = err;
    throw e;
  }

  let hash;
  try {
    const fees = await walletGasFees(chainId);
    await assertWalletChain(walletClient, chainId);
    stage('approval');
    hash = await walletClient.writeContract({
      address: addrs.accountFactory,
      abi: QuantumSafeAccountFactoryABI,
      functionName: 'createAccount',
      args: [factoryValidator, initData, salt],
      gas: deploymentGas,
      ...fees,
    });
  } catch (err) {
    const e = new Error(
      humanizeFeeError(err) ||
        err?.shortMessage ||
        err?.message ||
        'Factory createAccount was not sent. The smart account was not deployed.'
    );
    e.cause = err;
    throw e;
  }

  writePendingCreate(ownerAddress, chainId, { hash, accountAddress: predicted, salt }, storage);
  stage('submitted', { txHash: hash });

  let receipt;
  try {
    receipt = await client.waitForTransactionReceipt({ hash });
    assertMined(receipt, hash, 'Factory createAccount', chainId);
  } catch (err) {
    if (shouldClearFailedPendingCreate(err)) clearPendingCreate(ownerAddress, chainId, storage);
    if (err?.txHash) throw err;
    const e = new Error(
      err?.shortMessage ||
        err?.message ||
        'Account creation was submitted but confirmation did not finish. Check QMS Scan before trying again.'
    );
    e.cause = err;
    e.txHash = hash;
    throw e;
  }

  const deployedAddress=createdAccountFromReceipt(receipt,addrs.accountFactory,factoryValidator)||predicted;
  if (!(await checkIsAccountDeployed(deployedAddress, chainId))) {
    clearPendingCreate(ownerAddress, chainId, storage);
    const err = new Error(
      `createAccount mined but no bytecode at ${predicted}. The factory did not deploy your smart account. Tx: ${hash}`
    );
    err.txHash = hash;
    throw err;
  }

  clearPendingCreate(ownerAddress, chainId, storage);
  stage('created', { txHash: hash, accountAddress: deployedAddress });

  return {
    txHash: hash,
    receipt,
    accountAddress: deployedAddress,
    alreadyDeployed: false,
  };
}

/**
 * Computes canonical ERC-4337 UserOperation hash offline or via EntryPoint.
 */
export async function computeUserOpHash(userOp, chainId = DEFAULT_CHAIN_ID, entryPointAddress) {
  const { client, addrs } = chainCtx(chainId);
  const ep = entryPointAddress || addrs.entryPoint;
  await assertEntryPointLive(chainId, ep);
  try {
    return await client.readContract({
      address: ep,
      abi: EntryPointABI,
      functionName: 'getUserOpHash',
      args: [userOp],
    });
  } catch (err) {
    const e = new Error(
      'EntryPoint.getUserOpHash failed. Cannot sign this UserOp against a guessed hash. Refresh and try again.'
    );
    e.cause = err;
    throw e;
  }
}

/**
 * Generates test post-quantum WOTS seeds and public key root.
 */
export function generatePQKeyRoot(accountAddress = 'quantum_safe_entropy_key', chainId = DEFAULT_CHAIN_ID) {
  const meta = readBatchMeta(accountAddress, 1, chainId);
  if (meta?.merkleRoot) return meta.merkleRoot;
  const seed = readExistingWotsSeed(accountAddress, 1, chainId);
  if (!seed) {
    const err = new Error('Unlock your quantum key with your passphrase to sign.');
    err.code = 'SEED_LOCKED';
    throw err;
  }
  return buildBatchFromSeed(seed, accountAddress, 1, meta?.protocolVersion ?? 2).merkleRoot;
}

function batchStorageKey(ownerAddress, chainId = DEFAULT_CHAIN_ID) {
  return `quantumsafe_batch_${Number(chainId)}_${ownerAddress.toLowerCase()}`;
}

async function resolveWotsSigningContext(accountAddress, ownerAddress, chainId = DEFAULT_CHAIN_ID, hashBasedValidator) {
  const { client, addrs } = await accountCtx(accountAddress, chainId);
  const validator = await resolveActiveWotsValidator(accountAddress, chainId, hashBasedValidator);
  let expected;
  try {
    expected = await client.readContract({
      address: validator,
      abi: HashBasedValidatorABI,
      functionName: 'pqPublicKeys',
      args: [accountAddress],
    });
  } catch (e) {
    const err = new Error('Could not read the Winternitz OTS public key on this smart account.');
    err.cause = e;
    throw err;
  }
  if (!expected || expected === `0x${'00'.repeat(32)}`) {
    throw new Error('This smart account has no Winternitz OTS key on-chain. Switch to Winternitz OTS first.');
  }

  const match = findWotsBatchForRoot(expected, [accountAddress, ownerAddress], MAX_WOTS_BATCH, chainId);
  if (!match) {
    const err = new Error(
      'This browser does not have the Winternitz OTS seeds that match the key on this smart account. Sends cannot be signed until those local keys are present (they were created when you first enabled Winternitz OTS on this device).'
    );
    err.code = 'WOTS_SEED_MISSING';
    throw err;
  }

  if (match.seedId.toLowerCase() !== accountAddress.toLowerCase()) {
    copyWotsBatch(match.seedId, match.batchNumber, accountAddress, match.batchNumber, chainId);
  }
  markBatchInstalled(match.seedId, match.batchNumber, chainId);
  markBatchInstalled(accountAddress, match.batchNumber, chainId);
  if (ownerAddress) {
    localStorage.setItem(batchStorageKey(ownerAddress, chainId), String(match.batchNumber));
    if (Number(chainId) === DEFAULT_CHAIN_ID) {
      localStorage.setItem(`quantumsafe_batch_${ownerAddress.toLowerCase()}`, String(match.batchNumber));
    }
  }
  return { seedId: accountAddress, batchNumber: match.batchNumber, merkleRoot: expected };
}

async function signUserOp({
  walletClient,
  accountAddress,
  ownerAddress,
  isPq,
  activeMode = 'ecdsa',
  userOp,
  userOpHash,
  chainId = DEFAULT_CHAIN_ID,
  hashBasedValidator,
  nextKeyCommitment,
  actionName = 'action',
  onBeforeEcdsaSign,
  onBeforeSign,
}) {
  const addrs = (await accountCtx(accountAddress, chainId)).addrs;
  const hybrid = !!addrs.hybridValidator && hashBasedValidator?.toLowerCase() === addrs.hybridValidator.toLowerCase();
  const { protocolVersion, keyCount } = await accountCtx(accountAddress,chainId);
  const signingHash=accountSigningHash({protocolVersion,kind:'userOp',chainId,account:accountAddress,entryPoint:addrs.entryPoint,hash:userOpHash});
  const signingMode = activeMode;
  if (usesMlDsa(signingMode)) {
    if (onBeforeSign) await onBeforeSign(userOp);
    userOp.signature = await signMlDsaAccountDigest({walletClient,accountAddress,ownerAddress,chainId,validator:signingMode==='mldsa'?addrs.mlDsaValidator:addrs.hybridMlDsaValidator,mode:signingMode,digest:signingHash,onBeforeEcdsaSign,actionName});
    return null;
  }
  let ecdsaSig;
  if (hybrid) {
    const owner = await getPublicClient(chainId).readContract({ address: hashBasedValidator, abi: ECDSAValidatorABI, functionName: 'owners', args: [accountAddress] });
    ecdsaSig = await signHybridOwner({ walletClient, ownerAddress, registeredOwner: owner, userOpHash: protocolVersion === 3 && nextKeyCommitment ? bindRotationDigest(signingHash,nextKeyCommitment) : signingHash, onBeforeEcdsaSign, actionName });
  }
  if (isPq) {
    const ctx = await resolveWotsSigningContext(accountAddress, ownerAddress, chainId, hashBasedValidator);
    const allowLastLeaf = !!nextKeyCommitment;
    return withWotsAccountLock(chainId, accountAddress, async () => {
      requireSessionSeed(ctx.seedId, ctx.batchNumber, chainId);
      const localBatch = getStoredBatch(ctx.seedId, ctx.batchNumber, chainId, protocolVersion);
      if (
        String(localBatch.merkleRoot || '').toLowerCase() !==
        String(ctx.merkleRoot || '').toLowerCase()
      ) {
        throw wotsRootMismatchError();
      }
      const pick = await selectWotsLeafForHash(accountAddress, chainId, hashBasedValidator, userOpHash, {
        allowLastLeaf,
      });
      const spendArgs = {
        chainId,
        account: accountAddress,
        validator: pick.validator,
        epoch: pick.epoch,
        leafIndex: pick.leafIndex,
        userOpHash,
        batchNumber: ctx.batchNumber,
        keyCount,
      };
      if (pick.reused && pick.signature) {
        userOp.signature = pick.signature;
        return { ...ctx, leafIndex: pick.leafIndex, reused: true, epoch: pick.epoch, validator: pick.validator };
      }
      if (onBeforeSign) await onBeforeSign(userOp);
      markLeafSpent(spendArgs);
      const wotsSignature = signWotsUserOp(ctx.seedId, ctx.batchNumber, pick.leafIndex, signingHash, chainId, {
        nextKeyCommitment,
      });
      const signature = hybrid ? encodeHybridSignature(ecdsaSig, wotsSignature, protocolVersion) : wotsSignature;
      markLeafSpent({ ...spendArgs, signature });
      userOp.signature = signature;
      return { ...ctx, leafIndex: pick.leafIndex, reused: false, epoch: pick.epoch, validator: pick.validator };
    });
  }
  if (onBeforeSign) await onBeforeSign(userOp);
  if (typeof onBeforeEcdsaSign === 'function') {
    await onBeforeEcdsaSign(actionName);
  }
  userOp.signature = await walletClient.signMessage({
    account: walletClient.account || ownerAddress,
    message: { raw: signingHash },
  });
  return null;
}

async function maybeClearPendingAfterNonce(accountAddress, chainId, entryPoint) {
  const pending = readPendingUserOp(chainId, accountAddress);
  if (!pending) return;
  const current = await getNonceOrThrow(accountAddress, chainId, entryPoint || pending.entryPoint);
  if (BigInt(current) > BigInt(pending.userOp.nonce)) {
    clearPendingUserOp(chainId, accountAddress);
  }
}

async function prepareAndSignUserOp({
  walletClient,
  accountAddress,
  ownerAddress,
  isPq,
  callData,
  callGasLimit,
  verificationGasLimit,
  preVerificationGas,
  paymasterAndData,
  chainId = DEFAULT_CHAIN_ID,
  entryPointAddress,
  hashBasedValidator,
  nextKeyCommitment,
  actionName,
  onBeforeEcdsaSign,
  skipPaymasterCheck = false,
  nextBatch = null,
  nextKeyRoot = null,
  pendingMeta = null,
  onBeforeSign,
  sessionKeyAddress = null,
}) {
  const { addrs } = await accountCtx(accountAddress, chainId);
  const activeValidatorOnChain = await getActiveValidator(accountAddress, chainId);
  if (!activeValidatorOnChain) throw new Error('Could not read the active validator. Refresh before signing.');
  const activeMode = detectValidatorMode(activeValidatorOnChain, addrs);
  if (![addrs.ecdsaValidator,addrs.hashBasedValidator,addrs.hybridValidator,addrs.mlDsaValidator,addrs.hybridMlDsaValidator].filter(Boolean).some(address=>address.toLowerCase()===activeValidatorOnChain.toLowerCase())) throw new Error('This protection module belongs to another account generation. Refresh before signing.');
  if (!sessionKeyAddress && activeMode === 'hybrid') {
    isPq = true;
    hashBasedValidator = addrs.hybridValidator;
    verificationGasLimit = verificationGasLimit > 650000n ? verificationGasLimit : 650000n;
  }
  const protocol = await accountCtx(accountAddress,chainId);
  if (activeMode === 'unknown' && !sessionKeyAddress) throw new Error('Unsupported active protection. Refresh before signing.');
  if (!sessionKeyAddress) isPq=usesWots(activeMode);
  if (isPq) { hashBasedValidator=activeValidatorOnChain; if (protocol.protocolVersion === 3) verificationGasLimit=verificationGasLimit > 3000000n ? verificationGasLimit : 3000000n; }
  if (!sessionKeyAddress && usesMlDsa(activeMode)) {
    const minimum = mlDsaVerificationGas(activeMode);
    verificationGasLimit = verificationGasLimit > minimum ? verificationGasLimit : minimum;
    const calldataBudget = 60000n + BigInt((callData.length-2)/2 + 2485)*16n;
    preVerificationGas = preVerificationGas > calldataBudget ? preVerificationGas : calldataBudget;
  }
  if (callData.length > 41090) { const calldataBudget = 60000n + BigInt((callData.length-2)/2 + 2485)*16n; preVerificationGas = preVerificationGas > calldataBudget ? preVerificationGas : calldataBudget; }
  const ep = entryPointAddress || addrs.entryPoint;
  if (sessionKeyAddress && readPendingUserOp(chainId, accountAddress)) throw new Error('Resolve the pending primary UserOp before using a session key.');
  // Check before nonce lookup, wallet approval, or spending a local WOTS leaf.
  await assertAccountRoute(() => getAccountEntryPoint(accountAddress, chainId), ep);
  if (sessionKeyAddress) isPq = false;
  const nonce = await getNonceOrThrow(accountAddress, chainId, ep);
  let previousKeyUsed = false;

  if (isPq) {
    const pending = readPendingUserOp(chainId, accountAddress);
    const base = await readLiveBaseFee(chainId);
    const decision = resolvePendingUserOp({
      pending,
      chainId,
      account: accountAddress,
      nonce,
      callData,
      currentNonce: nonce,
      baseFee: base,
      entryPoint: ep,
      minVerificationGasLimit: verificationGasLimit,
    });
    if (decision.action === 'clear-and-sign') {
      clearPendingUserOp(chainId, accountAddress);
    } else if (decision.action === 'fee-stale') {
      throw pendingFeeStaleError();
    } else if (decision.action === 'resubmit') {
      const reused = deserializeUserOp(decision.pending.userOp);
      await ensureUserOpCanPay(reused, chainId, { skipPaymasterCheck: true, entryPointAddress: ep });
      return {
        userOp: reused,
        userOpHash: decision.pending.userOpHash,
        reusedPending: true,
        previousKeyUsed: false,
        entryPoint: decision.pending.entryPoint || ep,
        nextBatch: decision.pending.nextBatch ?? null,
        nextKeyRoot: decision.pending.nextKeyRoot ?? null,
      };
    } else if (decision.previousKeyUsed) {
      previousKeyUsed = true;
    }
  }

  const fees = await userOpGasFees(chainId);
  const userOp = {
    sender: accountAddress,
    nonce,
    initCode: '0x',
    callData,
    callGasLimit,
    verificationGasLimit,
    preVerificationGas,
    ...fees,
    paymasterAndData: paymasterAndData || '0x',
    signature: '0x',
  };
  await ensureUserOpCanPay(userOp, chainId, { skipPaymasterCheck, entryPointAddress: ep });
  // Rotation execution depends on the commitment installed during validation.
  // Other calls can be simulated before any primary or session signature exists.
  if (!nextKeyCommitment) await preflightAccountCall(getPublicClient(chainId), userOp, ep);
  await assertWalletChain(walletClient, chainId);
  const userOpHash = await computeUserOpHash(userOp, chainId, ep);
  let signedMeta = null;
  if (sessionKeyAddress) {
    if (!(await getSessionKeysSupport(accountAddress, chainId))) throw new Error('Session keys are available on v2 deploy.');
    const state = await getSessionKeyState(accountAddress, sessionKeyAddress, chainId);
    const decoded = decodeSessionNativeCall(userOp.callData);
    const gasCost = userOp.paymasterAndData.length >= 42 ? 0n : userOpGasLimit(userOp) * userOp.maxFeePerGas;
    const check = sessionEligibility({ session: state, account: accountAddress, recipient: decoded.target, value: decoded.value, gasCost });
    if (!check.eligible) throw new Error(check.reason);
    userOp.signature = await signSessionUserOp({ chainId, account: accountAddress, keyAddress: sessionKeyAddress, userOpHash });
  } else {
    signedMeta = await signUserOp({
      walletClient,
      accountAddress,
      ownerAddress,
      isPq,
      activeMode,
      userOp,
      userOpHash,
      chainId,
      hashBasedValidator,
      nextKeyCommitment,
      actionName,
      onBeforeEcdsaSign,
      onBeforeSign,
    });
  }
  if (isPq) {
    writePendingUserOp({
      userOp,
      chainId,
      entryPoint: ep,
      account: accountAddress,
      validator: signedMeta?.validator || hashBasedValidator || addrs.hashBasedValidator,
      epoch: signedMeta?.epoch ?? 0,
      leafIndex: signedMeta?.leafIndex,
      userOpHash,
      action: actionName || '',
      nextBatch,
      nextKeyRoot,
      ...(pendingMeta || {}),
    });
  }
  return {
    userOp,
    userOpHash,
    reusedPending: false,
    previousKeyUsed,
    previousKeyUsedNote: previousKeyUsed ? previousKeyUsedMessage() : '',
    entryPoint: ep,
    nextBatch,
    nextKeyRoot,
  };
}

async function submitSignedUserOp({
  walletClient,
  userOp,
  userOpHash,
  ownerAddress,
  chainId,
  entryPoint,
  accountAddress,
  reusedPending,
  minedLabel = 'EntryPoint.handleOps',
}) {
  const { client } = await accountCtx(accountAddress, chainId);
  entryPoint = entryPoint || (await accountCtx(accountAddress, chainId)).addrs.entryPoint;
  const beneficiary = walletClient.account?.address || ownerAddress;
  await ensureUserOpCanPay(userOp, chainId, { skipPaymasterCheck: true, entryPointAddress: entryPoint });
  try {
    const hash = await submitHandleOps(walletClient, userOp, beneficiary, chainId, entryPoint);
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (receiptFailed(receipt)) {
      let reason = '';
      try {
        await simulateHandleOps(walletClient, userOp, beneficiary, chainId, entryPoint);
      } catch (simErr) {
        reason = simErr?.message || '';
      }
      if (accountAddress && isDoomedWotsSignature(reason)) {
        clearPendingUserOp(chainId, accountAddress);
      }
      const outcome = readUserOpOutcome(receipt, userOpHash, entryPoint);
      failUserOp({ hash, userOpHash, receipt, outcome, reason });
    }
    const outcome = readUserOpOutcome(receipt, userOpHash, entryPoint);
    if (!outcome.found || !outcome.success) {
      if (receiptFailed(receipt) && accountAddress) {
        clearPendingUserOp(chainId, accountAddress);
      }
      let reason = '';
      if (receiptFailed(receipt)) {
        try {
          await simulateHandleOps(walletClient, userOp, beneficiary, chainId, entryPoint);
        } catch (simErr) {
          reason = simErr?.message || '';
        }
      }
      failUserOp({ hash, userOpHash, receipt, outcome, reason });
    }
    const pending=readPendingUserOp(chainId,accountAddress);
    if(!pending||pending.userOpHash===userOpHash)clearPendingUserOp(chainId,accountAddress);
    reportTxStage('success', { txHash: hash });
    return { hash, receipt, outcome };
  } catch (err) {
    if (reusedPending && isUnderpricedFeeError(err)) {
      throw pendingFeeStaleError();
    }
    for (let i = 0; i < 4; i += 1) {
      await sleep(1500);
      const landed = await findLandedUserOp({ userOpHash, chainId, entryPoint });
      if (landed.found && landed.success) {
        const pending=readPendingUserOp(chainId,accountAddress);
        if(!pending||pending.userOpHash===userOpHash)clearPendingUserOp(chainId,accountAddress);
        const recoveredHash = landed.txHash || err?.txHash;
        const recoveredReceipt = await client.waitForTransactionReceipt({ hash: recoveredHash });
        reportTxStage('success', { txHash: recoveredHash });
        return {
          hash: recoveredHash,
          receipt: recoveredReceipt,
          outcome: landed,
        };
      }
      if (landed.found && !landed.success) {
        failUserOp({ hash: landed.txHash, userOpHash, receipt: null, outcome: landed });
      }
    }
    try {
      await maybeClearPendingAfterNonce(accountAddress, chainId, entryPoint);
    } catch {
      /* keep pending if nonce is unchanged */
    }
    throw err;
  }
}

/**
 * Switches the active validator on a smart account via UserOperation.
 */
export async function switchValidator({
  walletClient,
  accountAddress,
  ownerAddress,
  newValidator = 'pq', // 'ecdsa', 'hybrid', or 'pq'
  usePaymaster = true,
  chainId = DEFAULT_CHAIN_ID,
  pqBatch = null,
  onBeforeEcdsaSign,
}) {
  const { client, addrs } = await accountCtx(accountAddress, chainId);
  if (!walletClient) throw new Error('Wallet not connected');
  await assertLiveSmartAccount({ ownerAddress, accountAddress, chainId });

  const currentValOnChain = await getActiveValidator(accountAddress, chainId);
  const isCurrentPq =
    usesWots(detectValidatorMode(currentValOnChain, addrs));
  const targetIsPq = usesWots(newValidator);
  if (newValidator === 'hybrid' && !hybridAvailable(addrs)) throw new Error('Hybrid is available on v2 deploy');
  if (newValidator === detectValidatorMode(currentValOnChain, addrs)) {
    const err = new Error(
      targetIsPq
        ? 'Winternitz OTS is already the active validator on this smart account.'
        : 'ECDSA is already the active validator on this smart account.'
    );
    err.code = 'ALREADY_ACTIVE';
    throw err;
  }

  const mlDsaConfig = usesMlDsa(newValidator) ? validatorSwitchConfig(newValidator,addrs,ownerAddress,null,pqBatch?.expandedPublicKey) : null;
  const targetValidatorAddress = mlDsaConfig?.address || (newValidator === 'hybrid' ? addrs.hybridValidator : targetIsPq ? addrs.hashBasedValidator : addrs.ecdsaValidator);

  let initData;
  let preparedPq = pqBatch;
  if (mlDsaConfig) { initData = mlDsaConfig.initData; } else if (targetIsPq) {
    if (!preparedPq?.merkleRoot) {
      preparedPq = await prepareNextPqBatch({ accountAddress, ownerAddress, chainId });
    }
    initData = validatorSwitchConfig(newValidator, addrs, ownerAddress, preparedPq.merkleRoot).initData;
  } else {
    initData = encodeAbiParameters([{ type: 'address' }], [ownerAddress]);
  }

  const switchCallData = encodeFunctionData({
    abi: QuantumSafeAccountABI,
    functionName: 'setValidator',
    args: [targetValidatorAddress, initData],
  });

  if (isCurrentPq) {
    const pending = readPendingUserOp(chainId, accountAddress);
    const retrying =
      pending &&
      String(pending.userOp?.callData || '').toLowerCase() === String(switchCallData).toLowerCase();
    if (!retrying) {
      const budget = await getAvailableWotsLeaves(accountAddress, chainId);
      if (!budget.ledgerDamaged && budget.remaining === 1) {
        throw lastLeafReservedError();
      }
    }
  }

  const prepared = await prepareAndSignUserOp({
    walletClient,
    accountAddress,
    ownerAddress,
    isPq: isCurrentPq,
    callData: switchCallData,
    callGasLimit: 400000n,
    verificationGasLimit: isCurrentPq ? PQ_VERIFICATION_GAS : 300000n,
    preVerificationGas: 60000n,
    paymasterAndData: usePaymaster ? addrs.basicPaymaster : '0x',
    chainId,
    actionName: 'switch validator',
    onBeforeEcdsaSign,
    skipPaymasterCheck: !usePaymaster,
  });
  const { userOp, userOpHash } = prepared;

  const { hash, receipt } = await submitSignedUserOp({
    walletClient,
    userOp,
    userOpHash,
    ownerAddress,
    chainId,
    entryPoint: prepared.entryPoint,
    accountAddress,
    reusedPending: prepared.reusedPending,
  });

  const onChain = await getActiveValidator(accountAddress, chainId);
  if (onChain?.toLowerCase() !== targetValidatorAddress.toLowerCase()) {
    const err = new Error(
      'handleOps succeeded but the account still reports the previous validator. Refresh and check the explorer.'
    );
    err.txHash = hash;
    throw err;
  }

  if (targetIsPq && preparedPq?.batchNumber) {
    const firstInstall = !wasBatchInstalled(accountAddress, preparedPq.batchNumber, chainId);
    markBatchInstalled(accountAddress, preparedPq.batchNumber, chainId);
    if (firstInstall) clearIncompleteAfterNewBatchLanded(chainId, accountAddress);
  }

  return {
    txHash: hash,
    receipt,
    userOpHash,
    targetValidator: targetValidatorAddress,
    targetScheme: newValidator,
    nextBatch: preparedPq?.batchNumber || null,
    merkleRoot: preparedPq?.merkleRoot || null,
    previousKeyUsed: !!prepared.previousKeyUsed,
    previousKeyUsedNote: prepared.previousKeyUsed ? previousKeyUsedMessage() : '',
  };
}

/* ============================================================================
 * QuantumSafe v2 helpers:
 * - Account version detection (graceful v1/v2 coexistence)
 * - 24-hour timelocked validator switch (propose / execute / cancel)
 * - Offline PQ recovery leaves (generate backup, commit root, recover root)
 * ============================================================================ */

export async function getAccountVersion(accountAddress, chainId = DEFAULT_CHAIN_ID) {
  if (!accountAddress) return { version: '', isV2: false };
  const { client } = await accountCtx(accountAddress, chainId);
  try {
    const version = await client.readContract({
      address: accountAddress,
      abi: QuantumSafeAccountABI,
      functionName: 'VERSION',
    });
    const text = String(version || '');
    return { version: text, isV2: isV2AccountVersion(text) };
  } catch {
    return { version: '', isV2: false };
  }
}

export async function getSessionKeysSupport(accountAddress, chainId = DEFAULT_CHAIN_ID) {
  const { version } = await getAccountVersion(accountAddress, chainId);
  if (!supportsSessionKeys(version, 1)) return false;
  try {
    const capability = await getPublicClient(chainId).readContract({ address: accountAddress, abi: QuantumSafeAccountABI, functionName: 'SESSION_KEYS_VERSION' });
    return supportsSessionKeys(version, capability);
  } catch { return false; }
}

export async function getSessionKeyState(accountAddress, keyAddress, chainId = DEFAULT_CHAIN_ID) {
  const client = getPublicClient(chainId);
  const [raw, gasReserved] = await Promise.all([
    client.readContract({ address: accountAddress, abi: QuantumSafeAccountABI, functionName: 'getSessionKey', args: [keyAddress] }),
    client.readContract({ address: accountAddress, abi: QuantumSafeAccountABI, functionName: 'sessionGasReserved', args: [keyAddress] }),
  ]);
  const local = listLocalSessionKeys(chainId, accountAddress).find((s) => s.keyAddress.toLowerCase() === keyAddress.toLowerCase());
  return { ...normalizeSessionKey(raw, gasReserved), keyAddress, hasPrivateKey: !!local?.hasPrivateKey };
}

export async function fetchSessionKeysSnapshot(accountAddress, chainId = DEFAULT_CHAIN_ID) {
  if (!accountAddress || !(await getSessionKeysSupport(accountAddress, chainId))) return { supported: false, keys: [] };
  const keys = await Promise.all(listLocalSessionKeys(chainId, accountAddress).map(async (local) => {
    try { return { ...local, ...await getSessionKeyState(accountAddress, local.keyAddress, chainId) }; }
    catch { return { ...local, active: false, readError: true }; }
  }));
  return { supported: true, keys };
}

function decodeSessionNativeCall(callData) {
  const decoded = decodeFunctionData({ abi: QuantumSafeAccountABI, data: callData });
  if (decoded.functionName !== 'execute' || decoded.args[2] !== '0x' || callData.length !== 266) throw new Error('Session keys support canonical native transfers only.');
  return { target: decoded.args[0], value: decoded.args[1] };
}

export async function manageSessionKey({ walletClient, accountAddress, ownerAddress, keyAddress, policy, revoke = false, usePaymaster = true, chainId = DEFAULT_CHAIN_ID, onBeforeEcdsaSign }) {
  if (!walletClient) throw new Error('Wallet not connected');
  await assertLiveSmartAccount({ ownerAddress, accountAddress, chainId });
  if (!(await getSessionKeysSupport(accountAddress, chainId))) throw new Error('Session keys are available on v2 deploy.');
  const { addrs } = await accountCtx(accountAddress, chainId);
  const args = revoke ? [keyAddress] : (() => {
    const p = validateSessionPolicy(policy, accountAddress);
    return [keyAddress, p.validAfter, p.validUntil, p.maxPerTx, p.maxTotal, p.allowedTarget];
  })();
  const callData = encodeFunctionData({ abi: QuantumSafeAccountABI, functionName: revoke ? 'revokeSessionKey' : 'addSessionKey', args });
  const isPq = usesWots(detectValidatorMode(await getActiveValidator(accountAddress, chainId), addrs));
  const prepared = await prepareAndSignUserOp({
    walletClient, accountAddress, ownerAddress, isPq, callData,
    callGasLimit: 250000n, verificationGasLimit: isPq ? PQ_VERIFICATION_GAS : ECDSA_VERIFICATION_GAS,
    preVerificationGas: 60000n, paymasterAndData: usePaymaster ? addrs.basicPaymaster : '0x',
    chainId, onBeforeEcdsaSign, actionName: revoke ? 'revoke session key' : 'authorize session key', skipPaymasterCheck: !usePaymaster,
  });
  const result = await submitSignedUserOp({ walletClient, userOp: prepared.userOp, userOpHash: prepared.userOpHash, ownerAddress, chainId, entryPoint: prepared.entryPoint, accountAddress, reusedPending: prepared.reusedPending });
  return { txHash: result.hash, userOpHash: prepared.userOpHash, receipt: result.receipt, keyAddress };
}

export async function getPendingValidatorSwitch(accountAddress, chainId = DEFAULT_CHAIN_ID) {
  if (!accountAddress) return { supported: false, pending: null };
  const { client, addrs } = await accountCtx(accountAddress, chainId);
  let raw;
  try {
    raw = await client.readContract({
      address: accountAddress,
      abi: QuantumSafeAccountABI,
      functionName: 'pendingValidatorSwitch',
    });
  } catch {
    return { supported: false, pending: null };
  }
  const normalized = normalizePendingValidatorSwitch(raw, {
    hashBasedValidator: addrs.hashBasedValidator,
    ecdsaValidator: addrs.ecdsaValidator,
    hybridValidator: addrs.hybridValidator,
    mlDsaValidator: addrs.mlDsaValidator, hybridMlDsaValidator: addrs.hybridMlDsaValidator,
  });
  if (!normalized) {
    return { supported: true, pending: null };
  }
  const local = readPendingSwitchRecord(chainId, accountAddress);
  const localMatches =
    local &&
    String(local.newValidator || '').toLowerCase() === normalized.newValidator.toLowerCase() &&
    String(local.initDataHash || '').toLowerCase() === normalized.initDataHash.toLowerCase() &&
    (!local.initData || verifyInitDataMatchesHash(local.initData, normalized.initDataHash));

  return {
    supported: true,
    pending: {
      ...normalized,
      initData: localMatches ? local.initData || '' : '',
      batchNumber: localMatches ? local.batchNumber ?? null : null,
      merkleRoot: localMatches ? local.merkleRoot || null : null,
      proposedAt: localMatches ? local.proposedAt || null : null,
    },
  };
}

export async function getRecoveryStateOnChain(
  accountAddress,
  chainId = DEFAULT_CHAIN_ID,
  hashBasedValidator,
  {includeLeaves=true}={}
) {
  if (!accountAddress) {
    return {
      supported: false,
      state: normalizeRecoveryState(null),
      usedLeaves: [],
    };
  }
  const { client, addrs, keyCount: MAX_WOTS_LEAVES } = await accountCtx(accountAddress, chainId);
  const validator = await resolveActiveWotsValidator(accountAddress, chainId, hashBasedValidator);
  let raw;
  try {
    raw = await client.readContract({
      address: validator,
      abi: HashBasedValidatorABI,
      functionName: 'getRecoveryState',
      args: [accountAddress],
    });
  } catch {
    return {
      supported: false,
      state: normalizeRecoveryState(null),
      usedLeaves: [],
    };
  }
  const state = normalizeRecoveryState(raw, MAX_WOTS_LEAVES);
  const usedLeaves = state.configured&&includeLeaves?await Promise.all(Array.from({length:MAX_WOTS_LEAVES},async(_,i)=>{
    try{return !!(await client.readContract({address:validator,abi:HashBasedValidatorABI,functionName:'usedRecoveryLeaves',args:[accountAddress,BigInt(state.recoveryEpoch),BigInt(i)]}));}catch{return null;}
  })):[];
  return { supported: true, state, usedLeaves };
}

export async function proposeValidatorSwitch({
  walletClient,
  accountAddress,
  ownerAddress,
  newValidator = 'pq',
  usePaymaster = true,
  chainId = DEFAULT_CHAIN_ID,
  pqBatch = null,
  onBeforeEcdsaSign,
}) {
  const { addrs } = await accountCtx(accountAddress, chainId);
  if (!walletClient) throw new Error('Wallet not connected');
  await assertLiveSmartAccount({ ownerAddress, accountAddress, chainId });

  const currentValOnChain = await getActiveValidator(accountAddress, chainId);
  const isCurrentPq =
    usesWots(detectValidatorMode(currentValOnChain, addrs));
  const targetIsPq = usesWots(newValidator);
  if (newValidator === 'hybrid' && !hybridAvailable(addrs)) throw new Error('Hybrid is available on v2 deploy');
  if (newValidator === detectValidatorMode(currentValOnChain, addrs)) {
    const err = new Error(
      targetIsPq
        ? 'Winternitz OTS is already the active validator on this smart account.'
        : 'ECDSA is already the active validator on this smart account.'
    );
    err.code = 'ALREADY_ACTIVE';
    throw err;
  }

  const mlDsaConfig = usesMlDsa(newValidator) ? validatorSwitchConfig(newValidator,addrs,ownerAddress,null,pqBatch?.expandedPublicKey) : null;
  const targetValidatorAddress = mlDsaConfig?.address || (newValidator === 'hybrid' ? addrs.hybridValidator : targetIsPq ? addrs.hashBasedValidator : addrs.ecdsaValidator);

  let initData;
  let preparedPq = pqBatch;
  if (mlDsaConfig) { initData = mlDsaConfig.initData; } else if (targetIsPq) {
    if (!preparedPq?.merkleRoot) {
      preparedPq = await prepareNextPqBatch({ accountAddress, ownerAddress, chainId });
    }
    initData = validatorSwitchConfig(newValidator, addrs, ownerAddress, preparedPq.merkleRoot).initData;
  } else {
    initData = encodeAbiParameters([{ type: 'address' }], [ownerAddress]);
  }

  const callData = encodeFunctionData({
    abi: QuantumSafeAccountABI,
    functionName: 'proposeValidatorSwitch',
    args: [targetValidatorAddress, initData],
  });

  if (isCurrentPq) {
    const pending = readPendingUserOp(chainId, accountAddress);
    const retrying =
      pending &&
      String(pending.userOp?.callData || '').toLowerCase() === String(callData).toLowerCase();
    if (!retrying) {
      const budget = await getAvailableWotsLeaves(accountAddress, chainId);
      if (!budget.ledgerDamaged && budget.remaining === 1) {
        throw lastLeafReservedError();
      }
    }
  }

  const prepared = await prepareAndSignUserOp({
    walletClient,
    accountAddress,
    ownerAddress,
    isPq: isCurrentPq,
    callData,
    callGasLimit: 250000n,
    verificationGasLimit: isCurrentPq ? PQ_VERIFICATION_GAS : 300000n,
    preVerificationGas: 60000n,
    paymasterAndData: usePaymaster ? addrs.basicPaymaster : '0x',
    chainId,
    actionName: 'propose validator switch',
    onBeforeEcdsaSign,
    skipPaymasterCheck: !usePaymaster,
  });

  const { hash, receipt } = await submitSignedUserOp({
    walletClient,
    userOp: prepared.userOp,
    userOpHash: prepared.userOpHash,
    ownerAddress,
    chainId,
    entryPoint: prepared.entryPoint,
    accountAddress,
    reusedPending: prepared.reusedPending,
  });

  const pendingRes = await getPendingValidatorSwitch(accountAddress, chainId);
  const executeAfter = pendingRes.pending?.executeAfter || Math.floor(Date.now() / 1000) + 86400;

  writePendingSwitchRecord({
    chainId,
    account: accountAddress,
    newValidator: targetValidatorAddress,
    initData,
    initDataHash: pendingRes.pending?.initDataHash,
    executeAfter,
    targetScheme: newValidator,
    batchNumber: targetIsPq ? preparedPq?.batchNumber ?? null : null,
    merkleRoot: targetIsPq ? preparedPq?.merkleRoot ?? null : null,
  });

  const mergedPending = await getPendingValidatorSwitch(accountAddress, chainId);
  return {
    txHash: hash,
    receipt,
    userOpHash: prepared.userOpHash,
    proposed: true,
    pending: mergedPending.pending,
    targetValidator: targetValidatorAddress,
    nextBatch: preparedPq?.batchNumber || null,
    merkleRoot: preparedPq?.merkleRoot || null,
    previousKeyUsed: !!prepared.previousKeyUsed,
    previousKeyUsedNote: prepared.previousKeyUsed ? previousKeyUsedMessage() : '',
  };
}

function resolvePendingSwitchInitData({
  pending,
  accountAddress,
  ownerAddress,
  chainId,
}) {
  if (pending.initData && verifyInitDataMatchesHash(pending.initData, pending.initDataHash)) {
    return {
      initData: pending.initData,
      batchNumber: pending.batchNumber ?? null,
      merkleRoot: pending.merkleRoot || null,
    };
  }
  if (pending.targetScheme === 'ecdsa' && ownerAddress) {
    const candidate = encodeAbiParameters([{ type: 'address' }], [ownerAddress]);
    if (verifyInitDataMatchesHash(candidate, pending.initDataHash)) {
      return { initData: candidate, batchNumber: null, merkleRoot: null };
    }
  }
  if (usesMlDsa(pending.targetScheme)) {
    for (const record of exportMlDsaRecords([accountAddress,ownerAddress],chainId)) {
      const candidate=validatorSwitchConfig(pending.targetScheme,getContractAddresses(chainId),ownerAddress,null,expandMlDsaPublicKey(hexToBytes(record.publicKey))).initData;
      if (verifyInitDataMatchesHash(candidate,pending.initDataHash)) return {initData:candidate,batchNumber:null,merkleRoot:null};
    }
  }
  if (usesWots(pending.targetScheme)) {
    const ids = [accountAddress, ownerAddress].filter(Boolean);
    for (const id of ids) {
      const batches = listWotsBatches([id], MAX_WOTS_BATCH, chainId);
      for (const b of batches) {
        const meta = readBatchMeta(id, b.batchNumber, chainId);
        if (!meta?.merkleRoot) continue;
        const candidate = validatorSwitchConfig(pending.targetScheme, getContractAddresses(chainId), ownerAddress, meta.merkleRoot).initData;
        if (verifyInitDataMatchesHash(candidate, pending.initDataHash)) {
          return {
            initData: candidate,
            batchNumber: b.batchNumber,
            merkleRoot: meta.merkleRoot,
          };
        }
      }
    }
  }
  const err = new Error(
    'This browser does not have the exact initialization data matching the pending validator switch. Execute it from the browser where you proposed it, or cancel and propose again.'
  );
  err.code = 'PENDING_SWITCH_INITDATA_MISSING';
  throw err;
}

export async function executeValidatorSwitch({
  walletClient,
  accountAddress,
  ownerAddress,
  usePaymaster = true,
  chainId = DEFAULT_CHAIN_ID,
  onBeforeEcdsaSign,
}) {
  const { addrs } = await accountCtx(accountAddress, chainId);
  if (!walletClient) throw new Error('Wallet not connected');
  await assertLiveSmartAccount({ ownerAddress, accountAddress, chainId });

  const { supported, pending } = await getPendingValidatorSwitch(accountAddress, chainId);
  if (!supported || !pending) {
    const err = new Error('There is no pending validator switch on this smart account.');
    err.code = 'NO_PENDING_SWITCH';
    throw err;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (nowSec < pending.executeAfter) {
    const err = new Error(
      `This validator switch is still timelocked until ${new Date(pending.executeAfter * 1000).toLocaleString()}.`
    );
    err.code = 'TIMELOCK_NOT_READY';
    throw err;
  }

  const resolved = resolvePendingSwitchInitData({
    pending,
    accountAddress,
    ownerAddress,
    chainId,
  });

  const currentValOnChain = await getActiveValidator(accountAddress, chainId);
  const isCurrentPq =
    usesWots(detectValidatorMode(currentValOnChain, addrs));
  const targetScheme = detectValidatorMode(pending.newValidator, addrs);
  const targetIsPq = usesWots(targetScheme);

  let nextKeyCommitment = null;
  let nextBatch = null;
  let nextKeyRoot = null;
  if (isCurrentPq) {
    const budget = await getAvailableWotsLeaves(accountAddress, chainId);
    if (!budget.ledgerDamaged && budget.remaining === 1) {
      // Last PQ leaf requires nextKeyCommitment to avoid locking the account.
      const prepNext = await prepareNextPqBatch({ accountAddress, ownerAddress, chainId });
      nextKeyCommitment = prepNext.merkleRoot;
      nextBatch = prepNext.batchNumber;
      nextKeyRoot = prepNext.merkleRoot;
    }
  }

  const callData = encodeFunctionData({
    abi: QuantumSafeAccountABI,
    functionName: 'executeValidatorSwitch',
    args: [pending.newValidator, resolved.initData],
  });

  const prepared = await prepareAndSignUserOp({
    walletClient,
    accountAddress,
    ownerAddress,
    isPq: isCurrentPq,
    callData,
    callGasLimit: usesMlDsa(targetScheme) ? (await getPublicClient(chainId).estimateGas({account:addrs.entryPoint,to:accountAddress,data:callData}))*12n/10n+30000n : 400000n,
    verificationGasLimit: isCurrentPq ? PQ_VERIFICATION_GAS : 300000n,
    preVerificationGas: 60000n,
    paymasterAndData: usePaymaster ? addrs.basicPaymaster : '0x',
    chainId,
    nextKeyCommitment,
    nextBatch,
    nextKeyRoot,
    actionName: 'execute validator switch',
    onBeforeEcdsaSign,
    skipPaymasterCheck: !usePaymaster,
  });

  const { hash, receipt } = await submitSignedUserOp({
    walletClient,
    userOp: prepared.userOp,
    userOpHash: prepared.userOpHash,
    ownerAddress,
    chainId,
    entryPoint: prepared.entryPoint,
    accountAddress,
    reusedPending: prepared.reusedPending,
  });

  // The successful matching UserOperation already confirms activation. Refresh independently.
  clearPendingSwitchRecord(chainId, accountAddress);

  if (targetIsPq && resolved.batchNumber) {
    const firstInstall = !wasBatchInstalled(accountAddress, resolved.batchNumber, chainId);
    markBatchInstalled(accountAddress, resolved.batchNumber, chainId);
    if (firstInstall) clearIncompleteAfterNewBatchLanded(chainId, accountAddress);
  }

  return {
    txHash: hash,
    receipt,
    userOpHash: prepared.userOpHash,
    targetValidator: pending.newValidator,
    targetScheme,
    nextBatch: targetIsPq ? resolved.batchNumber : null,
    merkleRoot: targetIsPq ? resolved.merkleRoot : null,
    previousKeyUsed: !!prepared.previousKeyUsed,
    previousKeyUsedNote: prepared.previousKeyUsed ? previousKeyUsedMessage() : '',
  };
}

export async function cancelValidatorSwitch({
  walletClient,
  accountAddress,
  ownerAddress,
  usePaymaster = true,
  chainId = DEFAULT_CHAIN_ID,
  onBeforeEcdsaSign,
}) {
  const { addrs } = await accountCtx(accountAddress, chainId);
  if (!walletClient) throw new Error('Wallet not connected');
  await assertLiveSmartAccount({ ownerAddress, accountAddress, chainId });

  const currentValOnChain = await getActiveValidator(accountAddress, chainId);
  const isCurrentPq =
    usesWots(detectValidatorMode(currentValOnChain, addrs));

  const callData = encodeFunctionData({
    abi: QuantumSafeAccountABI,
    functionName: 'cancelValidatorSwitch',
    args: [],
  });

  const prepared = await prepareAndSignUserOp({
    walletClient,
    accountAddress,
    ownerAddress,
    isPq: isCurrentPq,
    callData,
    callGasLimit: 200000n,
    verificationGasLimit: isCurrentPq ? PQ_VERIFICATION_GAS : 300000n,
    preVerificationGas: 60000n,
    paymasterAndData: usePaymaster ? addrs.basicPaymaster : '0x',
    chainId,
    actionName: 'cancel validator switch',
    onBeforeEcdsaSign,
    skipPaymasterCheck: !usePaymaster,
  });

  const { hash, receipt } = await submitSignedUserOp({
    walletClient,
    userOp: prepared.userOp,
    userOpHash: prepared.userOpHash,
    ownerAddress,
    chainId,
    entryPoint: prepared.entryPoint,
    accountAddress,
    reusedPending: prepared.reusedPending,
  });

  clearPendingSwitchRecord(chainId, accountAddress);

  return {
    txHash: hash,
    receipt,
    userOpHash: prepared.userOpHash,
    canceled: true,
    previousKeyUsed: !!prepared.previousKeyUsed,
    previousKeyUsedNote: prepared.previousKeyUsed ? previousKeyUsedMessage() : '',
  };
}

export async function generateRecoveryBackup({
  accountAddress,
  chainId = DEFAULT_CHAIN_ID,
  passphrase,
  hashBasedValidator,
}) {
  const { addrs } = await accountCtx(accountAddress, chainId);
  const validator = await resolveActiveWotsValidator(accountAddress, chainId, hashBasedValidator);
  const seedHex = randomSeedHex();
  const {protocolVersion}=await accountCtx(accountAddress,chainId);
  const batch = buildBatchFromSeed(seedHex, accountAddress || 'recovery', 1, protocolVersion);
  const encryptedSeed = await encryptSeedHex(seedHex, passphrase);
  const backupDoc = createRecoveryBackupDocument({
    chainId,
    account: accountAddress,
    validator,
    recoveryRoot: batch.merkleRoot,
    protocolVersion,
    encryptedSeed,
  });
  return { recoveryRoot: batch.merkleRoot, backupDoc };
}

export async function commitRecoveryRoot({
  walletClient,
  accountAddress,
  ownerAddress,
  recoveryRoot,
  usePaymaster = true,
  chainId = DEFAULT_CHAIN_ID,
  onBeforeEcdsaSign,
}) {
  const { addrs } = await accountCtx(accountAddress, chainId);
  if (!walletClient) throw new Error('Wallet not connected');
  await assertLiveSmartAccount({ ownerAddress, accountAddress, chainId });
  if (!recoveryRoot || /^0x0+$/.test(recoveryRoot)) {
    throw new Error('Generate a recovery backup first to obtain a valid recovery root.');
  }

  const currentValOnChain = await getActiveValidator(accountAddress, chainId);
  const isCurrentPq =
    usesWots(detectValidatorMode(currentValOnChain, addrs));

  const innerCallData = encodeFunctionData({
    abi: HashBasedValidatorABI,
    functionName: 'setRecoveryRoot',
    args: [recoveryRoot],
  });
  const callData = encodeFunctionData({
    abi: QuantumSafeAccountABI,
    functionName: 'execute',
    args: [isCurrentPq ? currentValOnChain : addrs.hashBasedValidator, 0n, innerCallData],
  });

  const prepared = await prepareAndSignUserOp({
    walletClient,
    accountAddress,
    ownerAddress,
    isPq: isCurrentPq,
    callData,
    callGasLimit: 250000n,
    verificationGasLimit: isCurrentPq ? PQ_VERIFICATION_GAS : 300000n,
    preVerificationGas: 60000n,
    paymasterAndData: usePaymaster ? addrs.basicPaymaster : '0x',
    chainId,
    actionName: 'set recovery root',
    onBeforeEcdsaSign,
    skipPaymasterCheck: !usePaymaster,
  });

  const { hash, receipt } = await submitSignedUserOp({
    walletClient,
    userOp: prepared.userOp,
    userOpHash: prepared.userOpHash,
    ownerAddress,
    chainId,
    entryPoint: prepared.entryPoint,
    accountAddress,
    reusedPending: prepared.reusedPending,
  });

  const recovery = await getRecoveryStateOnChain(accountAddress, chainId,undefined,{includeLeaves:false});
  return {
    txHash: hash,
    receipt,
    userOpHash: prepared.userOpHash,
    recoveryRoot,
    recoveryState: recovery.state,
    usedLeaves: recovery.usedLeaves,
    previousKeyUsed: !!prepared.previousKeyUsed,
    previousKeyUsedNote: prepared.previousKeyUsed ? previousKeyUsedMessage() : '',
  };
}

export async function recoverPqRootWithBackup({
  walletClient,
  accountAddress,
  ownerAddress,
  backupDoc,
  passphrase,
  chainId = DEFAULT_CHAIN_ID,
  newPqBatch = null,
}) {
  const MAX_WOTS_LEAVES = (await accountCtx(accountAddress, chainId)).keyCount;
  const { client, addrs } = await accountCtx(accountAddress, chainId);
  if (!walletClient) throw new Error('Wallet not connected');
  if (!accountAddress) {
    const err = new Error('Create or connect your smart account first.');
    err.code = 'ACCOUNT_NOT_DEPLOYED';
    throw err;
  }

  const parsed = parseRecoveryBackupDocument(backupDoc);
  const validator = await resolveActiveWotsValidator(accountAddress, chainId);
  const recovery = await getRecoveryStateOnChain(accountAddress, chainId, validator);
  if (!recovery.supported || !recovery.state.configured) {
    throw new Error('No on-chain recovery root is configured for this smart account.');
  }

  const seedHex = await decryptSeedHex(parsed.encryptedSeed, passphrase);
  const protocolVersion=(await accountCtx(accountAddress,chainId)).protocolVersion;
  if (Number(parsed.protocolVersion ?? 2) !== protocolVersion || Number(parsed.chainId) !== Number(chainId) || parsed.account.toLowerCase() !== accountAddress.toLowerCase() || parsed.validator.toLowerCase() !== validator.toLowerCase()) throw new Error('This recovery backup belongs to another account or generation.');
  const recBatch = buildBatchFromSeed(seedHex, accountAddress, 1, protocolVersion);
  if (recBatch.merkleRoot.toLowerCase() !== recovery.state.recoveryRoot.toLowerCase()) {
    const err = new Error(
      'That recovery backup does not match the recovery root registered on-chain for this smart account.'
    );
    err.code = 'RECOVERY_BACKUP_MISMATCH';
    throw err;
  }

  let leafIndex = -1;
  for (let i = 0; i < MAX_WOTS_LEAVES; i++) {
    if (!recovery.usedLeaves[i]) {
      leafIndex = i;
      break;
    }
  }
  if (leafIndex < 0) {
    const err = new Error('All 16 offline recovery leaves in this recovery tree have been used.');
    err.code = 'RECOVERY_LEAVES_EXHAUSTED';
    throw err;
  }

  let targetBatch = newPqBatch;
  if (!targetBatch?.merkleRoot) {
    targetBatch = await prepareNextPqBatch({ accountAddress, ownerAddress, chainId });
  }

  const curEpoch = Number(await readWotsEpoch(accountAddress, chainId, validator));
  const digest = computeRecoveryDigest({
    chainId,
    validatorAddress: validator,
    accountAddress,
    protocolVersion,
    recoveryEpoch: recovery.state.recoveryEpoch,
    currentEpoch: curEpoch,
    newMerkleRoot: targetBatch.merkleRoot,
  });

  const recoverySignature = signWotsDigestWithBatch(recBatch, leafIndex, digest);
  await client.simulateContract({ account: walletClient.account || ownerAddress,
    address: validator, abi: HashBasedValidatorABI, functionName: 'recoverMerkleRoot',
    args: [accountAddress, targetBatch.merkleRoot, recoverySignature] });

  await assertWalletChain(walletClient, chainId);
  const hash = await walletClient.writeContract({
    address: validator,
    abi: HashBasedValidatorABI,
    functionName: 'recoverMerkleRoot',
    args: [accountAddress, targetBatch.merkleRoot, recoverySignature],
    account: walletClient.account || ownerAddress,
  });
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receiptFailed(receipt)) {
    throw new Error(`recoverMerkleRoot transaction reverted. Tx: ${hash}`);
  }

  if (targetBatch.batchNumber) {
    const firstInstall = !wasBatchInstalled(accountAddress, targetBatch.batchNumber, chainId);
    markBatchInstalled(accountAddress, targetBatch.batchNumber, chainId);
    if (firstInstall) clearIncompleteAfterNewBatchLanded(chainId, accountAddress);
  }

  const updated = await getRecoveryStateOnChain(accountAddress, chainId, validator);
  return {
    txHash: hash,
    receipt,
    leafIndex,
    newBatch: targetBatch.batchNumber,
    newMerkleRoot: targetBatch.merkleRoot,
    recoveryState: updated.state,
    usedLeaves: updated.usedLeaves,
  };
}

/**
 * Builds and dispatches a sponsored ERC-4337 UserOperation for a transfer.
 */
export async function sendTransferUserOp({
  walletClient,
  accountAddress,
  ownerAddress,
  recipientAddress,
  amountQms,
  usePaymaster = true,
  salt = 0n,
  chainId = DEFAULT_CHAIN_ID,
  onBeforeEcdsaSign,
  tokenAddress = null,
  tokenDecimals = 18,
  tokenSymbol = '',
  sessionKeyAddress = null,
}) {
  const { client, addrs, cfg } = await accountCtx(accountAddress, chainId);
  if (!walletClient) throw new Error('Wallet not connected');
  if (!recipientAddress) throw new Error('Recipient address is required');
  if (!isAddress(recipientAddress, { strict: false }) || /^0x0{40}$/i.test(recipientAddress)) throw new Error('Enter a valid non-zero recipient address.');
  if (tokenAddress && (!isAddress(tokenAddress, { strict: false }) || /^0x0{40}$/i.test(tokenAddress))) throw new Error('The selected token address is invalid. Select a saved token again.');
  if (!amountQms || parseFloat(amountQms) <= 0) throw new Error('Valid transfer amount is required');
  await assertLiveSmartAccount({ ownerAddress, accountAddress, salt, chainId });

  const isErc20 = !!(tokenAddress && isAddress(tokenAddress, { strict: false }));
  if (sessionKeyAddress && isErc20) throw new Error('Session keys support native transfers only.');
  const token = isErc20 ? getAddress(tokenAddress) : null;
  const decimals = isErc20 ? Number(tokenDecimals) : 18;
  const ticker = isErc20 ? tokenSymbol || 'token' : cfg.symbol;
  const amountWei = parseTokenAmount(amountQms, decimals);
  const accountBal = await client.getBalance({ address: accountAddress });
  let tokenBal = 0n;
  if (isErc20) {
    tokenBal = await readTokenBalance(client, token, accountAddress);
  }

  const currentValOnChain = await getActiveValidator(accountAddress, chainId);
  const isPq =
    !sessionKeyAddress && usesWots(detectValidatorMode(currentValOnChain, addrs));
  const gasReserve = gasReserveWei(isPq);
  const funds = validateTokenSendFunds({
    isErc20,
    amountWei,
    tokenBalanceWei: tokenBal,
    nativeBalanceWei: accountBal,
    gasReserveWei: gasReserve,
    sponsored: !!usePaymaster,
    nativeSymbol: cfg.symbol,
    tokenSymbol: ticker,
    decimals,
  });
  if (!funds.ok) {
    const err = new Error(funds.message);
    err.code = funds.code;
    throw err;
  }

  if (isErc20) {
    await simulateErc20Transfer({
      client,
      tokenAddress: token,
      from: accountAddress,
      to: recipientAddress,
      amountWei,
    });
  }

  const transferData = isErc20 ? encodeErc20Transfer(recipientAddress, amountWei) : '0x';
  const execCallData = encodeFunctionData({
    abi: QuantumSafeAccountABI,
    functionName: 'execute',
    args: isErc20 ? [token, 0n, transferData] : [recipientAddress, amountWei, '0x'],
  });
  if (isPq) {
    const pending = readPendingUserOp(chainId, accountAddress);
    const retrying =
      pending &&
      String(pending.userOp?.callData || '').toLowerCase() === String(execCallData).toLowerCase();
    if (!retrying) {
      const budget = await getAvailableWotsLeaves(accountAddress, chainId);
      if (budget.ledgerDamaged) {
        const err = new Error(
          'The local one-time-key log is damaged; signing is paused. Refresh and try again. Do not clear this site\'s data.'
        );
        err.code = 'LEAF_SPEND_RECORD_FAILED';
        throw err;
      }
      if (budget.remaining === 1) {
        throw lastLeafReservedError();
      }
    }
  }

  const prepared = await prepareAndSignUserOp({
    walletClient,
    accountAddress,
    ownerAddress,
    isPq,
    callData: execCallData,
    callGasLimit: isErc20 ? 250000n : 150000n,
    verificationGasLimit: isPq ? PQ_VERIFICATION_GAS : ECDSA_VERIFICATION_GAS,
    preVerificationGas: 60000n,
    paymasterAndData: usePaymaster ? addrs.basicPaymaster : '0x',
    chainId,
    actionName: 'send',
    sessionKeyAddress,
    onBeforeEcdsaSign,
    skipPaymasterCheck: !usePaymaster,
    pendingMeta: {
      amount: String(amountQms),
      symbol: ticker,
      recipient: recipientAddress,
      tokenAddress: token || '',
      tokenDecimals: decimals,
    },
  });
  const { userOp, userOpHash } = prepared;

  const { hash, receipt, outcome } = await submitSignedUserOp({
    walletClient,
    userOp,
    userOpHash,
    ownerAddress,
    chainId,
    entryPoint: prepared.entryPoint,
    accountAddress,
    reusedPending: prepared.reusedPending,
  });
  const actualGasUsed = Number(outcome.actualGasUsed || receipt.gasUsed);
  const actualGasCost = outcome.actualGasCost || 0n;

  let tokenBalanceUnchanged = false;
  let tokenBalanceNote = '';
  if (isErc20) {
    const selfSend =
      getAddress(recipientAddress).toLowerCase() === getAddress(accountAddress).toLowerCase();
    if (!selfSend) {
      const afterBal = await readTokenBalance(client, token, accountAddress);
      if (afterBal >= tokenBal) {
        tokenBalanceUnchanged = true;
        tokenBalanceNote =
          'The UserOp mined, but the token balance did not decrease. Treat this send as unconfirmed.';
      }
    }
  }

  return {
    sessionKeyUsed: !!sessionKeyAddress,
    txHash: hash,
    receipt,
    userOpHash,
    amountQms,
    recipientAddress,
    tokenAddress: token,
    tokenSymbol: isErc20 ? ticker : cfg.symbol,
    success: !tokenBalanceUnchanged,
    tokenBalanceUnchanged,
    tokenBalanceNote,
    actualGasUsed,
    actualGasCost,
    previousKeyUsed: !!prepared.previousKeyUsed,
    previousKeyUsedNote: prepared.previousKeyUsed ? previousKeyUsedMessage() : '',
  };
}

// Check the *sum* of transfers plus missing EntryPoint prefund, after the
// paymaster decision and exact fees are known, before a WOTS leaf is revealed.
async function assertBatchNativePrefund(userOp, chainId, entryPointAddress) {
  const client = getPublicClient(chainId);
  const plan = decodeBatchTransfer(userOp.callData);
  const nativeTotal = plan.values.reduce((sum, value) => sum + value, 0n);
  const balance = await client.getBalance({ address: userOp.sender });
  let missing = 0n;
  if (!userOp.paymasterAndData || userOp.paymasterAndData === '0x') {
    const deposit = await client.readContract({ address: entryPointAddress || (await accountCtx(userOp.sender, chainId)).addrs.entryPoint, abi: EntryPointABI, functionName: 'balanceOf', args: [userOp.sender] });
    const maxCost = userOpMaxCost(userOp);
    missing = maxCost > deposit ? maxCost - deposit : 0n;
  }
  if (nativeTotal + missing > balance) throw new Error('The smart account needs enough native token for the entire batch plus its UserOp gas prefund. No new PQ leaf was signed.');
}

export async function sendBatchTransfer({ walletClient, accountAddress, ownerAddress, rows, chainId = DEFAULT_CHAIN_ID, salt = 0n, usePaymaster = true, onBeforeEcdsaSign, sessionKeyAddress = null }) {
  if (!walletClient) throw new Error('Wallet not connected');
  if (sessionKeyAddress) throw new Error('Session keys support single native transfers only.');
  await assertLiveSmartAccount({ ownerAddress, accountAddress, salt, chainId });
  const { client, addrs, cfg } = await accountCtx(accountAddress, chainId);
  const tokens = listWalletTokens(chainId, accountAddress);
  const legs = normalizeBatchRows(rows, { tokens, nativeSymbol: cfg.symbol, accountAddress });
  const totals = aggregateBatchTotals(legs);
  const tokenTotals = totals.filter((t) => t.tokenAddress);
  const tokenBalances = {};
  await Promise.all(tokenTotals.map(async (total) => {
    const meta = await readTokenMeta(client, total.tokenAddress);
    if (meta.decimals !== total.decimals) throw new Error('The saved token decimals changed. Refresh this token before sending a batch.');
    tokenBalances[total.tokenAddress.toLowerCase()] = await readTokenBalance(client, total.tokenAddress, accountAddress);
  }));
  const nativeBalance = await client.getBalance({ address: accountAddress });
  validateBatchBalances(legs, { nativeBalance, tokenBalances, sponsored: true });
  const plan = encodeBatchTransfer(legs);
  const pending = readPendingUserOp(chainId, accountAddress);
  if (pending && !pendingNonceUsed(pending.userOp?.nonce, await getNonceOrThrow(accountAddress, chainId)) &&
      String(pending.userOp?.callData).toLowerCase() !== plan.callData.toLowerCase()) {
    throw new Error('Resolve or abandon the saved signed UserOp before changing the batch. No new PQ leaf was signed.');
  }
  const active = await getActiveValidator(accountAddress, chainId);
  const isPq = usesWots(detectValidatorMode(active, addrs));
  // estimateGas is also read-only; deterministic execution failures stop here.
  const estimated = await client.estimateGas({ account: addrs.entryPoint, to: accountAddress, data: plan.callData });
  const callGasLimit = estimated * 12n / 10n + 30000n;
  if (callGasLimit > 3000000n) throw new Error('This batch needs too much gas. Reduce the number of recipients or check the recipient contracts.');
  let checked = null;
  const beforeSign = async (userOp) => {
    await assertBatchNativePrefund(userOp, chainId, addrs.entryPoint);
    checked = await preflightBatchTransfer({ client, accountAddress, entryPoint: addrs.entryPoint, callData: plan.callData });
  };
  const metadata = batchMetadata(legs);
  const prepared = await prepareAndSignUserOp({ walletClient, accountAddress, ownerAddress, isPq, callData: plan.callData,
    callGasLimit, verificationGasLimit: isPq ? PQ_VERIFICATION_GAS : ECDSA_VERIFICATION_GAS,
    preVerificationGas: 60000n + BigInt((plan.callData.length - 2) / 2 + (isPq ? 2401 : 65)) * 16n,
    paymasterAndData: usePaymaster ? addrs.basicPaymaster : '0x', chainId,
    actionName: 'batch send', onBeforeEcdsaSign, onBeforeSign: beforeSign, skipPaymasterCheck: !usePaymaster,
    pendingMeta: { batch: metadata },
  });
  // Exact-byte pending retries skip signing, but must still pass preflight.
  if (!checked) await beforeSign(prepared.userOp);
  let submitted;
  try {
    submitted = await submitSignedUserOp({ walletClient, userOp: prepared.userOp, userOpHash: prepared.userOpHash,
    ownerAddress, chainId, entryPoint: prepared.entryPoint, accountAddress, reusedPending: prepared.reusedPending });
  } catch (error) { error.batch = metadata; throw error; }
  const { hash, receipt, outcome } = submitted;
  const batchUnconfirmed = !(await verifyMinedBatchTokens(client, checked.checks, receipt.blockNumber));
  return { txHash: hash, userOpHash: prepared.userOpHash, receipt, batch: metadata, batchUnconfirmed,
    actualGasUsed: Number(outcome.actualGasUsed || receipt.gasUsed), previousKeyUsed: prepared.previousKeyUsed };
}

async function assertContractCallsPrefund(userOp, calls, chainId, entryPoint) {
  const client = getPublicClient(chainId);
  const value = calls.reduce((sum, call) => sum + call.value, 0n);
  const balance = await client.getBalance({ address: userOp.sender });
  let missing = 0n;
  if (!userOp.paymasterAndData || userOp.paymasterAndData === '0x') {
    const deposit = await client.readContract({ address: entryPoint, abi: EntryPointABI, functionName: 'balanceOf', args: [userOp.sender] });
    const required = userOpMaxCost(userOp);
    missing = required > deposit ? required - deposit : 0n;
  }
  if (value + missing > balance) throw new Error('Add QMS for these calls and their gas fee. No new one-time signature was used.');
}

export async function executeAccountCalls({ walletClient, accountAddress, ownerAddress, calls, chainId = DEFAULT_CHAIN_ID, salt = 0n, usePaymaster = true, onBeforeEcdsaSign, sessionKeyAddress = null }) {
  if (!walletClient) throw new Error('Connect your wallet first.');
  if (sessionKeyAddress) throw new Error('Spending keys cannot authorize swaps or token approvals.');
  await assertLiveSmartAccount({ ownerAddress, accountAddress, salt, chainId });
  const { client, addrs, cfg } = await accountCtx(accountAddress, chainId);
  const plan = normalizeAccountCalls(calls), callData = encodeAccountCalls(plan);
  const pending = readPendingUserOp(chainId, accountAddress);
  if (pending && !pendingNonceUsed(pending.userOp?.nonce, await getNonceOrThrow(accountAddress, chainId)) && String(pending.userOp?.callData).toLowerCase() !== callData.toLowerCase()) throw new Error('Resolve or abandon the pending signed operation first. No new one-time signature was used.');
  const validator = await getActiveValidator(accountAddress, chainId);
  const isPq = usesWots(detectValidatorMode(validator, addrs));
  const estimated = await client.estimateGas({ account: addrs.entryPoint, to: accountAddress, data: callData });
  const callGasLimit = estimated * 12n / 10n + 30000n;
  const keyRotation = usesMlDsa(detectValidatorMode(validator,addrs)) && plan.length===1 && plan[0].to.toLowerCase()===validator.toLowerCase() && plan[0].data.slice(0,10)===encodeFunctionData({abi:MLDSAValidatorABI,functionName:'rotateKey',args:['0x']}).slice(0,10);
  if (callGasLimit > (keyRotation?6500000n:3000000n)) throw new Error('These calls exceed the gas limit. Try a smaller operation.');
  let checked = false;
  const beforeSign = async (userOp) => {
    await assertContractCallsPrefund(userOp, plan, chainId, addrs.entryPoint);
    await preflightAccountCalls({ client, accountAddress, entryPoint: addrs.entryPoint, calls: plan });
    checked = true;
  };
  const prepared = await prepareAndSignUserOp({ walletClient, accountAddress, ownerAddress, isPq, callData,
    callGasLimit, verificationGasLimit: isPq ? PQ_VERIFICATION_GAS : ECDSA_VERIFICATION_GAS,
    preVerificationGas: 60000n + BigInt((callData.length - 2) / 2 + (isPq ? 2401 : 65)) * 16n,
    paymasterAndData: usePaymaster ? addrs.basicPaymaster : '0x', chainId, actionName: 'contract calls',
    onBeforeEcdsaSign, onBeforeSign: beforeSign, skipPaymasterCheck: !usePaymaster });
  if (!checked) await beforeSign(prepared.userOp);
  const { hash, receipt, outcome } = await submitSignedUserOp({ walletClient, userOp: prepared.userOp, userOpHash: prepared.userOpHash,
    ownerAddress, chainId, entryPoint: prepared.entryPoint, accountAddress, reusedPending: prepared.reusedPending });
  return { txHash: hash, userOpHash: prepared.userOpHash, receipt, actualGasUsed: Number(outcome.actualGasUsed || receipt.gasUsed),
    activity: decodeNativeActivity(callData, cfg.symbol, { chainId, tokens: listWalletTokens(chainId, accountAddress) }) || { type: 'userop', title: 'Executed contract calls' } };
}

async function resolveRetiredContracts(accountAddress, chainId = DEFAULT_CHAIN_ID) {
  const onChainEp = await getAccountEntryPoint(accountAddress, chainId);
  return getPreviousGenerationByEntryPoint(onChainEp, chainId);
}

/**
 * Moves native balance off an old-EntryPoint account.
 * Uses that generation's unpacked UserOp, getUserOpHash / handleOps, and no paymaster.
 * The account pays gas from its own balance via prefund.
 */
export async function estimateLegacyRescueGasBuffer(accountAddress, chainId = DEFAULT_CHAIN_ID) {
  const { client } = await accountCtx(accountAddress, chainId);
  let legacy = getLegacyContractAddresses();
  if (accountAddress) {
    const matched = await resolveRetiredContracts(accountAddress, chainId);
    if (matched) legacy = matched;
  }
  const fees = await userOpGasFees(chainId);
  let isPq = false;
  if (accountAddress) {
    const currentValOnChain = await getActiveValidator(accountAddress, chainId);
    isPq = usesWots(detectValidatorMode(currentValOnChain,legacy));
  }
  const callGasLimit = 150000n;
  const verificationGasLimit = isPq ? 650000n : ECDSA_VERIFICATION_GAS;
  const preVerificationGas = 60000n;
  const requiredPrefund =
    (callGasLimit + verificationGasLimit + preVerificationGas) * fees.maxFeePerGas;
  let epDeposit = 0n;
  if (accountAddress) {
    try {
      epDeposit = await client.readContract({
        address: legacy.entryPoint,
        abi: EntryPointABI,
        functionName: 'balanceOf',
        args: [accountAddress],
      });
    } catch {
      epDeposit = 0n;
    }
  }
  const missing = requiredPrefund > epDeposit ? requiredPrefund - epDeposit : 0n;
  return missing + missing / 5n;
}

export async function rescueLegacyAccountFunds({
  walletClient,
  accountAddress,
  ownerAddress,
  destinationAddress,
  salt = 0n,
  allowCustomDestination = false,
  chainId = DEFAULT_CHAIN_ID,
  onBeforeEcdsaSign,
}) {
  const { client, cfg } = await accountCtx(accountAddress, chainId);
  if (!walletClient) throw new Error('Wallet not connected');

  const dest = checksumAddress(destinationAddress);
  if (!dest) {
    throw new Error('Enter a valid destination address for the funds.');
  }
  if (!accountAddress || !isAddress(accountAddress, { strict: false })) {
    throw new Error('No old smart account address to move funds from.');
  }
  if (dest.toLowerCase() === accountAddress.toLowerCase()) {
    throw new Error('Destination cannot be the old account. Create a new account or type a different address.');
  }

  const predicted = await predictEcdsaAccountAddress(ownerAddress, salt, chainId);
  if (!predicted) {
    throw new Error('Could not read the new factory account address. Refresh and try again.');
  }
  const destIsPredicted = dest.toLowerCase() === predicted.toLowerCase();
  if (!destIsPredicted && !allowCustomDestination) {
    throw new Error(
      `Destination ${dest} is not the new factory account ${predicted}. Use that address, or type a different one and confirm.`
    );
  }
  if (isHashFallbackAccount(ownerAddress, dest, salt, chainId)) {
    throw new Error(
      `Destination ${dest} is a guessed fallback, not the factory CREATE2 account. Funds sent there cannot be spent with UserOps.`
    );
  }

  await assertLiveSmartAccount({ ownerAddress, accountAddress, chainId });

  const onChainEp = await getAccountEntryPoint(accountAddress, chainId);
  const legacy = getPreviousGenerationByEntryPoint(onChainEp, chainId);
  if (!legacy) {
    throw new Error(
      'This account is not on a previous EntryPoint, so this rescue flow does not apply. Use Send for accounts on the current EntryPoint.'
    );
  }
  await assertEntryPointLive(chainId, legacy.entryPoint);

  const currentValOnChain = await getActiveValidator(accountAddress, chainId);
  const isPq = usesWots(detectValidatorMode(currentValOnChain,legacy));
  const isEcdsa = currentValOnChain?.toLowerCase() === legacy.ecdsaValidator.toLowerCase();
  if (!isPq && !isEcdsa) {
    throw new Error(
      'This old account uses a validator this app cannot sign with. Connect the original owner wallet or restore the Winternitz OTS seeds used when the account was created.'
    );
  }

  const nonce = await getNonceOrThrow(accountAddress, chainId, legacy.entryPoint);
  const callGasLimit = 150000n;
  const verificationGasLimit = isPq ? PQ_VERIFICATION_GAS : ECDSA_VERIFICATION_GAS;
  const preVerificationGas = 60000n;

  if (isPq) {
    const pending = readPendingUserOp(chainId, accountAddress);
    if (
      pending &&
      !pendingNonceUsed(pending.userOp.nonce, nonce) &&
      pendingIsMoveFundsTo(pending, dest)
    ) {
      const base = await readLiveBaseFee(chainId);
      if (pendingFeeBelowBase(pending, base)) throw pendingFeeStaleError();
      const prepared = await prepareAndSignUserOp({
        walletClient,
        accountAddress,
        ownerAddress,
        isPq: true,
        callData: pending.userOp.callData,
        callGasLimit: BigInt(pending.userOp.callGasLimit),
        verificationGasLimit: BigInt(pending.userOp.verificationGasLimit),
        preVerificationGas: BigInt(pending.userOp.preVerificationGas),
        paymasterAndData: '0x',
        chainId,
        entryPointAddress: legacy.entryPoint,
        hashBasedValidator: currentValOnChain,
        actionName: 'move funds',
        onBeforeEcdsaSign,
        skipPaymasterCheck: true,
      });
      const submitted = await submitSignedUserOp({
        walletClient,
        userOp: prepared.userOp,
        userOpHash: prepared.userOpHash,
        ownerAddress,
        chainId,
        entryPoint: prepared.entryPoint,
        accountAddress,
        reusedPending: prepared.reusedPending,
        minedLabel: 'Old EntryPoint.handleOps',
      });
      return {
        txHash: submitted.hash,
        receipt: submitted.receipt,
        userOpHash: prepared.userOpHash,
        amountQms: formatEther(
          BigInt(`0x${String(pending.userOp.callData || '').replace(/^0x/i, '').slice(72, 136) || '0'}`)
        ),
        recipientAddress: dest,
        fromAddress: accountAddress,
        predictedAddress: predicted,
        customDestination: !destIsPredicted,
        gasBufferQms: '0',
        success: true,
        actualGasUsed: Number(submitted.outcome.actualGasUsed || submitted.receipt.gasUsed),
        actualGasCost: submitted.outcome.actualGasCost || 0n,
        previousKeyUsed: !!prepared.previousKeyUsed,
        previousKeyUsedNote: prepared.previousKeyUsed ? previousKeyUsedMessage() : '',
      };
    }
  }

  const fees = await userOpGasFees(chainId);
  const requiredPrefund =
    (callGasLimit + verificationGasLimit + preVerificationGas) * fees.maxFeePerGas;

  let epDeposit = 0n;
  try {
    epDeposit = await client.readContract({
      address: legacy.entryPoint,
      abi: EntryPointABI,
      functionName: 'balanceOf',
      args: [accountAddress],
    });
  } catch {
    epDeposit = 0n;
  }

  const missing = requiredPrefund > epDeposit ? requiredPrefund - epDeposit : 0n;
  const gasBuffer = missing + missing / 5n; // 20% extra on what the account must prefund from native balance
  const nativeBal = await client.getBalance({ address: accountAddress });
  if (nativeBal <= gasBuffer) {
    const err = new Error(
      `Old account holds ${formatEther(nativeBal)} ${cfg.symbol}, which is too small to cover a ${formatEther(gasBuffer)} ${cfg.symbol} gas buffer and still send funds. This rescue pays gas from the old account (no paymaster).`
    );
    err.code = 'RESCUE_BALANCE_LOW';
    throw err;
  }

  const sendValue = nativeBal - gasBuffer;

  const execCallData = encodeFunctionData({
    abi: QuantumSafeAccountABI,
    functionName: 'execute',
    args: [dest, sendValue, '0x'],
  });

  const prepared = await prepareAndSignUserOp({
    walletClient,
    accountAddress,
    ownerAddress,
    isPq,
    callData: execCallData,
    callGasLimit,
    verificationGasLimit,
    preVerificationGas,
    paymasterAndData: '0x',
    chainId,
    entryPointAddress: legacy.entryPoint,
    hashBasedValidator: isPq ? currentValOnChain : undefined,
    actionName: 'move funds',
    onBeforeEcdsaSign,
    skipPaymasterCheck: true,
  });

  const submitted = await submitSignedUserOp({
    walletClient,
    userOp: prepared.userOp,
    userOpHash: prepared.userOpHash,
    ownerAddress,
    chainId,
    entryPoint: prepared.entryPoint,
    accountAddress,
    reusedPending: prepared.reusedPending,
    minedLabel: 'Old EntryPoint.handleOps',
  });

  return {
    txHash: submitted.hash,
    receipt: submitted.receipt,
    userOpHash: prepared.userOpHash,
    amountQms: formatEther(sendValue),
    recipientAddress: dest,
    fromAddress: accountAddress,
    predictedAddress: predicted,
    customDestination: !destIsPredicted,
    gasBufferQms: formatEther(gasBuffer),
    success: true,
    actualGasUsed: Number(submitted.outcome.actualGasUsed || submitted.receipt.gasUsed),
    actualGasCost: submitted.outcome.actualGasCost || 0n,
    previousKeyUsed: !!prepared.previousKeyUsed,
    previousKeyUsedNote: prepared.previousKeyUsed ? previousKeyUsedMessage() : '',
  };
}

/**
 * Sends a native transfer directly from the connected wallet to the smart account.
 */
export async function depositToSmartAccount({
  walletClient,
  smartAccountAddress,
  amountQms = '0.5',
  ownerAddress,
  salt = 0n,
  chainId = DEFAULT_CHAIN_ID,
}) {
  const { client, addrs, cfg } = chainCtx(chainId);
  if (!walletClient) throw new Error('Wallet not connected');
  if (!smartAccountAddress) throw new Error('Smart account address is required');
  if (!(await hasCode(addrs.accountFactory, chainId))) {
    throw new Error(
      `The account factory is not on-chain, so this app cannot confirm the smart-account address. Do not deposit until contracts are redeployed — ${cfg.symbol} sent to a guessed address cannot be spent.`
    );
  }
  const owner = ownerAddress || walletClient.account?.address;
  const resolved = await resolveSmartAccount({
    ownerAddress: owner,
    storedAddress: smartAccountAddress,
    salt,
    chainId,
  });
  const to = resolved.address;
  if (!to) throw new Error('No smart account address yet. Create your smart account first.');
  if (owner && isHashFallbackAccount(owner, to, salt, chainId)) {
    const err = new Error(
      `This address was guessed while the factory was offline. ${cfg.symbol} sent there cannot be spent with UserOps. Create the real smart account, then deposit to that CREATE2 address.`
    );
    err.code = 'FALLBACK_ACCOUNT';
    throw err;
  }
  if (!resolved.deployed) {
    const err = new Error(
      `No live smart account yet on ${cfg.name}. Create the account first. ${cfg.symbol} sent to an undeployed address cannot be spent until createAccount succeeds.`
    );
    err.code = 'ACCOUNT_NOT_DEPLOYED';
    throw err;
  }

  const value = parseEther(amountQms.toString());
  if (value <= 0n) throw new Error('Deposit amount must be greater than zero.');

  const fees = await walletGasFees(chainId);
  await assertWalletChain(walletClient, chainId);
  reportTxStage('approval',{kind:'deposit',accountAddress:to});
  const hash = await walletClient.sendTransaction({
    to,
    value,
    ...fees,
  });

  reportTxStage('submitted',{kind:'deposit',accountAddress:to,txHash:hash});
  let receipt;
  try{receipt = await client.waitForTransactionReceipt({ hash });assertMined(receipt, hash, 'Deposit to smart account', chainId);}
  catch(error){if(error&&typeof error==='object')error.txHash=hash;throw error;}
  reportTxStage('success',{kind:'deposit',accountAddress:to,txHash:hash});
  return { txHash: hash, receipt, amountQms };
}

/**
 * Detects native tokens sitting at the old non-CREATE2 fallback address (unspendable).
 */
export async function getStuckFallbackBalance(ownerAddress, salt = 0n, chainId = DEFAULT_CHAIN_ID) {
  if (!ownerAddress) return null;
  const { client } = chainCtx(chainId);
  const fallback = deriveFallbackAddress(ownerAddress, salt, chainId);
  try {
    const [code, bal] = await Promise.all([
      client.getBytecode({ address: fallback }),
      client.getBalance({ address: fallback }),
    ]);
    if (code && code !== '0x') return null;
    if (!bal || bal === 0n) return null;
    return { address: fallback, amountQms: formatEther(bal) };
  } catch {
    return null;
  }
}

/**
 * Fetches real on-chain remaining Winternitz OTS signatures for an account from HashBasedValidator.
 */
export async function getOnChainRemainingSignatures(accountAddress, chainId = DEFAULT_CHAIN_ID, hashBasedValidator) {
  if (!accountAddress) return 0;
  const { client, addrs } = await accountCtx(accountAddress, chainId);
  const validator = await resolveActiveWotsValidator(accountAddress, chainId, hashBasedValidator);
  try {
    const remaining = await client.readContract({
      address: validator,
      abi: HashBasedValidatorABI,
      functionName: 'getRemainingSignatures',
      args: [accountAddress],
    });
    return Number(remaining);
  } catch (err) {
    console.warn('Could not read remaining signatures on-chain:', err?.message);
    throw leafReadError(err);
  }
}

export function nextWotsBatchNumber(accountAddress, ownerAddress, chainId = DEFAULT_CHAIN_ID) {
  const listed = listWotsBatches([accountAddress].filter(Boolean), MAX_WOTS_BATCH, chainId);
  let maxB = 0;
  for (const item of listed) {
    if (item.batchNumber > maxB) maxB = item.batchNumber;
  }
  return maxB + 1;
}

const PQ_ZERO_ROOT = `0x${'00'.repeat(32)}`;
const PQ_REGISTERED_EVENT = parseAbiItem(
  'event PQKeyRegistered(address indexed account, bytes32 indexed pkCommitment)'
);
const PQ_ROTATED_EVENT = parseAbiItem(
  'event PQKeyRotated(address indexed account, bytes32 indexed oldKey, bytes32 indexed newKey)'
);
export const PQ_REGISTERED_TOPIC = keccak256(toBytes('PQKeyRegistered(address,bytes32)'));
export const PQ_ROTATED_TOPIC = keccak256(toBytes('PQKeyRotated(address,bytes32,bytes32)'));

function pqRootTopic(root) {
  const hex = String(root || '').toLowerCase().replace(/^0x/, '');
  return `0x${hex.padStart(64, '0')}`;
}

function normTopic(value) {
  const s = String(value || '').toLowerCase().replace(/^0x/, '');
  if (!s) return '';
  return `0x${s.padStart(64, '0')}`;
}

function isPqZeroRoot(root) {
  const v = String(root || '').toLowerCase();
  return !v || v === PQ_ZERO_ROOT;
}

let explorerFetchOverride = null;
let pqHistoryRpcOverride = null;

export function setExplorerFetch(fn) {
  explorerFetchOverride = fn || null;
}

export function setPqHistoryRpcLookup(fn) {
  pqHistoryRpcOverride = fn || null;
}

async function readOnChainPqRoot(accountAddress, chainId, hashBasedValidator) {
  const { client, addrs } = await accountCtx(accountAddress, chainId);
  const validator = await resolveActiveWotsValidator(accountAddress, chainId, hashBasedValidator);
  try {
    return await client.readContract({
      address: validator,
      abi: HashBasedValidatorABI,
      functionName: 'pqPublicKeys',
      args: [accountAddress],
    });
  } catch {
    return null;
  }
}

export function pqRootSeenInExplorerLogs({ accountAddress, root, logs } = {}) {
  if (!accountAddress || isPqZeroRoot(root)) return false;
  const acctTopic = normTopic(getAddress(accountAddress));
  const want = pqRootTopic(root);
  for (const log of logs || []) {
    const topics = log.topics || log.Topics || [];
    const account = normTopic(topics[1]);
    if (account !== acctTopic) continue;
    const commitmentOrOld = normTopic(topics[2]);
    const newKey = normTopic(topics[3]);
    if (commitmentOrOld === want || newKey === want) return true;
  }
  return false;
}

export async function fetchExplorerPqRootSeen({ accountAddress, chainId, validator, root }) {
  const { addrs, cfg } = await accountCtx(accountAddress, chainId);
  const api = cfg.explorerApiUrl;
  if (!api) throw new Error('No explorer API');
  const addr = validator || addrs.hashBasedValidator;
  const urls = [
    `${api}?module=logs&action=getLogs&fromBlock=0&toBlock=latest` +
      `&address=${addr}&topic0=${PQ_REGISTERED_TOPIC}`,
    `${api}?module=logs&action=getLogs&fromBlock=0&toBlock=latest` +
      `&address=${addr}&topic0=${PQ_ROTATED_TOPIC}`,
  ];
  const bodies = await Promise.all(urls.map((url) => fetchExplorerJson(url)));
  const logs = [];
  for (const json of bodies) {
    const rows = explorerRows(json);
    if (rows.length >= 1000) {
      throw new Error('Explorer PQ log page is truncated');
    }
    logs.push(...rows);
  }
  return pqRootSeenInExplorerLogs({ accountAddress, root, logs });
}

function pqRpcLogChunk(chainId) {
  const id = Number(chainId);
  if (id === QMS_CHAIN_ID) return 99n;
  if (id === BASE_SEPOLIA_CHAIN_ID) return 199n;
  if (id === 421614) return 10_000_000n;
  return rpcLogChunk(chainId);
}

async function pqRootSeenViaRpc(accountAddress, chainId, root, validator) {
  const { client, cfg } = await accountCtx(accountAddress, chainId);
  const latest = await client.getBlockNumber();
  const deploy = BigInt(cfg.hashBasedValidatorDeployBlock || 0);
  const start = deploy > latest ? 0n : deploy;
  const chunk = pqRpcLogChunk(chainId);
  const ranges = [];
  for (let b = start; b <= latest; b += chunk) {
    const to = b + chunk - 1n > latest ? latest : b + chunk - 1n;
    ranges.push([b, to]);
  }
  if (ranges.length > 64) {
    throw new Error('PQ history RPC range too large');
  }
  const want = String(root).toLowerCase();
  const concurrency = 8;
  for (let i = 0; i < ranges.length; i += concurrency) {
    const slice = ranges.slice(i, i + concurrency);
    const parts = await Promise.all(
      slice.map(async ([from, to]) => {
        const [registered, rotated] = await Promise.all([
          client.getLogs({
            address: validator,
            event: PQ_REGISTERED_EVENT,
            args: { account: accountAddress, pkCommitment: root },
            fromBlock: from,
            toBlock: to,
          }),
          client.getLogs({
            address: validator,
            event: PQ_ROTATED_EVENT,
            args: { account: accountAddress },
            fromBlock: from,
            toBlock: to,
          }),
        ]);
        if (registered.length) return true;
        for (const log of rotated) {
          const oldKey = String(log.args?.oldKey || '').toLowerCase();
          const newKey = String(log.args?.newKey || '').toLowerCase();
          if (oldKey === want || newKey === want) return true;
        }
        return false;
      })
    );
    if (parts.some(Boolean)) return true;
  }
  return false;
}

/**
 * True when this Merkle root was the current pqPublicKeys value or appeared in
 * PQKeyRegistered / PQKeyRotated for the account. ok=false if the chain could not be read.
 */
export async function pqRootSeenOnChain(accountAddress, chainId, root, hashBasedValidator) {
  if (!accountAddress || isPqZeroRoot(root)) return { ok: true, seen: false };
  const { addrs } = await accountCtx(accountAddress, chainId);
  const validator = await resolveActiveWotsValidator(accountAddress, chainId, hashBasedValidator);
  try {
    if (pqHistoryRpcOverride) {
      const seen = await pqHistoryRpcOverride({
        accountAddress,
        chainId,
        root,
        validator,
      });
      if (typeof seen === 'boolean') return { ok: true, seen };
      if (seen && typeof seen.seen === 'boolean') return { ok: true, seen: seen.seen };
    } else {
      const seen = await pqRootSeenViaRpc(accountAddress, chainId, root, validator);
      return { ok: true, seen };
    }
  } catch {
    /* range caps or a failed chunk — try explorer */
  }
  try {
    const seen = await fetchExplorerPqRootSeen({
      accountAddress,
      chainId,
      validator,
      root,
    });
    return { ok: true, seen };
  } catch {
    return { ok: false, seen: false };
  }
}

/**
 * Local batch whose Merkle root is the live on-chain Winternitz OTS root is installed.
 */
export async function markOnChainWotsBatchInstalled({
  accountAddress,
  ownerAddress,
  chainId = DEFAULT_CHAIN_ID,
  hashBasedValidator,
  installedRoot,
} = {}) {
  if (!accountAddress && !ownerAddress) return null;
  let root = installedRoot;
  if (root === undefined) {
    if (!accountAddress) return null;
    root = await readOnChainPqRoot(accountAddress, chainId, hashBasedValidator);
  }
  if (root == null || isPqZeroRoot(root)) return null;
  const match = findWotsBatchForRoot(root, [accountAddress, ownerAddress], MAX_WOTS_BATCH, chainId);
  if (!match) return null;
  markBatchInstalled(match.seedId, match.batchNumber, chainId);
  if (accountAddress && match.seedId.toLowerCase() !== String(accountAddress).toLowerCase()) {
    markBatchInstalled(accountAddress, match.batchNumber, chainId);
  }
  return match;
}

/**
 * New random encrypted Winternitz OTS batch in this browser. Call after the vault is unlocked.
 * Reuses a prepared batch only after chain checks show it was never installed.
 */
export async function prepareNextPqBatch({
  accountAddress,
  ownerAddress,
  chainId = DEFAULT_CHAIN_ID,
  installedRoot,
  historyRoots,
  hashBasedValidator,
} = {}) {
  const protocolVersion=(await accountCtx(accountAddress,chainId)).protocolVersion;
  const createFresh = async () => {
    const batchNumber = nextWotsBatchNumber(accountAddress, ownerAddress, chainId);
    if (!getSessionSeed(accountAddress, batchNumber, chainId)) {
      await createRandomEncryptedSeed({
        accountAddress,
        batchNumber,
        chainId,
      });
    }
    const batch = generatePQKeyBatch(accountAddress, batchNumber, chainId, protocolVersion);
    markBatchPrepared(accountAddress, batchNumber, chainId);
    return { batchNumber, merkleRoot: batch.merkleRoot, reused: false };
  };

  let currentRoot;
  if (installedRoot === undefined) {
    currentRoot = await readOnChainPqRoot(accountAddress, chainId, hashBasedValidator);
    if (currentRoot == null) return createFresh();
  } else if (installedRoot == null) {
    return createFresh();
  } else {
    currentRoot = installedRoot;
  }

  await markOnChainWotsBatchInstalled({
    accountAddress,
    ownerAddress,
    chainId,
    hashBasedValidator,
    installedRoot: currentRoot,
  });
  if (Array.isArray(historyRoots) && historyRoots.length) {
    markBatchesInstalledByRoots({
      accountAddress,
      ownerAddress,
      chainId,
      roots: historyRoots,
    });
  }

  const existing = pickPreparedPqBatch({
    accountAddress,
    ownerAddress,
    chainId,
  });
  if (!existing || Number(readBatchMeta(existing.seedId,existing.batchNumber,chainId)?.protocolVersion ?? 2) !== protocolVersion) return createFresh();

  const candidateRoot = String(existing.merkleRoot || '').toLowerCase();
  const current = String(currentRoot || '').toLowerCase();
  if (candidateRoot && !isPqZeroRoot(current) && candidateRoot === current) {
    markBatchInstalled(existing.seedId, existing.batchNumber, chainId);
    if (accountAddress) markBatchInstalled(accountAddress, existing.batchNumber, chainId);
    return createFresh();
  }

  let seenOnChain = false;
  if (historyRoots === undefined) {
    const check = await pqRootSeenOnChain(
      accountAddress,
      chainId,
      existing.merkleRoot,
      hashBasedValidator
    );
    if (!check.ok) return createFresh();
    seenOnChain = check.seen;
  } else if (historyRoots == null) {
    return createFresh();
  } else {
    const hist = new Set(historyRoots.map((r) => String(r || '').toLowerCase()));
    seenOnChain = hist.has(candidateRoot);
  }

  if (seenOnChain) {
    markBatchInstalled(existing.seedId, existing.batchNumber, chainId);
    if (accountAddress) markBatchInstalled(accountAddress, existing.batchNumber, chainId);
    return createFresh();
  }

  if (existing.seedId.toLowerCase() !== String(accountAddress).toLowerCase()) {
    copyWotsBatch(existing.seedId, existing.batchNumber, accountAddress, existing.batchNumber, chainId);
  }
  const reused = generatePQKeyBatch(accountAddress, existing.batchNumber, chainId, protocolVersion);
  markBatchPrepared(accountAddress, existing.batchNumber, chainId);
  return { batchNumber: existing.batchNumber, merkleRoot: reused.merkleRoot, reused: true };
}

/**
 * Creates the next encrypted Winternitz OTS batch in this browser (random seed).
 * Call after the vault is unlocked, and back up before rotateKey.
 */
export async function prepareReseedKey({ accountAddress, ownerAddress, chainId = DEFAULT_CHAIN_ID }) {
  const signing = await resolveWotsSigningContext(accountAddress, ownerAddress, chainId);
  const nextBatch = chooseReseedBatchNumber(
    signing.batchNumber,
    accountAddress,
    ownerAddress,
    chainId
  );
  if (!getSessionSeed(accountAddress, nextBatch, chainId)) {
    await createRandomEncryptedSeed({
      accountAddress,
      batchNumber: nextBatch,
      chainId,
    });
  }
  const batch = generatePQKeyBatch(accountAddress, nextBatch, chainId, (await accountCtx(accountAddress,chainId)).protocolVersion);
  markBatchPrepared(accountAddress, nextBatch, chainId);
  return { ...signing, nextBatch, merkleRoot: batch.merkleRoot };
}

/**
 * Reseeds / Rotates the post-quantum key batch on the HashBasedValidator.
 * Generates a fresh Merkle root commitment and updates the validator on-chain.
 */
export async function reseedPQValidatorKey({
  walletClient,
  accountAddress,
  ownerAddress,
  currentBatch = 1,
  chainId = DEFAULT_CHAIN_ID,
}) {
  const { client, addrs } = await accountCtx(accountAddress, chainId);
  if (!walletClient) throw new Error('Wallet not connected');
  await assertLiveSmartAccount({ ownerAddress, accountAddress, chainId });

  const currentValOnChain = await getActiveValidator(accountAddress, chainId);
  const isPq =
    usesWots(detectValidatorMode(currentValOnChain, addrs));
  if (!isPq) {
    throw new Error(
      'Reseed only works while Winternitz OTS is the active validator. Switch to Winternitz OTS first, then reseed.'
    );
  }

  const pending = readPendingUserOp(chainId, accountAddress);
  const nonceNow = await getNonceOrThrow(accountAddress, chainId);
  const plan = planReseedAttempt(pending, nonceNow);

  if (plan.clearPending) clearPendingUserOp(chainId, accountAddress);

  if (plan.kind === 'blocked') {
    throw pendingReseedBlockedError();
  }

  if (plan.kind === 'resubmit') {
    const base = await readLiveBaseFee(chainId);
    const decision = resolvePendingUserOp({
      pending: plan.pending,
      chainId,
      account: accountAddress,
      nonce: nonceNow,
      callData: plan.pending.userOp.callData,
      currentNonce: nonceNow,
      baseFee: base,
      entryPoint: addrs.entryPoint,
    });
    if (decision.action === 'fee-stale') throw pendingFeeStaleError();
    if (decision.action !== 'resubmit') throw pendingReseedCannotRetryError();
    const submitted = await submitSignedUserOp({
      walletClient,
      userOp: deserializeUserOp(decision.pending.userOp),
      userOpHash: decision.pending.userOpHash,
      ownerAddress,
      chainId,
      entryPoint: decision.pending.entryPoint || addrs.entryPoint,
      accountAddress,
      reusedPending: true,
    });
    const installedBatch = decision.pending.nextBatch;
    if (installedBatch) {
      markBatchInstalled(accountAddress, installedBatch, chainId);
      clearIncompleteAfterNewBatchLanded(chainId, accountAddress);
    }
    return {
      txHash: submitted.hash,
      receipt: submitted.receipt,
      userOpHash: decision.pending.userOpHash,
      newKeyRoot: decision.pending.nextKeyRoot || null,
      nextBatch: decision.pending.nextBatch ?? null,
      previousKeyUsed: false,
      previousKeyUsedNote: '',
    };
  }

  const batch = await prepareReseedKey({ accountAddress, ownerAddress, chainId });
  const nextBatch = batch.nextBatch;
  const newKeyRoot = batch.merkleRoot;
  const rotateData = encodeFunctionData({
    abi: HashBasedValidatorABI,
    functionName: 'rotateKey',
    args: [newKeyRoot],
  });
  const execCallData = encodeFunctionData({
    abi: QuantumSafeAccountABI,
    functionName: 'execute',
    args: [currentValOnChain, 0n, rotateData],
  });

  const signedOp = await prepareAndSignUserOp({
    walletClient,
    accountAddress,
    ownerAddress,
    isPq: true,
    callData: execCallData,
    callGasLimit: 400000n,
    verificationGasLimit: PQ_VERIFICATION_GAS,
    preVerificationGas: 60000n,
    paymasterAndData: addrs.basicPaymaster,
    chainId,
    nextKeyCommitment: newKeyRoot,
    actionName: 'reseed',
    nextBatch,
    nextKeyRoot: newKeyRoot,
  });

  const submitted = await submitSignedUserOp({
    walletClient,
    userOp: signedOp.userOp,
    userOpHash: signedOp.userOpHash,
    ownerAddress,
    chainId,
    entryPoint: signedOp.entryPoint,
    accountAddress,
    reusedPending: signedOp.reusedPending,
  });

  const installedBatch = signedOp.nextBatch || nextBatch;
  if (installedBatch) {
    markBatchInstalled(accountAddress, installedBatch, chainId);
    clearIncompleteAfterNewBatchLanded(chainId, accountAddress);
  }

  return {
    txHash: submitted.hash,
    receipt: submitted.receipt,
    userOpHash: signedOp.userOpHash,
    newKeyRoot,
    nextBatch: signedOp.nextBatch || nextBatch,
    previousKeyUsed: !!signedOp.previousKeyUsed,
    previousKeyUsedNote: signedOp.previousKeyUsed ? previousKeyUsedMessage() : '',
  };
}

/**
 * Tops up the basicPaymaster deposit directly in EntryPoint.
 */
export async function topUpPaymasterDeposit({ walletClient, amountQms = '0.2', chainId = DEFAULT_CHAIN_ID, accountAddress }) {
  const { client, addrs } = accountAddress ? await accountCtx(accountAddress,chainId) : chainCtx(chainId);
  if (!walletClient) throw new Error('Wallet not connected');
  await assertEntryPointLive(chainId);
  const value = parseEther(amountQms.toString());
  if (value <= 0n) throw new Error('Top-up amount must be greater than zero.');

  try {
    await client.simulateContract({
      account: walletClient.account,
      address: addrs.entryPoint,
      abi: EntryPointABI,
      functionName: 'depositTo',
      args: [addrs.basicPaymaster],
      value,
    });
  } catch (err) {
    const e = new Error(
      err?.shortMessage || err?.message || 'EntryPoint.depositTo would revert. Paymaster was not topped up.'
    );
    e.cause = err;
    throw e;
  }

  const fees = await walletGasFees(chainId);
  await assertWalletChain(walletClient, chainId);
  const hash = await walletClient.writeContract({
    address: addrs.entryPoint,
    abi: EntryPointABI,
    functionName: 'depositTo',
    args: [addrs.basicPaymaster],
    value,
    ...fees,
  });
  const receipt = await client.waitForTransactionReceipt({ hash });
  assertMined(receipt, hash, 'Paymaster depositTo', chainId);
  return { txHash: hash, receipt, amountQms };
}

/**
 * Fetches the current deposited native balance of BasicPaymaster in EntryPoint.
 */
export async function getPaymasterDeposit(chainId = DEFAULT_CHAIN_ID, accountAddress) {
  try {
    const { client, addrs } = accountAddress ? await accountCtx(accountAddress,chainId) : chainCtx(chainId);
    const bal = await client.readContract({
      address: addrs.entryPoint,
      abi: EntryPointABI,
      functionName: 'balanceOf',
      args: [addrs.basicPaymaster],
    });
    return formatEther(bal);
  } catch (err) {
    console.warn('Error reading paymaster deposit:', err);
    return null;
  }
}

const USEROP_EVENT_TOPIC = toEventSelector(userOpEvent);
const ACCOUNT_CREATED_TOPIC =
  '0x33310a89c32d8cc00057ad6ef6274d2f8fe22389a992cf89983e09fc84f6cfff';

function hexNumber(v) {
  if (v == null || v === '') return 0;
  const s = String(v);
  if (s.startsWith('0x') || s.startsWith('0X')) return Number(BigInt(s));
  return Number(s);
}

function topicAddress(topic) {
  if (!topic) return '';
  return getAddress('0x' + String(topic).slice(-40));
}

function explorerTxHash(row) {
  return row?.transactionHash || row?.hash || row?.txHash || '';
}

async function fetchExplorerJson(url) {
  if (explorerFetchOverride) return explorerFetchOverride(url);
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const res = await fetch(url);
    if (res.status === 429) {
      lastErr = new Error('Explorer 429');
      await new Promise((resolve) => setTimeout(resolve, 700 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`Explorer ${res.status}`);
    return res.json();
  }
  throw lastErr || new Error('Explorer unavailable');
}

export function explorerRows(json) {
  if (json == null) {
    throw new Error('Explorer returned no result');
  }
  const status = json.status;
  const msg = String(json.message || '');
  const result = json.result;
  const blob = `${msg} ${typeof result === 'string' ? result : ''}`;
  if (status === '0' || status === 0) {
    if (/no (transaction|record|log|entry|logs found)/i.test(blob)) return [];
    throw new Error((msg || String(result || 'Explorer status 0')).slice(0, 160));
  }
  if (result == null) {
    throw new Error('Explorer returned no result');
  }
  if (Array.isArray(result)) return result;
  throw new Error((msg || 'Explorer result missing').slice(0, 160));
}

function parseExplorerUserOp(log, chainId, accountAddress) {
  const userOpHash = log.topics?.[1] || '';
  const txHash = explorerTxHash(log);
  let nonce;
  let success = true;
  let actualGasCost = '';
  let actualGasUsed;
  try {
    if (log.data && log.data !== '0x') {
      const decoded = decodeAbiParameters(
        [
          { type: 'uint256' },
          { type: 'bool' },
          { type: 'uint256' },
          { type: 'uint256' },
        ],
        log.data
      );
      nonce = decoded[0] != null ? String(decoded[0]) : undefined;
      success = Boolean(decoded[1]);
      actualGasCost = decoded[2] != null ? formatEther(decoded[2]) : '';
      actualGasUsed = decoded[3] != null ? Number(decoded[3]) : undefined;
    }
  } catch {
    /* keep defaults */
  }
  const tsRaw = log.timeStamp || log.timestamp;
  return {
    id: (userOpHash || txHash).toLowerCase(),
    type: 'userop',
    source: 'chain',
    txHash,
    userOpHash,
    account: log.topics?.[2] ? topicAddress(log.topics[2]) : accountAddress,
    chainId: Number(chainId),
    success,
    nonce,
    paymaster: log.topics?.[3] ? topicAddress(log.topics[3]) : '',
    actualGasUsed,
    actualGasCost,
    blockNumber: hexNumber(log.blockNumber),
    ts: tsRaw ? hexNumber(tsRaw) * 1000 : Date.now(),
  };
}

function pushNativeMove(items, { hash, from, to, value, blockNumber, ts, account, chainId }) {
  const sender = account.toLowerCase();
  const amount = formatEther(value);
  if (to === sender) {
    items.push({
      id: (hash || `deposit_${blockNumber}_${value}`).toLowerCase(),
      type: 'deposit',
      source: 'chain',
      txHash: hash,
      account,
      chainId: Number(chainId),
      amount,
      to: account,
      success: true,
      blockNumber,
      ts,
    });
  } else if (from === sender) {
    items.push({
      id: (hash || `send_${blockNumber}_${value}`).toLowerCase(),
      type: 'send',
      source: 'chain',
      txHash: hash,
      account,
      chainId: Number(chainId),
      amount,
      to,
      success: true,
      blockNumber,
      ts,
    });
  }
}

async function fetchExplorerActivity({ accountAddress, chainId, addrs, cfg }) {
  const api = cfg.explorerApiUrl;
  if (!api) return [];
  const sender = getAddress(accountAddress);
  const topicAccount = `0x${sender.slice(2).toLowerCase().padStart(64, '0')}`;
  const items = [];
  let modules = 0;

  const tryModule = async (fn) => {
    try {
      await fn();
      modules += 1;
    } catch (err) {
      console.warn('Explorer activity module failed', err?.message || err);
    }
  };

  await tryModule(async () => {
    const logsJson = await fetchExplorerJson(
      `${api}?module=logs&action=getLogs&fromBlock=0&toBlock=latest` +
        `&address=${addrs.entryPoint}&topic0=${USEROP_EVENT_TOPIC}&topic2=${topicAccount}&topic0_2_opr=and`
    );
    for (const log of explorerRows(logsJson)) {
      items.push(parseExplorerUserOp(log, chainId, sender));
    }
  });

  await tryModule(async () => {
    const createdJson = await fetchExplorerJson(
      `${api}?module=logs&action=getLogs&fromBlock=0&toBlock=latest` +
        `&address=${addrs.accountFactory}&topic0=${ACCOUNT_CREATED_TOPIC}&topic1=${topicAccount}&topic0_1_opr=and`
    );
    for (const log of explorerRows(createdJson)) {
      const hash = explorerTxHash(log);
      items.push({
        id: (hash || `deploy_${log.blockNumber}`).toLowerCase() + ':deploy',
        type: 'deploy',
        source: 'chain',
        txHash: hash,
        account: sender,
        chainId: Number(chainId),
        success: true,
        blockNumber: hexNumber(log.blockNumber),
        ts: log.timeStamp ? hexNumber(log.timeStamp) * 1000 : Date.now(),
      });
    }
  });

  await tryModule(async () => {
    const txJson = await fetchExplorerJson(
      `${api}?module=account&action=txlist&address=${sender}&sort=desc`
    );
    for (const tx of explorerRows(txJson)) {
      if (String(tx.isError) === '1') continue;
      const hash = explorerTxHash(tx);
      const value = BigInt(tx.value || '0');
      const to = (tx.to || '').toLowerCase();
      const from = (tx.from || '').toLowerCase();
      const created = (tx.contractAddress || '').toLowerCase();
      const ts = hexNumber(tx.timeStamp) * 1000;
      const blockNumber = hexNumber(tx.blockNumber);
      if (created === sender.toLowerCase() || (tx.functionName || '').includes('createAccount')) {
        items.push({
          id: hash.toLowerCase() + ':deploy',
          type: 'deploy',
          source: 'chain',
          txHash: hash,
          account: sender,
          chainId: Number(chainId),
          success: true,
          blockNumber,
          ts,
        });
      }
      if (value > 0n) {
        pushNativeMove(items, {
          hash,
          from,
          to,
          value,
          blockNumber,
          ts,
          account: sender,
          chainId,
        });
      }
    }
  });

  await tryModule(async () => {
    const intJson = await fetchExplorerJson(
      `${api}?module=account&action=txlistinternal&address=${sender}&sort=desc`
    );
    for (const tx of explorerRows(intJson)) {
      if (String(tx.isError) === '1' || String(tx.errCode) === '1') continue;
      const value = BigInt(tx.value || '0');
      if (value <= 0n) continue;
      pushNativeMove(items, {
        hash: explorerTxHash(tx),
        from: (tx.from || '').toLowerCase(),
        to: (tx.to || '').toLowerCase(),
        value,
        blockNumber: hexNumber(tx.blockNumber),
        ts: hexNumber(tx.timeStamp) * 1000,
        account: sender,
        chainId,
      });
    }
  });

  if (!modules) throw new Error('Explorer activity unavailable');

  const ops = items.filter((i) => i.txHash && (i.type === 'userop' || i.userOpHash));
  for (const item of items) {
    if (item.txHash || (item.type !== 'send' && item.type !== 'deposit')) continue;
    const match = ops.find((o) => o.blockNumber === item.blockNumber);
    if (match?.txHash) {
      item.txHash = match.txHash;
      item.id = match.txHash.toLowerCase();
    }
  }

  return mergeActivity([], await enrichChainUserOps({ items, client: await accountCtx(accountAddress, chainId).client, entryPoint: addrs.entryPoint, symbol: cfg.symbol, tokens: listWalletTokens(chainId, accountAddress) }));
}

function rpcLogChunk(chainId) {
  const id = Number(chainId);
  if (id === QMS_CHAIN_ID) return 99n;
  // sepolia.base.org: "eth_getLogs is limited to a 200 range"
  if (id === BASE_SEPOLIA_CHAIN_ID) return 199n;
  return 2000n;
}

/**
 * Smart-account history: explorer logs (full range) plus RPC fallback.
 * QMS public RPC caps eth_getLogs at 100 blocks; Base Sepolia caps at 200.
 * Etherscan-style APIs need a key from the browser, so Blockscout is primary.
 */
export async function fetchAccountUserOps({
  accountAddress,
  chainId = DEFAULT_CHAIN_ID,
  fromBlock,
  lookbackBlocks,
} = {}) {
  if (!accountAddress) return { items: [], scannedFrom: null, scannedTo: null };
  const { client, addrs, cfg } = await accountCtx(accountAddress, chainId);
  const latest = await client.getBlockNumber();

  try {
    const explorerItems = await fetchExplorerActivity({
      accountAddress,
      chainId,
      addrs,
      cfg,
    });
    if (explorerItems.length) {
      return { items: explorerItems, scannedFrom: 0n, scannedTo: latest, source: 'explorer' };
    }
  } catch (err) {
    console.warn('Explorer activity fetch failed', err?.message || err);
  }

  const chunk = rpcLogChunk(chainId);
  const defaultLookback = Number(chainId) === QMS_CHAIN_ID ? 20000n : 50000n;
  const lookback = lookbackBlocks != null ? BigInt(lookbackBlocks) : defaultLookback;
  let start;
  if (fromBlock != null) {
    start = BigInt(fromBlock);
  } else {
    start = latest > lookback ? latest - lookback : 0n;
  }
  if (start > latest) start = latest;
  if (start < 0n) start = 0n;

  const ranges = [];
  for (let b = start; b <= latest; b += chunk) {
    const to = b + chunk - 1n > latest ? latest : b + chunk - 1n;
    ranges.push([b, to]);
  }

  const logs = [];
  const event = parseAbiItem(
    'event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)'
  );
  const concurrency = 8;
  for (let i = 0; i < ranges.length; i += concurrency) {
    const slice = ranges.slice(i, i + concurrency);
    const parts = await Promise.all(
      slice.map(async ([from, to]) => {
        try {
          return await client.getLogs({
            address: addrs.entryPoint,
            event,
            args: { sender: accountAddress },
            fromBlock: from,
            toBlock: to,
          });
        } catch (err) {
          console.warn('UserOperationEvent getLogs chunk failed', Number(from), Number(to), err?.shortMessage || err?.message);
          return [];
        }
      })
    );
    for (const part of parts) {
      if (part?.length) logs.push(...part);
    }
  }

  const blockNums = [...new Set(logs.map((l) => l.blockNumber).filter((n) => n != null))];
  const tsByBlock = new Map();
  await Promise.all(
    blockNums.map(async (n) => {
      try {
        const block = await client.getBlock({ blockNumber: n });
        tsByBlock.set(String(n), Number(block.timestamp) * 1000);
      } catch {
        /* skip */
      }
    })
  );

  const items = logs.map((log) => {
    const args = log.args || {};
    const txHash = log.transactionHash || '';
    return {
      id: (args.userOpHash || txHash || '').toLowerCase(),
      type: 'userop',
      source: 'chain',
      txHash,
      userOpHash: args.userOpHash || '',
      account: args.sender || accountAddress,
      chainId: Number(chainId),
      success: Boolean(args.success),
      nonce: args.nonce != null ? String(args.nonce) : undefined,
      paymaster: args.paymaster || '',
      actualGasUsed: args.actualGasUsed != null ? Number(args.actualGasUsed) : undefined,
      actualGasCost: args.actualGasCost != null ? formatEther(args.actualGasCost) : '',
      blockNumber: log.blockNumber != null ? Number(log.blockNumber) : undefined,
      ts: tsByBlock.get(String(log.blockNumber)) || Date.now(),
    };
  });

  const enriched = await enrichChainUserOps({ items, client, entryPoint: addrs.entryPoint, symbol: cfg.symbol, tokens: listWalletTokens(chainId, accountAddress) });
  return { items: enriched, scannedFrom: start, scannedTo: latest, source: 'rpc' };
}

/** EIP-1271 demo: off-chain message signing never submits a UserOperation. */
export async function signAccountMessage({ walletClient, accountAddress, ownerAddress, message, chainId = DEFAULT_CHAIN_ID, salt = 0n, confirmedPq = false, expectedMode }) {
  if (!walletClient) throw new Error('Wallet not connected');
  await assertLiveSmartAccount({ ownerAddress, accountAddress, salt, chainId });
  const { client, addrs } = await accountCtx(accountAddress, chainId);
  const validator = await getActiveValidator(accountAddress, chainId);
  const mode = detectValidatorMode(validator, addrs);
  if (!['ecdsa', 'pq', 'hybrid', 'mldsa', 'hybrid-mldsa'].includes(mode)) throw new Error('Unknown active validator. Refresh before signing.');
  if (expectedMode && expectedMode !== mode) throw new Error('The validator changed. Review this message again.');
  if (usesWots(mode) && !confirmedPq) throw new Error('Confirm that message signing consumes one local WOTS leaf.');
  await assertWalletChain(walletClient, chainId);
  const {protocolVersion}=await accountCtx(accountAddress,chainId);
  if (!supportsAccountMessages(protocolVersion,mode)) throw new Error('Message signing is unavailable with v3 W-OTS+ and Hybrid. These one-time keys are reserved for transactions.');
  const hash = hashEip1271Message(message);
  const signingHash=accountSigningHash({protocolVersion,kind:'message',chainId,account:accountAddress,entryPoint:addrs.entryPoint,hash});
  if (usesMlDsa(mode)) return { hash, mode, signature: await signMlDsaAccountDigest({walletClient,accountAddress,ownerAddress,chainId,validator,mode,digest:signingHash}) };
  const walletMessage=protocolVersion === 3 ? {raw:signingHash} : String(message);
  let classical;
  if (mode !== 'pq') {
    const registered = await client.readContract({ address: validator, abi: ECDSAValidatorABI, functionName: 'owners', args: [accountAddress] });
    if (registered.toLowerCase() !== ownerAddress.toLowerCase()) throw new Error('Connect the registered ECDSA owner wallet.');
    classical = await walletClient.signMessage({ account: walletClient.account || ownerAddress, message: walletMessage });
    const signer = await recoverMessageAddress({ message: walletMessage, signature: classical });
    if (signer.toLowerCase() !== registered.toLowerCase()) throw new Error('The wallet returned a signature from a different owner.');
  }
  if (!usesWots(mode)) return { hash, signature: classical, mode };
  const ctx = await resolveWotsSigningContext(accountAddress, ownerAddress, chainId, validator);
  return withWotsAccountLock(chainId, accountAddress, async () => {
    requireSessionSeed(ctx.seedId, ctx.batchNumber, chainId);
    if (getStoredBatch(ctx.seedId, ctx.batchNumber, chainId).merkleRoot.toLowerCase() !== ctx.merkleRoot.toLowerCase()) throw wotsRootMismatchError();
    // Empty retry hash deliberately forces a fresh leaf for every message.
    const pick = await selectWotsLeafForHash(accountAddress, chainId, validator, '');
    if ((await getActiveValidator(accountAddress, chainId)).toLowerCase() !== validator.toLowerCase()) throw new Error('The validator changed before message signing.');
    const signature = await signAndSpendMessageLeaf({ hash,
      spend: { chainId, account: accountAddress, validator, epoch: pick.epoch, leafIndex: pick.leafIndex, batchNumber: ctx.batchNumber },
      sign: () => {
        const wots = signWotsUserOp(ctx.seedId, ctx.batchNumber, pick.leafIndex, hash, chainId);
        return mode === 'hybrid' ? encodeHybridSignature(classical, wots) : wots;
      },
    });
    return { hash, signature, mode, leafIndex: pick.leafIndex };
  });
}

export async function verifyAccountMessage({ accountAddress, message, signature, chainId = DEFAULT_CHAIN_ID }) {
  const hash = hashEip1271Message(message);
  assertMessageSignature(signature);
  const magic = await getPublicClient(chainId).readContract({ address: accountAddress, abi: QuantumSafeAccountABI,
    functionName: 'isValidSignature', args: [hash, signature] });
  return { hash, magic, valid: isEip1271Valid(magic) };
}

export async function clearRecoveryRoot({accountAddress,ownerAddress,walletClient,chainId=DEFAULT_CHAIN_ID,onBeforeEcdsaSign}) {
  const ctx=await accountCtx(accountAddress,chainId);
  if (ctx.protocolVersion !== 3) throw new Error('Clearing recovery is available on v3 accounts.');
  const validator=await resolveActiveWotsValidator(accountAddress,chainId);
  return executeAccountCalls({walletClient,accountAddress,ownerAddress,chainId,onBeforeEcdsaSign,calls:[{to:validator,value:0n,data:encodeFunctionData({abi:HashBasedValidatorABI,functionName:'clearRecoveryRoot'})}]});
}

export async function predictProtectionAccountAddress({ownerAddress,protection='ecdsa',merkleRoot,expandedPublicKey,salt=0n,chainId=DEFAULT_CHAIN_ID}) {
  const {client,addrs}=chainCtx(chainId);
  const initial=validatorSwitchConfig(signupProtection(protection).mode,addrs,ownerAddress,merkleRoot,expandedPublicKey);
  return client.readContract({address:addrs.accountFactory,abi:QuantumSafeAccountFactoryABI,functionName:'getAddress',args:[initial.address,initial.initData,BigInt(salt)]});
}

/** Resume only an already-submitted factory transaction. Never starts another deployment. */
export async function resumePendingAccountCreate({ownerAddress,chainId=DEFAULT_CHAIN_ID,onStage,storage}) {
  const pending=readPendingCreate(ownerAddress,chainId,storage);
  if(!pending?.hash)return null;
  const {client,addrs}=chainCtx(chainId);
  onStage?.('submitted',{txHash:pending.hash});
  try {
    const receipt=await client.waitForTransactionReceipt({hash:pending.hash});
    assertMined(receipt,pending.hash,'Account creation',chainId);
    pending.accountAddress=createdAccountFromReceipt(receipt,addrs.accountFactory)||pending.accountAddress;
    if(!pending.accountAddress || !await checkIsAccountDeployed(pending.accountAddress,chainId) || !accountUsesEntryPoint(await getAccountEntryPoint(pending.accountAddress,chainId),addrs.entryPoint)) throw new Error('The submitted account creation has no deployed v3 account. Check its receipt before retrying.');
    clearPendingCreate(ownerAddress,chainId,storage);
    onStage?.('created',{txHash:pending.hash,accountAddress:pending.accountAddress});
    return {txHash:pending.hash,receipt,accountAddress:pending.accountAddress,recovered:true};
  } catch(error){if(shouldClearFailedPendingCreate(error))clearPendingCreate(ownerAddress,chainId,storage);throw error;}
}

async function signMlDsaAccountDigest({walletClient,accountAddress,ownerAddress,chainId,validator,mode,digest,onBeforeEcdsaSign,actionName='action'}) {
  const client = getPublicClient(chainId);
  const keyHash = await client.readContract({address:validator,abi:MLDSAValidatorABI,functionName:'publicKeyHashes',args:[accountAddress]});
  let ownerSignature;
  if(mode==='hybrid-mldsa') {
    const owner = await client.readContract({address:validator,abi:MLDSAValidatorABI,functionName:'owners',args:[accountAddress]});
    ownerSignature = await signHybridOwner({walletClient,ownerAddress,registeredOwner:owner,userOpHash:digest,onBeforeEcdsaSign,actionName});
  }
  if((await getActiveValidator(accountAddress,chainId)).toLowerCase()!==validator.toLowerCase()) throw new Error('Protection changed. Review this action again.');
  const signature = await signFromMlDsaVault({account:accountAddress,chainId,keyHash,digest,passphrase:mlDsaSession.getSessionPassphrase()});
  mlDsaSession.touchWotsIdle();
  return mode==='hybrid-mldsa'?encodeHybridMlDsaSignature(ownerSignature,signature):signature;
}

export async function rotateMlDsaAccountKey({walletClient,accountAddress,ownerAddress,chainId=DEFAULT_CHAIN_ID,expandedPublicKey,onBeforeEcdsaSign,usePaymaster=false}) {
  const {addrs,protocolVersion}=await accountCtx(accountAddress,chainId);
  const validator=await getActiveValidator(accountAddress,chainId);
  if(protocolVersion!==3 || !usesMlDsa(detectValidatorMode(validator,addrs))) throw new Error('ML-DSA protection must be active before rotating its key.');
  return executeAccountCalls({walletClient,accountAddress,ownerAddress,chainId,onBeforeEcdsaSign,usePaymaster,calls:[{to:validator,value:0n,data:encodeFunctionData({abi:MLDSAValidatorABI,functionName:'rotateKey',args:[expandedPublicKey]})}]});
}

export async function getMlDsaOwnerRecovery({accountAddress,chainId=DEFAULT_CHAIN_ID}) {
  const {addrs,protocolVersion}=await accountCtx(accountAddress,chainId);
  const validator=await getActiveValidator(accountAddress,chainId);
  if(protocolVersion!==3 || !usesMlDsa(detectValidatorMode(validator,addrs))) throw new Error('ML-DSA protection must be active.');
  const enabled=await getPublicClient(chainId).readContract({address:validator,abi:MLDSAValidatorABI,functionName:'ownerRecoveryEnabled',args:[accountAddress]});
  return {validator,enabled};
}
export async function setMlDsaOwnerRecovery({walletClient,accountAddress,ownerAddress,chainId=DEFAULT_CHAIN_ID,enabled,expectedValidator,onBeforeEcdsaSign}) {
  if(typeof enabled!=='boolean')throw new Error('Choose a recovery setting.');
  const {validator}=await getMlDsaOwnerRecovery({accountAddress,chainId});
  if(!expectedValidator || validator.toLowerCase()!==expectedValidator.toLowerCase())throw new Error('Protection changed. Review this setting again.');
  return executeAccountCalls({walletClient,accountAddress,ownerAddress,chainId,onBeforeEcdsaSign,usePaymaster:false,calls:[{to:validator,value:0n,data:encodeFunctionData({abi:MLDSAValidatorABI,functionName:'setOwnerRecoveryEnabled',args:[enabled]})}]});
}

export async function getSwitchSpendingKeysSnapshot(accountAddress,chainId=DEFAULT_CHAIN_ID) {
  if(!accountAddress)throw new Error('Choose a smart account first.');
  // Unlike the general capability probe, this review must not hide RPC errors.
  const client=getPublicClient(chainId);
  const [version,capability]=await Promise.all([
    client.readContract({address:accountAddress,abi:QuantumSafeAccountABI,functionName:'VERSION'}),
    client.readContract({address:accountAddress,abi:QuantumSafeAccountABI,functionName:'SESSION_KEYS_VERSION'}),
  ]);
  if(!supportsSessionKeys(version,capability))throw new Error('Spending-key support could not be verified.');
  return readSpendingKeyReminder({client:getPublicClient(chainId),accountAddress,localKeys:listLocalSessionKeys(chainId,accountAddress),readKey:key=>getSessionKeyState(accountAddress,key,chainId)});
}
