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
  parseAbiItem,
  decodeAbiParameters,
  isAddress,
  getAddress,
  toBytes,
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
} from './addresses.js';
import { mergeActivity } from '../utils/activityLog.js';
import {
  EntryPointABI,
  QuantumSafeAccountFactoryABI,
  QuantumSafeAccountABI,
  ECDSAValidatorABI,
  HashBasedValidatorABI,
  BasicPaymasterABI,
} from './abis.js';
import {
  buildBatchFromSeed,
  generatePQKeyBatch,
  readExistingWotsSeed,
  requireSessionSeed,
  signWotsUserOp,
  findWotsBatchForRoot,
  copyWotsBatch,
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

const publicClients = {
  [qmsTestnet.id]: createPublicClient({
    chain: qmsTestnet,
    transport: http(qmsTestnet.rpcUrls.default.http[0]),
  }),
  [baseSepolia.id]: createPublicClient({
    chain: baseSepolia,
    transport: http(baseSepolia.rpcUrls.default.http[0]),
  }),
  [arbitrumSepolia.id]: createPublicClient({
    chain: arbitrumSepolia,
    transport: http(arbitrumSepolia.rpcUrls.default.http[0]),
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

const HANDLE_OPS_GAS = 3_500_000n;
const CREATE_ACCOUNT_GAS = 2_000_000n;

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

function readUserOpOutcome(receipt, userOpHash) {
  if (!receipt?.logs?.length) return { found: false, success: false };
  try {
    const userOpLogs = parseEventLogs({
      abi: EntryPointABI,
      eventName: 'UserOperationEvent',
      logs: receipt.logs,
    });
    const match =
      userOpLogs.find((l) => l.args.userOpHash?.toLowerCase() === userOpHash?.toLowerCase()) ||
      userOpLogs[0];
    if (!match) return { found: false, success: false };
    return {
      found: true,
      success: Boolean(match.args.success),
      actualGasUsed: match.args.actualGasUsed,
      actualGasCost: match.args.actualGasCost,
    };
  } catch {
    return { found: false, success: false };
  }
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
  const { client, addrs } = chainCtx(chainId);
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

async function assertPaymasterCanSponsor(userOp, chainId = DEFAULT_CHAIN_ID) {
  const pm = userOp?.paymasterAndData;
  if (!pm || pm === '0x') return;
  const { client, addrs } = chainCtx(chainId);
  const maxCost =
    (userOp.callGasLimit + userOp.verificationGasLimit + userOp.preVerificationGas) * userOp.maxFeePerGas;
  let deposit;
  try {
    deposit = await client.readContract({
      address: addrs.entryPoint,
      abi: EntryPointABI,
      functionName: 'balanceOf',
      args: [addrs.basicPaymaster],
    });
  } catch (e) {
    const err = new Error('Could not read the paymaster deposit on EntryPoint. Refresh and try again.');
    err.cause = e;
    throw err;
  }
  if (deposit < maxCost) {
    const err = new Error(
      'The paymaster deposit on EntryPoint is too small to sponsor this UserOp. Top up the paymaster in Settings, then retry.'
    );
    err.code = 'PAYMASTER_DEPOSIT_LOW';
    throw err;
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
    return 'The paymaster rejected this UserOp. Check the paymaster deposit in Settings.';
  }
  if (/account validation failed|signature validation failed/i.test(raw)) {
    return 'The smart account rejected the signature. For Winternitz OTS, this browser must have the same local one-time keys that were registered on-chain. For ECDSA, connect the owner wallet that created the account.';
  }
  if (/invalid nonce/i.test(raw)) {
    return 'This UserOp nonce was already used. Refresh and try again.';
  }
  if (/insufficient deposit/i.test(raw)) {
    return 'No paymaster and the smart account has no EntryPoint deposit. Deposit native tokens to the smart account or top up the paymaster.';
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
 * Picks the account this owner actually has: a stored live contract first,
 * then the ECDSA CREATE2 address (for first-time create / pre-fund).
 */
export async function resolveSmartAccount({ ownerAddress, storedAddress, salt = 0n, chainId = DEFAULT_CHAIN_ID }) {
  const { addrs } = chainCtx(chainId);
  const ecdsaPredicted = ownerAddress
    ? await predictSmartAccountAddress(ownerAddress, addrs.ecdsaValidator, salt, chainId)
    : null;
  const stored = checksumAddress(storedAddress);

  if (stored && ownerAddress && !isHashFallbackAccount(ownerAddress, stored, salt, chainId)) {
    if (await checkIsAccountDeployed(stored, chainId)) {
      return { address: stored, deployed: true, source: 'stored' };
    }
  }

  if (ecdsaPredicted && (await checkIsAccountDeployed(ecdsaPredicted, chainId))) {
    return { address: checksumAddress(ecdsaPredicted), deployed: true, source: 'ecdsa-create2' };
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

function failUserOp({ hash, userOpHash, receipt, outcome }) {
  const reverted = receiptFailed(receipt);
  let msg;
  if (outcome.found && !outcome.success) {
    msg = `The UserOperation ran, but the inner call failed (setValidator/execute reverted). Outer handleOps still shows success on the explorer. Tx: ${hash}`;
  } else if (reverted) {
    msg = `EntryPoint.handleOps reverted, so no UserOperation executed. MetaMask “failed” is the real result — this is not an explorer false success. Tx: ${hash}`;
  } else {
    msg = `The outer transaction was mined without a UserOperationEvent. No UserOp executed. Tx: ${hash}`;
  }
  const revErr = new Error(msg);
  revErr.txHash = hash;
  revErr.userOpHash = userOpHash;
  revErr.receipt = receipt;
  revErr.isUserOpReverted = Boolean(outcome.found);
  revErr.isUserOpMissing = !outcome.found;
  throw revErr;
}

async function simulateHandleOps(walletClient, userOp, beneficiary, chainId = DEFAULT_CHAIN_ID, entryPointAddress) {
  const { client, addrs } = chainCtx(chainId);
  const ep = entryPointAddress || addrs.entryPoint;
  await assertEntryPointLive(chainId, ep);
  try {
    await client.simulateContract({
      account: walletClient.account || beneficiary,
      address: ep,
      abi: EntryPointABI,
      functionName: 'handleOps',
      args: [[userOp], beneficiary],
      gas: HANDLE_OPS_GAS,
    });
  } catch (err) {
    const e = new Error(humanizeHandleOpsError(err));
    e.cause = err;
    e.code = 'HANDLE_OPS_SIM_FAIL';
    throw e;
  }
}

async function submitHandleOps(walletClient, userOp, beneficiary, chainId = DEFAULT_CHAIN_ID, entryPointAddress) {
  const { addrs } = chainCtx(chainId);
  const ep = entryPointAddress || addrs.entryPoint;
  await simulateHandleOps(walletClient, userOp, beneficiary, chainId, ep);
  const fees = await walletGasFees(chainId);
  return walletClient.writeContract({
    address: ep,
    abi: EntryPointABI,
    functionName: 'handleOps',
    args: [[userOp], beneficiary],
    gas: HANDLE_OPS_GAS,
    ...fees,
  });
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

async function readWotsEpoch(accountAddress, chainId, validator) {
  const { client } = chainCtx(chainId);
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
  const { client } = chainCtx(chainId);
  const onChainUsed = [];
  try {
    for (let i = 0; i < MAX_WOTS_LEAVES; i++) {
      onChainUsed[i] = await client.readContract({
        address: validator,
        abi: HashBasedValidatorABI,
        functionName: 'isLeafUsed',
        args: [accountAddress, BigInt(i)],
      });
    }
  } catch (e) {
    throw leafReadError(e);
  }
  return onChainUsed;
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
  const { addrs } = chainCtx(chainId);
  const validator = hashBasedValidator || addrs.hashBasedValidator;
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
  const { addrs } = chainCtx(chainId);
  const validator = hashBasedValidator || addrs.hashBasedValidator;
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

/**
 * Deploys a new QuantumSafe smart account via AccountFactory.
 */
export async function deploySmartAccount({
  walletClient,
  ownerAddress,
  validatorAddress,
  salt = 0n,
  chainId = DEFAULT_CHAIN_ID,
}) {
  const { client, addrs, cfg } = chainCtx(chainId);
  if (!walletClient) throw new Error('Wallet not connected');
  if (!ownerAddress) throw new Error('Owner address is required');
  if (!(await hasCode(addrs.accountFactory, chainId))) {
    throw new Error(`Account factory is not deployed on ${cfg.name}. Redeploy contracts before creating an account.`);
  }

  // Always CREATE2 with ECDSA so the address matches factory.getAddress(owner, salt)
  // and stays the same after a later Winternitz OTS switch. PQ-first create uses a different salt hash.
  const factoryValidator = addrs.ecdsaValidator;
  if (
    validatorAddress &&
    validatorAddress.toLowerCase() !== factoryValidator.toLowerCase()
  ) {
    console.warn(
      'deploySmartAccount ignores a non-ECDSA initial validator so CREATE2 stays the predicted address. Switch to Winternitz OTS after create.'
    );
  }
  const initData = encodeAbiParameters([{ type: 'address' }], [ownerAddress]);

  const predicted = await client.readContract({
    address: addrs.accountFactory,
    abi: QuantumSafeAccountFactoryABI,
    functionName: 'getAddress',
    args: [factoryValidator, initData, salt],
  });

  if (await checkIsAccountDeployed(predicted, chainId)) {
    return {
      txHash: null,
      receipt: null,
      accountAddress: predicted,
      alreadyDeployed: true,
    };
  }

  try {
    await client.simulateContract({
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
    hash = await walletClient.writeContract({
      address: addrs.accountFactory,
      abi: QuantumSafeAccountFactoryABI,
      functionName: 'createAccount',
      args: [factoryValidator, initData, salt],
      gas: CREATE_ACCOUNT_GAS,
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

  const receipt = await client.waitForTransactionReceipt({ hash });
  assertMined(receipt, hash, 'Factory createAccount', chainId);

  if (!(await checkIsAccountDeployed(predicted, chainId))) {
    const err = new Error(
      `createAccount mined but no bytecode at ${predicted}. The factory did not deploy your smart account. Tx: ${hash}`
    );
    err.txHash = hash;
    throw err;
  }

  return {
    txHash: hash,
    receipt,
    accountAddress: predicted,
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
  return buildBatchFromSeed(seed, accountAddress, 1).merkleRoot;
}

function batchStorageKey(ownerAddress, chainId = DEFAULT_CHAIN_ID) {
  return `quantumsafe_batch_${Number(chainId)}_${ownerAddress.toLowerCase()}`;
}

async function resolveWotsSigningContext(accountAddress, ownerAddress, chainId = DEFAULT_CHAIN_ID, hashBasedValidator) {
  const { client, addrs } = chainCtx(chainId);
  const validator = hashBasedValidator || addrs.hashBasedValidator;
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
  userOp,
  userOpHash,
  chainId = DEFAULT_CHAIN_ID,
  hashBasedValidator,
  nextKeyCommitment,
  actionName = 'action',
  onBeforeEcdsaSign,
}) {
  if (isPq) {
    const ctx = await resolveWotsSigningContext(accountAddress, ownerAddress, chainId, hashBasedValidator);
    const allowLastLeaf = !!nextKeyCommitment;
    return withWotsAccountLock(chainId, accountAddress, async () => {
      requireSessionSeed(ctx.seedId, ctx.batchNumber, chainId);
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
      };
      if (pick.reused && pick.signature) {
        userOp.signature = pick.signature;
        return { ...ctx, leafIndex: pick.leafIndex, reused: true, epoch: pick.epoch, validator: pick.validator };
      }
      markLeafSpent(spendArgs);
      const signature = signWotsUserOp(ctx.seedId, ctx.batchNumber, pick.leafIndex, userOpHash, chainId, {
        nextKeyCommitment,
      });
      markLeafSpent({ ...spendArgs, signature });
      userOp.signature = signature;
      return { ...ctx, leafIndex: pick.leafIndex, reused: false, epoch: pick.epoch, validator: pick.validator };
    });
  }
  if (typeof onBeforeEcdsaSign === 'function') {
    await onBeforeEcdsaSign(actionName);
  }
  userOp.signature = await walletClient.signMessage({
    account: walletClient.account || ownerAddress,
    message: { raw: userOpHash },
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
}) {
  const { addrs } = chainCtx(chainId);
  const ep = entryPointAddress || addrs.entryPoint;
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
    });
    if (decision.action === 'clear-and-sign') {
      clearPendingUserOp(chainId, accountAddress);
    } else if (decision.action === 'fee-stale') {
      throw pendingFeeStaleError();
    } else if (decision.action === 'resubmit') {
      return {
        userOp: deserializeUserOp(decision.pending.userOp),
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
  if (!skipPaymasterCheck && userOp.paymasterAndData && userOp.paymasterAndData !== '0x') {
    await assertPaymasterCanSponsor(userOp, chainId);
  }
  const userOpHash = await computeUserOpHash(userOp, chainId, ep);
  const signedMeta = await signUserOp({
    walletClient,
    accountAddress,
    ownerAddress,
    isPq,
    userOp,
    userOpHash,
    chainId,
    hashBasedValidator,
    nextKeyCommitment,
    actionName,
    onBeforeEcdsaSign,
  });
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
  const { client } = chainCtx(chainId);
  const beneficiary = walletClient.account?.address || ownerAddress;
  try {
    const hash = await submitHandleOps(walletClient, userOp, beneficiary, chainId, entryPoint);
    const receipt = await client.waitForTransactionReceipt({ hash });
    assertMined(receipt, hash, minedLabel, chainId);
    const outcome = readUserOpOutcome(receipt, userOpHash);
    await maybeClearPendingAfterNonce(accountAddress, chainId, entryPoint);
    if (!outcome.found || !outcome.success) {
      failUserOp({ hash, userOpHash, receipt, outcome });
    }
    return { hash, receipt, outcome };
  } catch (err) {
    if (reusedPending && isUnderpricedFeeError(err)) {
      throw pendingFeeStaleError();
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
  newValidator = 'pq', // 'pq' or 'ecdsa'
  usePaymaster = true,
  chainId = DEFAULT_CHAIN_ID,
  pqBatch = null,
  onBeforeEcdsaSign,
}) {
  const { client, addrs } = chainCtx(chainId);
  if (!walletClient) throw new Error('Wallet not connected');
  await assertLiveSmartAccount({ ownerAddress, accountAddress, chainId });

  const currentValOnChain = await getActiveValidator(accountAddress, chainId);
  const isCurrentPq =
    currentValOnChain?.toLowerCase() === addrs.hashBasedValidator.toLowerCase();
  const targetIsPq = newValidator === 'pq';
  if (targetIsPq === isCurrentPq) {
    const err = new Error(
      targetIsPq
        ? 'Winternitz OTS is already the active validator on this smart account.'
        : 'ECDSA is already the active validator on this smart account.'
    );
    err.code = 'ALREADY_ACTIVE';
    throw err;
  }

  const targetValidatorAddress = targetIsPq
    ? addrs.hashBasedValidator
    : addrs.ecdsaValidator;

  let initData;
  let preparedPq = pqBatch;
  if (newValidator === 'pq') {
    if (!preparedPq?.merkleRoot) {
      preparedPq = await prepareNextPqBatch({ accountAddress, ownerAddress, chainId });
    }
    initData = encodeAbiParameters([{ type: 'bytes32' }], [preparedPq.merkleRoot]);
  } else {
    initData = encodeAbiParameters([{ type: 'address' }], [ownerAddress]);
  }

  const switchCallData = encodeFunctionData({
    abi: QuantumSafeAccountABI,
    functionName: 'setValidator',
    args: [targetValidatorAddress, initData],
  });

  if (isCurrentPq && !targetIsPq) {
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
    verificationGasLimit: isCurrentPq ? 450000n : 300000n,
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
    nextBatch: preparedPq?.batchNumber || null,
    merkleRoot: preparedPq?.merkleRoot || null,
    previousKeyUsed: !!prepared.previousKeyUsed,
    previousKeyUsedNote: prepared.previousKeyUsed ? previousKeyUsedMessage() : '',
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
}) {
  const { client, addrs, cfg } = chainCtx(chainId);
  if (!walletClient) throw new Error('Wallet not connected');
  if (!recipientAddress) throw new Error('Recipient address is required');
  if (!amountQms || parseFloat(amountQms) <= 0) throw new Error('Valid transfer amount is required');
  await assertLiveSmartAccount({ ownerAddress, accountAddress, salt, chainId });

  const amountWei = parseEther(amountQms.toString());
  const accountBal = await client.getBalance({ address: accountAddress });
  if (accountBal < amountWei) {
    throw new Error(
      `Smart account holds ${formatEther(accountBal)} ${cfg.symbol}, which is less than the ${amountQms} ${cfg.symbol} you want to send. Deposit to the smart account first.`
    );
  }

  const execCallData = encodeFunctionData({
    abi: QuantumSafeAccountABI,
    functionName: 'execute',
    args: [recipientAddress, amountWei, '0x'],
  });

  const currentValOnChain = await getActiveValidator(accountAddress, chainId);
  const isPq =
    currentValOnChain?.toLowerCase() === addrs.hashBasedValidator.toLowerCase();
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
    callGasLimit: 150000n,
    verificationGasLimit: isPq ? 350000n : 220000n,
    preVerificationGas: 60000n,
    paymasterAndData: usePaymaster ? addrs.basicPaymaster : '0x',
    chainId,
    actionName: 'send',
    onBeforeEcdsaSign,
    skipPaymasterCheck: !usePaymaster,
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

  return {
    txHash: hash,
    receipt,
    userOpHash,
    amountQms,
    recipientAddress,
    success: true,
    actualGasUsed,
    actualGasCost,
    previousKeyUsed: !!prepared.previousKeyUsed,
    previousKeyUsedNote: prepared.previousKeyUsed ? previousKeyUsedMessage() : '',
  };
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
  const { client } = chainCtx(chainId);
  let legacy = getLegacyContractAddresses();
  if (accountAddress) {
    const matched = await resolveRetiredContracts(accountAddress, chainId);
    if (matched) legacy = matched;
  }
  const fees = await userOpGasFees(chainId);
  let isPq = false;
  if (accountAddress) {
    const currentValOnChain = await getActiveValidator(accountAddress, chainId);
    isPq = currentValOnChain?.toLowerCase() === legacy.hashBasedValidator.toLowerCase();
  }
  const callGasLimit = 150000n;
  const verificationGasLimit = isPq ? 350000n : 220000n;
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
  const { client, cfg } = chainCtx(chainId);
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
  const isPq = currentValOnChain?.toLowerCase() === legacy.hashBasedValidator.toLowerCase();
  const isEcdsa = currentValOnChain?.toLowerCase() === legacy.ecdsaValidator.toLowerCase();
  if (!isPq && !isEcdsa) {
    throw new Error(
      'This old account uses a validator this app cannot sign with. Connect the original owner wallet or restore the Winternitz OTS seeds used when the account was created.'
    );
  }

  const nonce = await getNonceOrThrow(accountAddress, chainId, legacy.entryPoint);
  const callGasLimit = 150000n;
  const verificationGasLimit = isPq ? 350000n : 220000n;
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
        hashBasedValidator: legacy.hashBasedValidator,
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
    hashBasedValidator: isPq ? legacy.hashBasedValidator : undefined,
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
  const hash = await walletClient.sendTransaction({
    to,
    value,
    ...fees,
  });

  const receipt = await client.waitForTransactionReceipt({ hash });
  assertMined(receipt, hash, 'Deposit to smart account', chainId);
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
  if (!accountAddress) return 16;
  const { client, addrs } = chainCtx(chainId);
  const validator = hashBasedValidator || addrs.hashBasedValidator;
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
    return 16;
  }
}

export function nextWotsBatchNumber(accountAddress, ownerAddress, chainId = DEFAULT_CHAIN_ID) {
  const listed = listWotsBatches([accountAddress, ownerAddress], MAX_WOTS_BATCH, chainId);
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
  const { client, addrs } = chainCtx(chainId);
  const validator = hashBasedValidator || addrs.hashBasedValidator;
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
  const { addrs, cfg } = chainCtx(chainId);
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
  const { client, cfg } = chainCtx(chainId);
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
  const { addrs } = chainCtx(chainId);
  const validator = hashBasedValidator || addrs.hashBasedValidator;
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
  const createFresh = async () => {
    const batchNumber = nextWotsBatchNumber(accountAddress, ownerAddress, chainId);
    if (!getSessionSeed(accountAddress, batchNumber, chainId)) {
      await createRandomEncryptedSeed({
        accountAddress,
        batchNumber,
        chainId,
      });
    }
    const batch = generatePQKeyBatch(accountAddress, batchNumber, chainId);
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
  if (!existing) return createFresh();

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
  const reused = generatePQKeyBatch(accountAddress, existing.batchNumber, chainId);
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
  const batch = generatePQKeyBatch(accountAddress, nextBatch, chainId);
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
  const { client, addrs } = chainCtx(chainId);
  if (!walletClient) throw new Error('Wallet not connected');
  await assertLiveSmartAccount({ ownerAddress, accountAddress, chainId });

  const currentValOnChain = await getActiveValidator(accountAddress, chainId);
  const isPq =
    currentValOnChain?.toLowerCase() === addrs.hashBasedValidator.toLowerCase();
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
    args: [addrs.hashBasedValidator, 0n, rotateData],
  });

  const signedOp = await prepareAndSignUserOp({
    walletClient,
    accountAddress,
    ownerAddress,
    isPq: true,
    callData: execCallData,
    callGasLimit: 400000n,
    verificationGasLimit: 450000n,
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
export async function topUpPaymasterDeposit({ walletClient, amountQms = '0.2', chainId = DEFAULT_CHAIN_ID }) {
  const { client, addrs } = chainCtx(chainId);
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
export async function getPaymasterDeposit(chainId = DEFAULT_CHAIN_ID) {
  const { client, addrs } = chainCtx(chainId);
  try {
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

const USEROP_EVENT_TOPIC =
  '0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f';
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
      nonce = decoded[0] != null ? Number(decoded[0]) : undefined;
      success = Boolean(decoded[1]);
      actualGasCost = decoded[2] != null ? formatEther(decoded[2]) : '';
      actualGasUsed = decoded[3] != null ? Number(decoded[3]) : undefined;
    }
  } catch {
    /* keep defaults */
  }
  const tsRaw = log.timeStamp || log.timestamp;
  return {
    id: (txHash || userOpHash).toLowerCase(),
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

  return mergeActivity([], items);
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
  const { client, addrs, cfg } = chainCtx(chainId);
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
      id: (txHash || args.userOpHash || '').toLowerCase(),
      type: 'userop',
      source: 'chain',
      txHash,
      userOpHash: args.userOpHash || '',
      account: args.sender || accountAddress,
      chainId: Number(chainId),
      success: Boolean(args.success),
      nonce: args.nonce != null ? Number(args.nonce) : undefined,
      paymaster: args.paymaster || '',
      actualGasUsed: args.actualGasUsed != null ? Number(args.actualGasUsed) : undefined,
      actualGasCost: args.actualGasCost != null ? formatEther(args.actualGasCost) : '',
      blockNumber: log.blockNumber != null ? Number(log.blockNumber) : undefined,
      ts: tsByBlock.get(String(log.blockNumber)) || Date.now(),
    };
  });

  return { items, scannedFrom: start, scannedTo: latest, source: 'rpc' };
}
