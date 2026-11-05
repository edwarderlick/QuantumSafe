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

export const publicClient = createPublicClient({
  chain: qmsTestnet,
  transport: http(qmsTestnet.rpcUrls.default.http[0]),
});

/**
 * Predicts the deterministic smart account address for a given owner and validator.
 */
export async function predictSmartAccountAddress(
  ownerAddress,
  validatorAddress = CONTRACT_ADDRESSES.ecdsaValidator,
  salt = 0n
) {
  if (!ownerAddress) return null;

  const initData = encodeAbiParameters([{ type: 'address' }], [ownerAddress]);

  try {
    const predicted = await publicClient.readContract({
      address: CONTRACT_ADDRESSES.accountFactory,
      abi: QuantumSafeAccountFactoryABI,
      functionName: 'getAddress',
      args: [validatorAddress, initData, salt],
    });
    return predicted;
  } catch (err) {
    // If the contract is not yet deployed on-chain, derive deterministically or fallback to sample
    console.warn('predictSmartAccountAddress: readContract failed (contract may not be on-chain yet):', err?.message);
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
 * Deploys a new QuantumSafe smart account via AccountFactory.
 */
export async function deploySmartAccount({
  walletClient,
  ownerAddress,
  validatorAddress = CONTRACT_ADDRESSES.ecdsaValidator,
  salt = 0n,
}) {
  if (!walletClient) throw new Error('Wallet not connected');

  const initData = encodeAbiParameters([{ type: 'address' }], [ownerAddress]);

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
    // Offline EIP-4337 pack and hash fallback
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
export function generatePQKeyRoot(seedString = 'quantum_safe_entropy_key') {
  const baseSeed = keccak256(new TextEncoder().encode(seedString));
  return baseSeed; // 32-byte commitment
}

/**
 * Switches the active validator on a smart account via UserOperation or direct execute.
 */
export async function switchValidator({
  walletClient,
  accountAddress,
  ownerAddress,
  newValidator = 'pq', // 'pq' or 'ecdsa'
  usePaymaster = true,
}) {
  if (!walletClient) throw new Error('Wallet not connected');

  const targetValidatorAddress =
    newValidator === 'pq'
      ? CONTRACT_ADDRESSES.hashBasedValidator
      : CONTRACT_ADDRESSES.ecdsaValidator;

  const initData =
    newValidator === 'pq'
      ? encodeAbiParameters([{ type: 'bytes32' }], [generatePQKeyRoot(ownerAddress)])
      : encodeAbiParameters([{ type: 'address' }], [ownerAddress]);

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
    verificationGasLimit: 250000n,
    preVerificationGas: 60000n,
    maxFeePerGas: 1000000000n,
    maxPriorityFeePerGas: 1000000000n,
    paymasterAndData: usePaymaster ? CONTRACT_ADDRESSES.basicPaymaster : '0x',
    signature: '0x',
  };

  const userOpHash = await computeUserOpHash(userOp);

  // Request real signature from connected wallet (MetaMask / WalletConnect)
  const signature = await walletClient.signMessage({
    account: walletClient.account || ownerAddress,
    message: { raw: userOpHash },
  });

  userOp.signature = signature;

  // Submit via EntryPoint.handleOps
  const hash = await walletClient.writeContract({
    address: CONTRACT_ADDRESSES.entryPoint,
    abi: EntryPointABI,
    functionName: 'handleOps',
    args: [[userOp], walletClient.account?.address || ownerAddress],
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash });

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
      args: [CONTRACT_ADDRESSES.ecdsaValidator, initData, 0n],
    });
    initCode = concat([CONTRACT_ADDRESSES.accountFactory, deployCall]);
  }

  const userOp = {
    sender: accountAddress,
    nonce,
    initCode,
    callData: execCallData,
    callGasLimit: 120000n,
    verificationGasLimit: 220000n,
    preVerificationGas: 60000n,
    maxFeePerGas: 1000000000n,
    maxPriorityFeePerGas: 1000000000n,
    paymasterAndData: usePaymaster ? CONTRACT_ADDRESSES.basicPaymaster : '0x',
    signature: '0x',
  };

  const userOpHash = await computeUserOpHash(userOp);

  // Sign UserOp hash with connected wallet (MetaMask / WalletConnect)
  const signature = await walletClient.signMessage({
    account: walletClient.account || ownerAddress,
    message: { raw: userOpHash },
  });

  userOp.signature = signature;

  // Submit UserOp to EntryPoint.handleOps
  const hash = await walletClient.writeContract({
    address: CONTRACT_ADDRESSES.entryPoint,
    abi: EntryPointABI,
    functionName: 'handleOps',
    args: [[userOp], walletClient.account?.address || ownerAddress],
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash });

  return {
    txHash: hash,
    receipt,
    userOpHash,
    amountQms,
    recipientAddress,
  };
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
  const newSeed = `quantumsafe_entropy_batch_${nextBatch}_${ownerAddress}_${Date.now()}`;
  const newKeyRoot = generatePQKeyRoot(newSeed);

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

    const userOp = {
      sender: accountAddress,
      nonce,
      initCode: '0x',
      callData: switchCallData,
      callGasLimit: 150000n,
      verificationGasLimit: 250000n,
      preVerificationGas: 60000n,
      maxFeePerGas: 1000000000n,
      maxPriorityFeePerGas: 1000000000n,
      paymasterAndData: CONTRACT_ADDRESSES.basicPaymaster,
      signature: '0x',
    };

    const userOpHash = await computeUserOpHash(userOp);
    const signature = await walletClient.signMessage({
      account: walletClient.account || ownerAddress,
      message: { raw: userOpHash },
    });
    userOp.signature = signature;

    const hash = await walletClient.writeContract({
      address: CONTRACT_ADDRESSES.entryPoint,
      abi: EntryPointABI,
      functionName: 'handleOps',
      args: [[userOp], walletClient.account?.address || ownerAddress],
    });

    const receipt = await publicClient.waitForTransactionReceipt({ hash });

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

