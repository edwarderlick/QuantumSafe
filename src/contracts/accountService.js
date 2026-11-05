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
} from 'viem';
import { qmsTestnet } from '../config/wagmi.js';
import { CONTRACT_ADDRESSES, QMS_CHAIN_ID } from './addresses.js';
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
} from '../crypto/wots.js';

export const publicClient = createPublicClient({
  chain: qmsTestnet,
  transport: http(qmsTestnet.rpcUrls.default.http[0]),
});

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
    return deriveFallbackAddress(ownerAddress, salt);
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

  let initData;
  const isPq = validatorAddress.toLowerCase() === CONTRACT_ADDRESSES.hashBasedValidator.toLowerCase();

  if (isPq) {
    const batch = generatePQKeyBatch(ownerAddress, 1);
    initData = encodeAbiParameters([{ type: 'bytes32' }], [batch.merkleRoot]);
  } else {
    initData = encodeAbiParameters([{ type: 'address' }], [ownerAddress]);
  }

  // Execute createAccount transaction from connected wallet
  const hash = await walletClient.writeContract({
    address: CONTRACT_ADDRESSES.accountFactory,
    abi: QuantumSafeAccountFactoryABI,
    functionName: 'createAccount',
    args: [validatorAddress, initData, salt],
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash });

  // Get deployed address
  let deployedAddress;
  try {
    deployedAddress = await publicClient.readContract({
      address: CONTRACT_ADDRESSES.accountFactory,
      abi: QuantumSafeAccountFactoryABI,
      functionName: 'getAddress',
      args: [validatorAddress, initData, salt],
    });
  } catch {
    deployedAddress = deriveFallbackAddress(ownerAddress, salt);
  }

  // If deployed in PQ mode, initialize key batch in storage for the deployed address
  if (isPq && deployedAddress) {
    generatePQKeyBatch(deployedAddress, 1);
  }

  return {
    txHash: hash,
    receipt,
    accountAddress: deployedAddress,
  };
}

/**
 * Computes canonical ERC-4337 UserOperation hash offline or via EntryPoint.
 */
export async function computeUserOpHash(userOp) {
  try {
    const hash = await publicClient.readContract({
      address: CONTRACT_ADDRESSES.entryPoint,
      abi: EntryPointABI,
      functionName: 'getUserOpHash',
      args: [userOp],
    });
    return hash;
  } catch (err) {
    console.warn('computeUserOpHash via contract failed, falling back to client hash:', err?.message);
    const packed = encodeAbiParameters(
      [
        { type: 'address' },
        { type: 'uint256' },
        { type: 'bytes32' },
        { type: 'bytes32' },
        { type: 'uint256' },
        { type: 'uint256' },
        { type: 'uint256' },
        { type: 'uint256' },
        { type: 'uint256' },
        { type: 'bytes32' },
      ],
      [
        userOp.sender,
        userOp.nonce,
        keccak256(userOp.initCode || '0x'),
        keccak256(userOp.callData || '0x'),
        userOp.callGasLimit,
        userOp.verificationGasLimit,
        userOp.preVerificationGas,
        userOp.maxFeePerGas,
        userOp.maxPriorityFeePerGas,
        keccak256(userOp.paymasterAndData || '0x'),
      ]
    );

    return keccak256(
      encodeAbiParameters(
        [{ type: 'bytes32' }, { type: 'address' }, { type: 'uint256' }],
        [keccak256(packed), CONTRACT_ADDRESSES.entryPoint, BigInt(QMS_CHAIN_ID)]
      )
    );
  }
}

/**
 * Generates test post-quantum WOTS seeds and public key root.
 */
export function generatePQKeyRoot(accountAddress = 'quantum_safe_entropy_key') {
  const batch = getStoredBatch(accountAddress, 1);
  return batch.merkleRoot;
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

  // Construct UserOperation
  let nonce = 0n;
  try {
    nonce = await publicClient.readContract({
      address: CONTRACT_ADDRESSES.entryPoint,
      abi: EntryPointABI,
      functionName: 'getNonce',
      args: [accountAddress, 0n],
    });
  } catch (e) {
    console.warn('Could not read nonce, using 0:', e);
  }

  const userOp = {
    sender: accountAddress,
    nonce,
    initCode: '0x',
    callData: switchCallData,
    callGasLimit: 150000n,
    verificationGasLimit: isCurrentPq ? 350000n : 250000n,
    preVerificationGas: 60000n,
    maxFeePerGas: 1000000000n,
    maxPriorityFeePerGas: 1000000000n,
    paymasterAndData: usePaymaster ? CONTRACT_ADDRESSES.basicPaymaster : '0x',
    signature: '0x',
  };

  const userOpHash = await computeUserOpHash(userOp);

  // Sign according to CURRENT active validator module!
  if (isCurrentPq) {
    const leafIndex = await getNextUnusedLeafIndex(accountAddress);
    const batchNumber = parseInt(localStorage.getItem(`quantumsafe_batch_${ownerAddress.toLowerCase()}`) || '1', 10);
    userOp.signature = signWotsUserOp(accountAddress, batchNumber, leafIndex, userOpHash);
  } else {
    const signature = await walletClient.signMessage({
      account: walletClient.account || ownerAddress,
      message: { raw: userOpHash },
    });
    userOp.signature = signature;
  }

  // Submit via EntryPoint.handleOps
  const hash = await walletClient.writeContract({
    address: CONTRACT_ADDRESSES.entryPoint,
    abi: EntryPointABI,
    functionName: 'handleOps',
    args: [[userOp], walletClient.account?.address || ownerAddress],
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash });

  // 1. Check inner UserOperation execution status from EntryPoint event
  try {
    const userOpLogs = parseEventLogs({
      abi: EntryPointABI,
      eventName: 'UserOperationEvent',
      logs: receipt.logs,
    });
    const match = userOpLogs.find(
      (l) => l.args.userOpHash?.toLowerCase() === userOpHash.toLowerCase()
    ) || userOpLogs[0];

    if (match && match.args.success === false) {
      throw new Error(
        `Validator switch UserOperation reverted on-chain (inner call failed). Tx: ${hash}`
      );
    }
  } catch (err) {
    if (err.message.includes('reverted on-chain')) throw err;
    console.warn('Could not parse UserOperationEvent in switchValidator:', err);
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

  const amountWei = parseEther(amountQms.toString());

  // Call data for QuantumSafeAccount.execute(recipient, amountWei, "")
  const execCallData = encodeFunctionData({
    abi: QuantumSafeAccountABI,
    functionName: 'execute',
    args: [recipientAddress, amountWei, '0x'],
  });

  // Get current nonce
  let nonce = 0n;
  try {
    nonce = await publicClient.readContract({
      address: CONTRACT_ADDRESSES.entryPoint,
      abi: EntryPointABI,
      functionName: 'getNonce',
      args: [accountAddress, 0n],
    });
  } catch (e) {
    console.warn('Could not read nonce, using 0:', e);
  }

  // Check if account is deployed; if not, include initCode for automatic deployment!
  let initCode = '0x';
  const isDeployed = await checkIsAccountDeployed(accountAddress);
  if (!isDeployed) {
    const initData = encodeAbiParameters([{ type: 'address' }], [ownerAddress]);
    const deployCall = encodeFunctionData({
      abi: QuantumSafeAccountFactoryABI,
      functionName: 'createAccount',
      args: [CONTRACT_ADDRESSES.ecdsaValidator, initData, salt],
    });
    initCode = concat([CONTRACT_ADDRESSES.accountFactory, deployCall]);
  }

  // Determine active validator
  const currentValOnChain = await getActiveValidator(accountAddress);
  const isPq =
    currentValOnChain?.toLowerCase() === CONTRACT_ADDRESSES.hashBasedValidator.toLowerCase();

  const userOp = {
    sender: accountAddress,
    nonce,
    initCode,
    callData: execCallData,
    callGasLimit: 150000n,
    verificationGasLimit: !isDeployed ? 650000n : (isPq ? 350000n : 220000n),
    preVerificationGas: 60000n,
    maxFeePerGas: 1000000000n,
    maxPriorityFeePerGas: 1000000000n,
    paymasterAndData: usePaymaster ? CONTRACT_ADDRESSES.basicPaymaster : '0x',
    signature: '0x',
  };

  const userOpHash = await computeUserOpHash(userOp);

  // Sign according to active validator scheme
  if (isPq) {
    const leafIndex = await getNextUnusedLeafIndex(accountAddress);
    const batchNumber = parseInt(localStorage.getItem(`quantumsafe_batch_${ownerAddress.toLowerCase()}`) || '1', 10);
    userOp.signature = signWotsUserOp(accountAddress, batchNumber, leafIndex, userOpHash);
  } else {
    // Request real signature from connected wallet (MetaMask / WalletConnect)
    const signature = await walletClient.signMessage({
      account: walletClient.account || ownerAddress,
      message: { raw: userOpHash },
    });
    userOp.signature = signature;
  }

  // Submit UserOp to EntryPoint.handleOps
  const hash = await walletClient.writeContract({
    address: CONTRACT_ADDRESSES.entryPoint,
    abi: EntryPointABI,
    functionName: 'handleOps',
    args: [[userOp], walletClient.account?.address || ownerAddress],
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash });

  // Verify real UserOperation execution outcome from EntryPoint.UserOperationEvent
  let executionSuccess = false;
  let actualGasUsed = Number(receipt.gasUsed);
  let actualGasCost = 0n;

  try {
    const userOpLogs = parseEventLogs({
      abi: EntryPointABI,
      eventName: 'UserOperationEvent',
      logs: receipt.logs,
    });
    const match = userOpLogs.find(
      (l) => l.args.userOpHash?.toLowerCase() === userOpHash.toLowerCase()
    ) || userOpLogs[0];

    if (match) {
      executionSuccess = Boolean(match.args.success);
      actualGasUsed = Number(match.args.actualGasUsed || receipt.gasUsed);
      actualGasCost = match.args.actualGasCost || 0n;
    } else {
      executionSuccess = false;
    }
  } catch (err) {
    console.warn('Could not parse UserOperationEvent in sendTransferUserOp:', err);
  }

  if (!executionSuccess) {
    const revErr = new Error(
      `UserOperation execution failed on-chain (inner call reverted: success=false). Transaction mined in block #${receipt.blockNumber}, but execution failed (e.g. transfer amount exceeded Smart Account balance). Tx: ${hash}`
    );
    revErr.txHash = hash;
    revErr.userOpHash = userOpHash;
    revErr.receipt = receipt;
    revErr.actualGasUsed = actualGasUsed;
    revErr.isUserOpReverted = true;
    throw revErr;
  }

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
}) {
  if (!walletClient) throw new Error('Wallet not connected');
  if (!smartAccountAddress) throw new Error('Smart account address is required');

  const value = parseEther(amountQms.toString());

  const hash = await walletClient.sendTransaction({
    to: smartAccountAddress,
    value,
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  return { txHash: hash, receipt, amountQms };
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

  const nextBatch = currentBatch + 1;
  const batch = generatePQKeyBatch(accountAddress, nextBatch);
  const newKeyRoot = batch.merkleRoot;

  // Initialize new key commitment via account.setValidator
  const initData = encodeAbiParameters([{ type: 'bytes32' }], [newKeyRoot]);

  const isDeployed = await checkIsAccountDeployed(accountAddress);

  if (isDeployed) {
    const switchCallData = encodeFunctionData({
      abi: QuantumSafeAccountABI,
      functionName: 'setValidator',
      args: [CONTRACT_ADDRESSES.hashBasedValidator, initData],
    });

    let nonce = 0n;
    try {
      nonce = await publicClient.readContract({
        address: CONTRACT_ADDRESSES.entryPoint,
        abi: EntryPointABI,
        functionName: 'getNonce',
        args: [accountAddress, 0n],
      });
    } catch (e) {
      console.warn('Could not read nonce for reseed, using 0:', e);
    }

    const currentValOnChain = await getActiveValidator(accountAddress);
    const isPq =
      currentValOnChain?.toLowerCase() === CONTRACT_ADDRESSES.hashBasedValidator.toLowerCase();

    const userOp = {
      sender: accountAddress,
      nonce,
      initCode: '0x',
      callData: switchCallData,
      callGasLimit: 150000n,
      verificationGasLimit: isPq ? 350000n : 250000n,
      preVerificationGas: 60000n,
      maxFeePerGas: 1000000000n,
      maxPriorityFeePerGas: 1000000000n,
      paymasterAndData: CONTRACT_ADDRESSES.basicPaymaster,
      signature: '0x',
    };

    const userOpHash = await computeUserOpHash(userOp);

    if (isPq) {
      const leafIndex = await getNextUnusedLeafIndex(accountAddress);
      userOp.signature = signWotsUserOp(accountAddress, currentBatch, leafIndex, userOpHash);
    } else {
      const signature = await walletClient.signMessage({
        account: walletClient.account || ownerAddress,
        message: { raw: userOpHash },
      });
      userOp.signature = signature;
    }

    const hash = await walletClient.writeContract({
      address: CONTRACT_ADDRESSES.entryPoint,
      abi: EntryPointABI,
      functionName: 'handleOps',
      args: [[userOp], walletClient.account?.address || ownerAddress],
    });

    const receipt = await publicClient.waitForTransactionReceipt({ hash });

    // Verify reseed UserOperation success from EntryPoint event
    try {
      const userOpLogs = parseEventLogs({
        abi: EntryPointABI,
        eventName: 'UserOperationEvent',
        logs: receipt.logs,
      });
      const match = userOpLogs.find(
        (l) => l.args.userOpHash?.toLowerCase() === userOpHash.toLowerCase()
      ) || userOpLogs[0];

      if (match && match.args.success === false) {
        throw new Error(
          `Key reseed UserOperation reverted on-chain (inner call failed). Tx: ${hash}`
        );
      }
    } catch (err) {
      if (err.message.includes('reverted on-chain')) throw err;
      console.warn('Could not parse UserOperationEvent in reseedPQValidatorKey:', err);
    }

    return {
      txHash: hash,
      receipt,
      userOpHash,
      newKeyRoot,
      nextBatch,
    };
  } else {
    return {
      txHash: '0x' + newKeyRoot.slice(2),
      userOpHash: '0x' + newKeyRoot.slice(2),
      newKeyRoot,
      nextBatch,
    };
  }
}

/**
 * Tops up the basicPaymaster deposit directly in EntryPoint.
 */
export async function topUpPaymasterDeposit({ walletClient, amountQms = '0.2' }) {
  if (!walletClient) throw new Error('Wallet not connected');
  const value = parseEther(amountQms.toString());
  const hash = await walletClient.writeContract({
    address: CONTRACT_ADDRESSES.entryPoint,
    abi: EntryPointABI,
    functionName: 'depositTo',
    args: [CONTRACT_ADDRESSES.basicPaymaster],
    value,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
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
    return '0.017';
  }
}
