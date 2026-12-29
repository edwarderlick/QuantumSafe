import { decodeFunctionData, parseAbi } from 'viem';
import { userOpMaxCost } from './paymasterEligibility.js';

const calls = parseAbi([
  'function execute(address dest,uint256 value,bytes func)',
  'function executeBatch(address[] dest,uint256[] value,bytes[] func) returns (bytes[])',
]);
const depositAbi = parseAbi(['function balanceOf(address) view returns (uint256)']);

export function nativeCallValue(callData) {
  // Management calls have no native value. Malformed execute payloads fail closed.
  if (!['0xb61d27f6', '0x47e1da2a'].includes(String(callData).slice(0, 10).toLowerCase())) return 0n;
  const decoded = decodeFunctionData({ abi: calls, data: callData });
  return decoded.functionName === 'execute' ? decoded.args[1] : decoded.args[1].reduce((sum, value) => sum + value, 0n);
}

export function handleOpsGas(userOp) {
  const inner = BigInt(userOp.callGasLimit) + BigInt(userOp.verificationGasLimit) * (userOp.protocolVersion === 3 && userOp.paymasterAndData && userOp.paymasterAndData !== '0x' ? 3n : 1n) + BigInt(userOp.preVerificationGas);
  const budget = inner + (inner + 4n) / 5n + 200_000n;
  return budget > 3_500_000n ? budget : 3_500_000n;
}

export async function assertUserOpFunds(client, userOp, entryPoint) {
  const selfFunded = !userOp.paymasterAndData || userOp.paymasterAndData === '0x';
  const [balance, deposit] = await Promise.all([
    client.getBalance({ address: userOp.sender }),
    selfFunded ? client.readContract({ address: entryPoint, abi: depositAbi, functionName: 'balanceOf', args: [userOp.sender] }) : Promise.resolve(0n),
  ]);
  let missing = 0n;
  if (selfFunded) {
    const cost = userOpMaxCost(userOp);
    missing = cost > deposit ? cost - deposit : 0n;
  }
  if (balance < nativeCallValue(userOp.callData) + missing) {
    const error = new Error('The smart account needs enough native token for this action plus gas. Reduce the amount or add funds before signing.');
    error.code = 'ACCOUNT_PREFUND_LOW';
    throw error;
  }
}

export async function assertWalletChain(walletClient, chainId) {
  if (Number(await walletClient.getChainId()) !== Number(chainId)) {
    const error = new Error('Your wallet changed networks. Switch back to QMS Testnet and try again.');
    error.code = 'WRONG_NETWORK';
    throw error;
  }
}

export async function preflightAccountCall(client, userOp, entryPoint) {
  await client.call({ account: entryPoint, to: userOp.sender, data: userOp.callData, gas: userOp.callGasLimit });
}
