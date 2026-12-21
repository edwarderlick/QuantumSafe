import { parseAbiItem, parseEventLogs } from 'viem';

export const userOpEvent = parseAbiItem('event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)');

export function readUserOpOutcome(receipt, userOpHash, entryPoint) {
  const missing = { found: false, success: false };
  if (!receipt?.logs?.length) return missing;
  const logs = receipt.logs.filter((log) => !entryPoint || log.address?.toLowerCase() === entryPoint.toLowerCase());
  try {
    const events = parseEventLogs({ abi: [userOpEvent], eventName: 'UserOperationEvent', logs, strict: true });
    const match = userOpHash
      ? events.find((log) => log.args.userOpHash.toLowerCase() === userOpHash.toLowerCase())
      : events[0];
    if (!match) return missing;
    return { found: true, success: match.args.success,
      actualGasUsed: match.args.actualGasUsed, actualGasCost: match.args.actualGasCost,
      txHash: receipt.transactionHash || receipt.hash || match.transactionHash };
  } catch { return missing; }
}
