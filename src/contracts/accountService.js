/**
 * QuantumSafe Account Service & ERC-4337 UserOp Dispatcher
 * Interfaces with EntryPoint, AccountFactory, Validators, and Paymaster on QMS Testnet.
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
  isAddress,
  getAddress,
} from 'viem';
import { qmsTestnet } from '../config/wagmi.js';
import { CONTRACT_ADDRESSES } from './addresses.js';
import {
  EntryPointABI,
  QuantumSafeAccountFactoryABI,
  QuantumSafeAccountABI,
  ECDSAValidatorABI,
  HashBasedValidatorABI,
  BasicPaymasterABI,
} from './abis.js';
import {
  generatePQKeyBatch,
  getStoredBatch,
  signWotsUserOp,
  findWotsBatchForRoot,
  copyWotsBatch,
} from '../crypto/wots.js';

export const publicClient = createPublicClient({
  chain: qmsTestnet,
  transport: http(qmsTestnet.rpcUrls.default.http[0]),
});

const HANDLE_OPS_GAS = 3_500_000n;
const CREATE_ACCOUNT_GAS = 2_000_000n;

async function hasCode(address) {
  if (!address) return false;
  try {
    const bytecode = await publicClient.getBytecode({ address });
    return !!(bytecode && bytecode !== '0x');
  } catch {
    return false;
  }
}

export async function assertEntryPointLive() {
  const live = await hasCode(CONTRACT_ADDRESSES.entryPoint);
  if (live) return;
  const err = new Error(
    'QMS Testnet EntryPoint has no contract code (the chain was reset). The explorer can still mark handleOps as success because it is a call to an empty address. No UserOperation ran, and no QMS moved. Contracts must be redeployed before sends work.'
  );
  err.code = 'INFRA_MISSING';
  throw err;
}

export function isHashFallbackAccount(ownerAddress, accountAddress, salt = 0n) {
  if (!ownerAddress || !accountAddress) return false;
  return deriveFallbackAddress(ownerAddress, salt).toLowerCase() === accountAddress.toLowerCase();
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

function assertMined(receipt, hash, what) {
  if (receiptFailed(receipt)) {
    const err = new Error(`${what} reverted on QMS Testnet. No state changed. Tx: ${hash}`);
    err.txHash = hash;
    err.receipt = receipt;
    throw err;
  }
}

async function getNonceOrThrow(accountAddress) {
  try {
    return await publicClient.readContract({
      address: CONTRACT_ADDRESSES.entryPoint,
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

async function assertPaymasterCanSponsor(userOp) {
  const pm = userOp?.paymasterAndData;
  if (!pm || pm === '0x') return;
  const maxCost =
    (userOp.callGasLimit + userOp.verificationGasLimit + userOp.preVerificationGas) * userOp.maxFeePerGas;
  let deposit;
  try {
    deposit = await publicClient.readContract({
      address: CONTRACT_ADDRESSES.entryPoint,
      abi: EntryPointABI,
      functionName: 'balanceOf',
      args: [CONTRACT_ADDRESSES.basicPaymaster],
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
    return 'The smart account rejected the signature. For W-OTS+, this browser must have the same local one-time keys that were registered on-chain. For ECDSA, connect the owner wallet that created the account.';
  }
  if (/invalid nonce/i.test(raw)) {
    return 'This UserOp nonce was already used. Refresh and try again.';
  }
  if (/insufficient deposit/i.test(raw)) {
    return 'No paymaster and the smart account has no EntryPoint deposit. Deposit QMS to the smart account or top up the paymaster.';
  }
  if (/failed to pay missing funds/i.test(raw)) {
    return 'The smart account could not pre-fund the EntryPoint. Deposit QMS into the smart account first.';
  }
  if (/empty ops/i.test(raw)) {
    return 'No UserOperation was sent to EntryPoint.';
  }
  return err?.shortMessage || err?.message || 'EntryPoint.handleOps reverted on QMS Testnet.';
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
export async function resolveSmartAccount({ ownerAddress, storedAddress, salt = 0n }) {
  const ecdsaPredicted = ownerAddress
    ? await predictSmartAccountAddress(ownerAddress, CONTRACT_ADDRESSES.ecdsaValidator, salt)
    : null;
  const stored = checksumAddress(storedAddress);

  if (stored && ownerAddress && !isHashFallbackAccount(ownerAddress, stored, salt)) {
    if (await checkIsAccountDeployed(stored)) {
      return { address: stored, deployed: true, source: 'stored' };
    }
  }

  if (ecdsaPredicted && (await checkIsAccountDeployed(ecdsaPredicted))) {
    return { address: checksumAddress(ecdsaPredicted), deployed: true, source: 'ecdsa-create2' };
  }

  return {
    address: checksumAddress(ecdsaPredicted) || '',
    deployed: false,
    source: 'ecdsa-create2',
  };
}

export async function assertLiveSmartAccount({ ownerAddress, accountAddress, salt = 0n }) {
  if (!accountAddress || !isAddress(accountAddress, { strict: false })) {
    throw new Error('No smart account address yet. Create your smart account first.');
  }
  if (ownerAddress && isHashFallbackAccount(ownerAddress, accountAddress, salt)) {
    const err = new Error(
      'This address was guessed while the factory was offline. QMS there is not an ERC-4337 account. Create the real smart account from Create account, then retry.'
    );
    err.code = 'FALLBACK_ACCOUNT';
    throw err;
  }
  if (!(await checkIsAccountDeployed(accountAddress))) {
    throw new Error(
      'Your smart account is not deployed on QMS Testnet. Open Create account and deploy it. handleOps cannot run against an empty address.'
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

async function simulateHandleOps(walletClient, userOp, beneficiary) {
  await assertEntryPointLive();
  try {
    await publicClient.simulateContract({
      account: walletClient.account || beneficiary,
      address: CONTRACT_ADDRESSES.entryPoint,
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

async function submitHandleOps(walletClient, userOp, beneficiary) {
  await simulateHandleOps(walletClient, userOp, beneficiary);
  return walletClient.writeContract({
    address: CONTRACT_ADDRESSES.entryPoint,
    abi: EntryPointABI,
    functionName: 'handleOps',
    args: [[userOp], beneficiary],
    gas: HANDLE_OPS_GAS,
  });
}

/**
 * Predicts the deterministic smart account address for a given owner, validator, and salt.
 */
export async function predictSmartAccountAddress(
  ownerAddress,
  validatorAddress = CONTRACT_ADDRESSES.ecdsaValidator,
  salt = 0n
) {
  if (!ownerAddress) return null;

  let initData;
  if (validatorAddress.toLowerCase() === CONTRACT_ADDRESSES.hashBasedValidator.toLowerCase()) {
    const batch = getStoredBatch(ownerAddress, 1);
    initData = encodeAbiParameters([{ type: 'bytes32' }], [batch.merkleRoot]);
  } else {
    initData = encodeAbiParameters([{ type: 'address' }], [ownerAddress]);
  }

  try {
    const predicted = await publicClient.readContract({
      address: CONTRACT_ADDRESSES.accountFactory,
      abi: QuantumSafeAccountFactoryABI,
      functionName: 'getAddress',
      args: [validatorAddress, initData, salt],
    });
    return predicted;
  } catch (err) {
    console.warn('predictSmartAccountAddress readContract failed:', err?.message);
    return null;
  }
}

/**
 * Fallback deterministic calculation for address display before contract broadcast
 */
function deriveFallbackAddress(ownerAddress, salt = 0n) {
  try {
    const raw = keccak256(
      concat([
        CONTRACT_ADDRESSES.accountFactory,
        ownerAddress,
        pad(toHex(salt), { size: 32 }),
      ])
    );
    return `0x${raw.slice(26)}`;
  } catch {
    return CONTRACT_ADDRESSES.sampleAccount;
  }
}

/**
 * Checks if a contract is deployed at the given address.
 */
export async function checkIsAccountDeployed(accountAddress) {
  if (!accountAddress) return false;
  try {
    const bytecode = await publicClient.getBytecode({ address: accountAddress });
    return !!(bytecode && bytecode !== '0x');
  } catch (err) {
    console.warn('checkIsAccountDeployed error:', err);
    return false;
  }
}

/**
 * Checks the on-chain active validator module for a smart account.
 */
export async function getActiveValidator(accountAddress) {
  if (!accountAddress) return null;
  try {
    const val = await publicClient.readContract({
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
 * Detects if an account is locked with the legacy unspendable prototype dummy root.
 */
export async function isLegacyBrickedAccount(accountAddress) {
  if (!accountAddress) return false;
  try {
    const pk = await publicClient.readContract({
      address: CONTRACT_ADDRESSES.hashBasedValidator,
      abi: HashBasedValidatorABI,
      functionName: 'pqPublicKeys',
      args: [accountAddress],
    });
    return pk?.toLowerCase() === '0xb730edbd95133aafa21a822b4a50cc47e7bca7933947ca9410efde3560199cca'.toLowerCase();
  } catch {
    return false;
  }
}

/**
 * Finds the next unused OTS leaf index (0..15) for an account on-chain.
 */
export async function getNextUnusedLeafIndex(accountAddress) {
  if (!accountAddress) return 0;
  try {
    for (let i = 0; i < 16; i++) {
      const isUsed = await publicClient.readContract({
        address: CONTRACT_ADDRESSES.hashBasedValidator,
        abi: HashBasedValidatorABI,
        functionName: 'isLeafUsed',
        args: [accountAddress, BigInt(i)],
      });
      if (!isUsed) return i;
    }
    return 0;
  } catch (e) {
    console.warn('Error reading unused leaf index, falling back to 0:', e);
    return 0;
  }
}

/**
 * Deploys a new QuantumSafe smart account via AccountFactory.
 */
export async function deploySmartAccount({
  walletClient,
  ownerAddress,
  validatorAddress = CONTRACT_ADDRESSES.ecdsaValidator,
  salt = 0n,
}) {
  if (!walletClient) throw new Error('Wallet not connected');
  if (!ownerAddress) throw new Error('Owner address is required');
  if (!(await hasCode(CONTRACT_ADDRESSES.accountFactory))) {
    throw new Error('Account factory is not deployed on this QMS Testnet. Redeploy contracts before creating an account.');
  }

  // Always CREATE2 with ECDSA so the address matches factory.getAddress(owner, salt)
  // and stays the same after a later W-OTS+ switch. PQ-first create uses a different salt hash.
  const factoryValidator = CONTRACT_ADDRESSES.ecdsaValidator;
  if (
    validatorAddress &&
    validatorAddress.toLowerCase() !== factoryValidator.toLowerCase()
  ) {
    console.warn(
      'deploySmartAccount ignores a non-ECDSA initial validator so CREATE2 stays the predicted address. Switch to W-OTS+ after create.'
    );
  }
  const initData = encodeAbiParameters([{ type: 'address' }], [ownerAddress]);

  const predicted = await publicClient.readContract({
    address: CONTRACT_ADDRESSES.accountFactory,
    abi: QuantumSafeAccountFactoryABI,
    functionName: 'getAddress',
    args: [factoryValidator, initData, salt],
  });

  if (await checkIsAccountDeployed(predicted)) {
    return {
      txHash: null,
      receipt: null,
      accountAddress: predicted,
      alreadyDeployed: true,
    };
  }

  try {
    await publicClient.simulateContract({
      account: walletClient.account || ownerAddress,
      address: CONTRACT_ADDRESSES.accountFactory,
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

  const hash = await walletClient.writeContract({
    address: CONTRACT_ADDRESSES.accountFactory,
    abi: QuantumSafeAccountFactoryABI,
    functionName: 'createAccount',
    args: [factoryValidator, initData, salt],
    gas: CREATE_ACCOUNT_GAS,
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  assertMined(receipt, hash, 'Factory createAccount');

  if (!(await checkIsAccountDeployed(predicted))) {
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
export async function computeUserOpHash(userOp) {
  await assertEntryPointLive();
  try {
    return await publicClient.readContract({
      address: CONTRACT_ADDRESSES.entryPoint,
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
export function generatePQKeyRoot(accountAddress = 'quantum_safe_entropy_key') {
  const batch = getStoredBatch(accountAddress, 1);
  return batch.merkleRoot;
}

async function resolveWotsSigningContext(accountAddress, ownerAddress) {
  let expected;
  try {
    expected = await publicClient.readContract({
      address: CONTRACT_ADDRESSES.hashBasedValidator,
      abi: HashBasedValidatorABI,
      functionName: 'pqPublicKeys',
      args: [accountAddress],
    });
  } catch (e) {
    const err = new Error('Could not read the W-OTS+ public key on this smart account.');
    err.cause = e;
    throw err;
  }
  if (!expected || expected === `0x${'00'.repeat(32)}`) {
    throw new Error('This smart account has no W-OTS+ key on-chain. Switch to W-OTS+ first.');
  }

  const match = findWotsBatchForRoot(expected, [accountAddress, ownerAddress]);
  if (!match) {
    const err = new Error(
      'This browser does not have the W-OTS+ seeds that match the key on this smart account. Sends cannot be signed until those local keys are present (they were created when you first enabled W-OTS+ on this device).'
    );
    err.code = 'WOTS_SEED_MISSING';
    throw err;
  }

  if (match.seedId.toLowerCase() !== accountAddress.toLowerCase()) {
    copyWotsBatch(match.seedId, match.batchNumber, accountAddress, match.batchNumber);
  }
  if (ownerAddress) {
    localStorage.setItem(`quantumsafe_batch_${ownerAddress.toLowerCase()}`, String(match.batchNumber));
  }
  return { seedId: accountAddress, batchNumber: match.batchNumber, merkleRoot: expected };
}

async function signUserOp({ walletClient, accountAddress, ownerAddress, isPq, userOp, userOpHash }) {
  if (isPq) {
    const ctx = await resolveWotsSigningContext(accountAddress, ownerAddress);
    const leafIndex = await getNextUnusedLeafIndex(accountAddress);
    userOp.signature = signWotsUserOp(ctx.seedId, ctx.batchNumber, leafIndex, userOpHash);
    return ctx;
  }
  userOp.signature = await walletClient.signMessage({
    account: walletClient.account || ownerAddress,
    message: { raw: userOpHash },
  });
  return null;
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
}) {
  if (!walletClient) throw new Error('Wallet not connected');
  await assertLiveSmartAccount({ ownerAddress, accountAddress });

  const currentValOnChain = await getActiveValidator(accountAddress);
  const isCurrentPq =
    currentValOnChain?.toLowerCase() === CONTRACT_ADDRESSES.hashBasedValidator.toLowerCase();

  const targetValidatorAddress =
    newValidator === 'pq'
      ? CONTRACT_ADDRESSES.hashBasedValidator
      : CONTRACT_ADDRESSES.ecdsaValidator;

  let initData;
  if (newValidator === 'pq') {
    const batch = generatePQKeyBatch(accountAddress, 1);
    initData = encodeAbiParameters([{ type: 'bytes32' }], [batch.merkleRoot]);
  } else {
    initData = encodeAbiParameters([{ type: 'address' }], [ownerAddress]);
  }

  const switchCallData = encodeFunctionData({
    abi: QuantumSafeAccountABI,
    functionName: 'setValidator',
    args: [targetValidatorAddress, initData],
  });

  const nonce = await getNonceOrThrow(accountAddress);

  const userOp = {
    sender: accountAddress,
    nonce,
    initCode: '0x',
    callData: switchCallData,
    callGasLimit: 400000n,
    verificationGasLimit: isCurrentPq ? 450000n : 300000n,
    preVerificationGas: 60000n,
    maxFeePerGas: 1000000000n,
    maxPriorityFeePerGas: 1000000000n,
    paymasterAndData: usePaymaster ? CONTRACT_ADDRESSES.basicPaymaster : '0x',
    signature: '0x',
  };

  if (usePaymaster) await assertPaymasterCanSponsor(userOp);

  const userOpHash = await computeUserOpHash(userOp);
  await signUserOp({
    walletClient,
    accountAddress,
    ownerAddress,
    isPq: isCurrentPq,
    userOp,
    userOpHash,
  });

  const hash = await submitHandleOps(
    walletClient,
    userOp,
    walletClient.account?.address || ownerAddress
  );

  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  assertMined(receipt, hash, 'EntryPoint.handleOps');
  const outcome = readUserOpOutcome(receipt, userOpHash);
  if (!outcome.found || !outcome.success) {
    failUserOp({ hash, userOpHash, receipt, outcome });
  }

  const onChain = await getActiveValidator(accountAddress);
  if (onChain?.toLowerCase() !== targetValidatorAddress.toLowerCase()) {
    const err = new Error(
      'handleOps succeeded but the account still reports the previous validator. Refresh and check the explorer.'
    );
    err.txHash = hash;
    throw err;
  }

  return {
    txHash: hash,
    receipt,
    userOpHash,
    targetValidator: targetValidatorAddress,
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
}) {
  if (!walletClient) throw new Error('Wallet not connected');
  if (!recipientAddress) throw new Error('Recipient address is required');
  if (!amountQms || parseFloat(amountQms) <= 0) throw new Error('Valid transfer amount is required');
  await assertLiveSmartAccount({ ownerAddress, accountAddress, salt });

  const amountWei = parseEther(amountQms.toString());
  const accountBal = await publicClient.getBalance({ address: accountAddress });
  if (accountBal < amountWei) {
    throw new Error(
      `Smart account holds ${formatEther(accountBal)} QMS, which is less than the ${amountQms} QMS you want to send. Deposit to the smart account first.`
    );
  }

  const execCallData = encodeFunctionData({
    abi: QuantumSafeAccountABI,
    functionName: 'execute',
    args: [recipientAddress, amountWei, '0x'],
  });

  const nonce = await getNonceOrThrow(accountAddress);

  const currentValOnChain = await getActiveValidator(accountAddress);
  const isPq =
    currentValOnChain?.toLowerCase() === CONTRACT_ADDRESSES.hashBasedValidator.toLowerCase();

  const userOp = {
    sender: accountAddress,
    nonce,
    initCode: '0x',
    callData: execCallData,
    callGasLimit: 150000n,
    verificationGasLimit: isPq ? 350000n : 220000n,
    preVerificationGas: 60000n,
    maxFeePerGas: 1000000000n,
    maxPriorityFeePerGas: 1000000000n,
    paymasterAndData: usePaymaster ? CONTRACT_ADDRESSES.basicPaymaster : '0x',
    signature: '0x',
  };

  if (usePaymaster) await assertPaymasterCanSponsor(userOp);

  const userOpHash = await computeUserOpHash(userOp);
  await signUserOp({
    walletClient,
    accountAddress,
    ownerAddress,
    isPq,
    userOp,
    userOpHash,
  });

  const hash = await submitHandleOps(
    walletClient,
    userOp,
    walletClient.account?.address || ownerAddress
  );

  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  assertMined(receipt, hash, 'EntryPoint.handleOps');
  const outcome = readUserOpOutcome(receipt, userOpHash);
  if (!outcome.found || !outcome.success) {
    failUserOp({ hash, userOpHash, receipt, outcome });
  }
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
  };
}

/**
 * Sends a native QMS transfer directly from the connected wallet to the smart account.
 */
export async function depositToSmartAccount({
  walletClient,
  smartAccountAddress,
  amountQms = '0.5',
  ownerAddress,
  salt = 0n,
}) {
  if (!walletClient) throw new Error('Wallet not connected');
  if (!smartAccountAddress) throw new Error('Smart account address is required');
  if (!(await hasCode(CONTRACT_ADDRESSES.accountFactory))) {
    throw new Error(
      'The account factory is not on-chain, so this app cannot confirm the smart-account address. Do not deposit until contracts are redeployed — QMS sent to a guessed address cannot be spent.'
    );
  }
  const owner = ownerAddress || walletClient.account?.address;
  const resolved = await resolveSmartAccount({
    ownerAddress: owner,
    storedAddress: smartAccountAddress,
    salt,
  });
  const to = resolved.address;
  if (!to) throw new Error('No smart account address yet. Create your smart account first.');
  if (owner && isHashFallbackAccount(owner, to, salt)) {
    const err = new Error(
      'This address was guessed while the factory was offline. QMS sent there cannot be spent with UserOps. Create the real smart account, then deposit to that CREATE2 address.'
    );
    err.code = 'FALLBACK_ACCOUNT';
    throw err;
  }
  if (!resolved.deployed) {
    const predicted = await predictSmartAccountAddress(
      owner,
      CONTRACT_ADDRESSES.ecdsaValidator,
      salt
    );
    if (!predicted || predicted.toLowerCase() !== to.toLowerCase()) {
      const err = new Error(
        'No live smart account at this address yet. Create the account first, then deposit to the CREATE2 address shown after create.'
      );
      err.code = 'FALLBACK_ACCOUNT';
      throw err;
    }
  }

  const value = parseEther(amountQms.toString());
  if (value <= 0n) throw new Error('Deposit amount must be greater than zero.');

  const hash = await walletClient.sendTransaction({
    to,
    value,
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  assertMined(receipt, hash, 'Deposit to smart account');
  return { txHash: hash, receipt, amountQms };
}

/**
 * Detects QMS sitting at the old non-CREATE2 fallback address (unspendable).
 */
export async function getStuckFallbackBalance(ownerAddress, salt = 0n) {
  if (!ownerAddress) return null;
  const fallback = deriveFallbackAddress(ownerAddress, salt);
  try {
    const [code, bal] = await Promise.all([
      publicClient.getBytecode({ address: fallback }),
      publicClient.getBalance({ address: fallback }),
    ]);
    if (code && code !== '0x') return null;
    if (!bal || bal === 0n) return null;
    return { address: fallback, amountQms: formatEther(bal) };
  } catch {
    return null;
  }
}

/**
 * Fetches real on-chain remaining W-OTS+ signatures for an account from HashBasedValidator.
 */
export async function getOnChainRemainingSignatures(accountAddress) {
  if (!accountAddress) return 16;
  try {
    const remaining = await publicClient.readContract({
      address: CONTRACT_ADDRESSES.hashBasedValidator,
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

/**
 * Reseeds / Rotates the post-quantum key batch on the HashBasedValidator.
 * Generates a fresh Merkle root commitment and updates the validator on-chain.
 */
export async function reseedPQValidatorKey({
  walletClient,
  accountAddress,
  ownerAddress,
  currentBatch = 1,
}) {
  if (!walletClient) throw new Error('Wallet not connected');
  await assertLiveSmartAccount({ ownerAddress, accountAddress });

  const currentValOnChain = await getActiveValidator(accountAddress);
  const isPq =
    currentValOnChain?.toLowerCase() === CONTRACT_ADDRESSES.hashBasedValidator.toLowerCase();
  if (!isPq) {
    throw new Error(
      'Reseed only works while W-OTS+ is the active validator. Switch to W-OTS+ first, then reseed.'
    );
  }

  const signing = await resolveWotsSigningContext(accountAddress, ownerAddress);
  const nextBatch = signing.batchNumber + 1;
  const batch = generatePQKeyBatch(accountAddress, nextBatch);
  const newKeyRoot = batch.merkleRoot;

  // rotateKey increments the on-chain epoch. setValidator/initAccount would reset epoch to 1
  // and keep usedLeaves, so old consumed keys would stay burned.
  const rotateData = encodeFunctionData({
    abi: HashBasedValidatorABI,
    functionName: 'rotateKey',
    args: [newKeyRoot],
  });
  const execCallData = encodeFunctionData({
    abi: QuantumSafeAccountABI,
    functionName: 'execute',
    args: [CONTRACT_ADDRESSES.hashBasedValidator, 0n, rotateData],
  });

  const nonce = await getNonceOrThrow(accountAddress);

  const userOp = {
    sender: accountAddress,
    nonce,
    initCode: '0x',
    callData: execCallData,
    callGasLimit: 400000n,
    verificationGasLimit: 450000n,
    preVerificationGas: 60000n,
    maxFeePerGas: 1000000000n,
    maxPriorityFeePerGas: 1000000000n,
    paymasterAndData: CONTRACT_ADDRESSES.basicPaymaster,
    signature: '0x',
  };

  await assertPaymasterCanSponsor(userOp);

  const userOpHash = await computeUserOpHash(userOp);
  const leafIndex = await getNextUnusedLeafIndex(accountAddress);
  userOp.signature = signWotsUserOp(signing.seedId, signing.batchNumber, leafIndex, userOpHash);

  const hash = await submitHandleOps(
    walletClient,
    userOp,
    walletClient.account?.address || ownerAddress
  );

  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  assertMined(receipt, hash, 'EntryPoint.handleOps');
  const outcome = readUserOpOutcome(receipt, userOpHash);
  if (!outcome.found || !outcome.success) {
    failUserOp({ hash, userOpHash, receipt, outcome });
  }

  return {
    txHash: hash,
    receipt,
    userOpHash,
    newKeyRoot,
    nextBatch,
  };
}

/**
 * Tops up the basicPaymaster deposit directly in EntryPoint.
 */
export async function topUpPaymasterDeposit({ walletClient, amountQms = '0.2' }) {
  if (!walletClient) throw new Error('Wallet not connected');
  await assertEntryPointLive();
  const value = parseEther(amountQms.toString());
  if (value <= 0n) throw new Error('Top-up amount must be greater than zero.');

  try {
    await publicClient.simulateContract({
      account: walletClient.account,
      address: CONTRACT_ADDRESSES.entryPoint,
      abi: EntryPointABI,
      functionName: 'depositTo',
      args: [CONTRACT_ADDRESSES.basicPaymaster],
      value,
    });
  } catch (err) {
    const e = new Error(
      err?.shortMessage || err?.message || 'EntryPoint.depositTo would revert. Paymaster was not topped up.'
    );
    e.cause = err;
    throw e;
  }

  const hash = await walletClient.writeContract({
    address: CONTRACT_ADDRESSES.entryPoint,
    abi: EntryPointABI,
    functionName: 'depositTo',
    args: [CONTRACT_ADDRESSES.basicPaymaster],
    value,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  assertMined(receipt, hash, 'Paymaster depositTo');
  return { txHash: hash, receipt, amountQms };
}

/**
 * Fetches the current deposited QMS balance of BasicPaymaster in EntryPoint.
 */
export async function getPaymasterDeposit() {
  try {
    const bal = await publicClient.readContract({
      address: CONTRACT_ADDRESSES.entryPoint,
      abi: EntryPointABI,
      functionName: 'balanceOf',
      args: [CONTRACT_ADDRESSES.basicPaymaster],
    });
    return formatEther(bal);
  } catch (err) {
    console.warn('Error reading paymaster deposit:', err);
    return null;
  }
}
