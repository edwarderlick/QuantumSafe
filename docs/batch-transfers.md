# Batch sends

The Send page supports Single and Batch modes. Batch sends combine 2–10 native QMS or saved ERC-20 transfers into one ERC-4337 UserOperation. PQ and Hybrid signing use one WOTS leaf for the entire batch. Session keys remain limited to single native transfers.

## Contract compatibility

The existing ABI is unchanged:

```solidity
executeBatch(address[] targets, uint256[] values, bytes[] datas)
    returns (bytes[] results)
```

Only the EntryPoint or the account itself can call it. The source now requires matching arrays and 1–20 calls. A failed call bubbles its original revert data and rolls back all execution changes. Standard ERC-20 `transfer` calls also reject false or malformed return values; no-return token contracts remain supported. Session-key validation continues to reject this selector.

Existing live v1 accounts retain their deployed behavior. The frontend uses their existing batch ABI, caps sends at 10 rows, and performs token return and balance checks in preflight. New source guards take effect only on future deployments. No deployment or live-address update is part of this change.

## Signing and preflight

Native legs encode `(recipient, amount, 0x)`. Token legs encode `(tokenAddress, 0, transfer(recipient, amount))`. Totals use integer base units and are checked against aggregate balances, including the missing EntryPoint gas prefund for self-funded operations.

Before marking or signing a new WOTS leaf, the service simulates the ordered batch with `eth_call` from the EntryPoint. For tokens, read-only balance checkpoints are appended in chunks of at most 20 calls. Sender and recipient movements must exactly match the requested amounts, and transfers must return true or no data. Fee-on-transfer, silent no-op, and other nonstandard movements are rejected. Mined token balances are checked again; unverifiable movements appear as unconfirmed in History.

Simulation reflects the state available at preflight. Later state changes or gas failures can still cause mined execution to revert. Execution rollback prevents partial transfers, but ERC-4337 validation occurs first: a WOTS leaf used to validate a mined, failed execution remains spent. This behavior is covered by a Foundry test.

Pending PQ/Hybrid operations retain the exact signed call data, signature, and recipient metadata. Retrying repeats preflight without signing another leaf. A different batch is blocked while an unresolved signed operation remains. Confirmation, transaction details, pending-operation details, and History show the full recipient list.

## Verification

- `forge test` in `contracts/`: 70 passed, 0 failed, 0 skipped (62 existing + 8 batch tests).
- `npm test`: 196 passed, 0 failed, 0 skipped (176 existing + 20 batch tests).
- `npm run build`: passed, 4,148 modules transformed. Vite reports its chunk-size advisory.

Step 3 files:

- `contracts/src/core/QuantumSafeAccount.sol`
- `contracts/test/QuantumSafe.t.sol`
- `src/components/BatchTransferForm.jsx`
- `src/components/PendingUserOpBanner.jsx`
- `src/contracts/abis.js`
- `src/contracts/accountService.js`
- `src/context/WalletContext.jsx`
- `src/pages/SendTransferPage.jsx`
- `src/pages/HistoryPage.jsx`
- `src/utils/batchTransfer.js`
- `src/utils/batchTransfer.test.js`
- `src/utils/activityLog.js`
- `src/utils/pendingUserOp.js`
- `package.json`
- `docs/batch-transfers.md`
