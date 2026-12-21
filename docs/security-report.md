# QuantumSafe Security Review

> Historical v1 review at commit `50a7af1`. The findings and deployment references below describe that retired generation, not the current v2 suite or a v2 audit certification. See the root README and redeploy checklist for current addresses and flows.

This review covers the repository `edwarderlick/QuantumSafe` at commit `50a7af1` and the contracts deployed on QMS testnet (chain ID 19480). The attacks in findings 1 and 4 were reproduced with `eth_simulateV1` against the live contracts. A simulation executes a call on current chain state and discards the result, so nothing was sent to the chain.

| # | Severity | Finding |
|---|---|---|
| 1 | Critical | Anyone can move the funds of a QuantumSafe account, or take the account over, without a key. |
| 2 | High | A one-time key can sign two different operations. |
| 3 | High | The signing seed is stored unprotected in the browser, with no backup. |
| 4 | Medium | Anyone can withdraw the paymaster deposit. |
| 5 | Medium | Spending the last key of a batch locks the account permanently. |
| 6 | Low | Smaller issues in the contracts and the user interface. |

The signature check in `HashBasedValidator` is correct. The checksum is computed properly, the Merkle path binds the leaf index, a used leaf is rejected on-chain, and the next root is included in the signed digest during rotation. Findings 1 and 2 bypass that check instead of breaking it.

## 1. EntryPoint Calls an Arbitrary Contract on Behalf of the Attacker (Critical)

`QuantumSafeAccount.execute`, `executeBatch`, and `setValidator` accept a call when `msg.sender`, the address that made the call, is the EntryPoint. The account therefore trusts the EntryPoint to call these functions only after a signature check.

`EntryPoint._initAccount` breaks that trust. It reads a target address and call data from `userOp.initCode`, a field the submitter chooses freely, and executes `factory.call(initCallData)`. The target sees the EntryPoint as `msg.sender`. Setting the target to a victim's account makes the EntryPoint call `execute` on that account with no signature from the victim.

### Attack, step by step

Mallory attacks Alice's account `V`, which holds 0.5 QMS.

1. Mallory deploys a contract `A` with the 4-byte runtime code `0x60205ff3`. This code answers every call with 32 zero bytes. The EntryPoint reads a zero returned from `validateUserOp` as "signature valid," so `A` is an account that approves every operation.
2. Mallory builds a UserOp with these fields, and leaves the other fields empty or zero.
   - `sender` = `A`.
   - `nonce` = 0.
   - `initCode` = the 20 bytes of `V`, followed by the encoded call `execute(Mallory, 0.5 QMS, "")`.
3. Mallory sends an ordinary transaction calling `EntryPoint.handleOps([op], Mallory)`.
4. Inside `_handleOp`, the nonce check passes because `A` has not been used before.
5. `initCode` is not empty, so `_initAccount` runs. It takes the first 20 bytes as `factory`, which is `V`, and calls `V` with the rest. `V` receives `execute(Mallory, 0.5 QMS, "")` from the EntryPoint, the `onlySelfOrEntryPoint` modifier passes, and `V` sends 0.5 QMS to Mallory.
6. `_initAccount` then checks `deployed == expectedSender || expectedSender.code.length > 0`. The first condition is false. The second is true because `A` has code, so the check passes.
7. The EntryPoint calls `A.validateUserOp`, receives zero, and continues. `callData` is empty, so nothing else runs. The transaction succeeds.

In the simulation, `V` was the account `0x196f53A3688111E5d671820302169c1fde0cb3E3`. It emitted `Executed(target, 0.5 QMS, "")`, and the whole call used 77,482 gas.

Replacing the payload in step 2 with `setValidator(M, data)`, where `M` is a validator contract Mallory wrote, gives Mallory permanent control of the account. `executeBatch` moves tokens the same way.

### Fix

- Use the canonical ERC-4337 EntryPoint. It creates accounts through a separate helper contract, `SenderCreator`, so the factory call never has the EntryPoint as `msg.sender`.
- If the custom EntryPoint stays, add such a helper and remove the `expectedSender.code.length > 0` alternative from the address check.
- Accounts already deployed store the EntryPoint address as `immutable`. They stay exposed after a fix and need to be replaced.

## 2. One-Time Key Reuse (High)

### Why a key may sign only once

A leaf key consists of 67 secret values. The public key is derived by hashing each value 15 times. Hashing is one-way, so anyone can hash a value forward and nobody can compute it backward.

The message hash is split into 64 digits from 0 to 15, and 3 *checksum* digits are appended. For a digit `d`, the signature reveals the secret value hashed `d` times. The verifier hashes it `15 - d` more times and compares with the public key.

Someone holding a signature for digit `d` can hash forward and produce the value for a digit above `d`. The checksum stops this from being useful with one signature. It equals the sum of `15 - d` over the 64 digits, so raising a message digit lowers the checksum, and a lower checksum digit needs a value that lies backward.

With two signatures from the same key on different messages, an observer knows, for each of the 67 positions, the value at the lower of the two digits. A new message is forgeable when each of its 67 digits is at or above that lower digit. Roughly one random message in 2^35 to 2^40 qualifies (an estimate, assuming uniformly distributed digits). A search of that size is within reach of a single GPU.

### How the wallet reuses a key

`getNextUnusedLeafIndex` (`src/contracts/accountService.js`) chooses the first leaf that `isLeafUsed` reports as unused on-chain. The wallet keeps no local record of leaves it has already signed with. A leaf is marked used on-chain only when the `handleOps` transaction succeeds.

The signature leaves the browser before that point. `simulateHandleOps` sends the signed UserOp to the RPC provider in an `eth_call`, and this happens before MetaMask asks for confirmation.

### Attack, step by step

1. Alice's next unused leaf is leaf 3. She starts a transfer of 1 QMS to Bob. The wallet signs the UserOp hash with leaf 3, producing signature `S1`, and sends it to the RPC provider for simulation.
2. The transaction does not succeed. This happens in three ways:
   - Alice rejects the MetaMask prompt.
   - The transaction is dropped from the mempool.
   - The transaction is mined and reverts, e.g., because the paymaster deposit fell below the required amount in the meantime. A reverted transaction stores `S1` publicly in its call data and leaves leaf 3 unmarked.
3. Leaf 3 is still unused on-chain. Alice now sends 2 QMS to Carol. This is a different UserOp with a different hash. The wallet selects leaf 3 again and produces `S2`.
4. Mallory has `S1` and `S2`. The RPC operator sees both. Other observers see `S1` if the first transaction reverted, and see `S2` in the mempool.
5. Mallory builds a UserOp that transfers Alice's balance to Mallory and varies a free field, e.g., `callGasLimit`, until the hash meets the condition above. Mallory assembles the signature from the values in `S1` and `S2`, hashed forward where needed, and reuses the Merkle path from `S1`.
6. Mallory submits the forged UserOp before Alice's second transaction is mined. If that second transaction also failed, there is no time limit.

On QMS testnet the wallet sets `maxFeePerGas` to a constant floor, so retrying the identical transfer produces the identical hash and signature, which is harmless. The reuse occurs when the second attempt differs in recipient, amount, or action. On Base Sepolia and Arbitrum Sepolia the fee follows the base fee, so an identical retry can differ as well.

### Fix

Record a leaf as spent in persistent local storage before its signature leaves memory, and refuse to sign a different hash with it. A leaf lost to a failed attempt costs one of 16 signatures. Reuse can cost the account.

## 3. The Signing Seed Is Unprotected and Has No Backup (High)

The 16 one-time keys of a batch are derived from one 32-byte *seed*. Whoever knows the seed can sign for the account, and without the seed nobody can. The wallet stores the seed as plain text in `localStorage`, the browser's per-site key-value store, under `quantumsafe_seed_<chainId>_<account>_b<batch>`. The README lists this as a prototype limit. The consequences are listed here because they determine whether switching validators makes an account safer.

1. **Switching lowers the account's present-day security.** Before the switch, the account is controlled by a key inside MetaMask, which encrypts it under a password and keeps it out of reach of web pages. After the switch, the account is controlled by a value that a script running on the wallet's site can read directly.
2. **A change to the site can expose the seeds of its visitors.** `localStorage` is readable by the scripts a site serves. An attacker therefore needs one of the following.
   - Control of what the site serves, through the developer's hosting account or the build process.
   - A cross-site scripting flaw, a bug that lets an attacker run their own script inside the wallet's pages.
   - A browser extension that the user has granted access to the site.
3. **The seed can be lost without an attacker.** The wallet has no export, and after the switch the owner wallet can no longer sign for the account. Clearing site data, changing browser, or changing device makes the funds unrecoverable. Safari additionally deletes script-written storage for a site that the user has not visited for seven days.

### Attack, step by step

1. Mallory obtains the ability to add a script to the wallet's site by one of the three routes above.
2. The script runs when Alice opens the site. It reads the `localStorage` entries whose names start with `quantumsafe_seed_` and sends them to Mallory's server. Each entry name contains the account address.
3. Mallory derives Alice's one-time keys from the seed with the same function the wallet uses, `getTreeSeed`.
4. Mallory reads the next unused leaf from `isLeafUsed`, signs a UserOp that transfers Alice's balance, and submits it through `handleOps`. Alice sees no prompt, because signing with the seed does not involve MetaMask.

### Fix

- Encrypt the seed under a key derived from a passphrase the user enters, or keep it in a hardware-backed store, as the README proposes.
- Offer an export of the seed, and require the user to confirm a backup before the switch to the hash-based validator.
- Avoid deriving the seed from a signature of the owner wallet. An attacker with a quantum computer who recovers the owner wallet's key could recompute the seed, which would remove the protection the hash-based validator provides.

## 4. Paymaster Deposit Can Be Withdrawn by Anyone (Medium)

The EntryPoint charges the paymaster `gasUsed * maxFeePerGas`, where `maxFeePerGas` comes from the UserOp, and credits the amount to the `beneficiary` named by the submitter. `BasicPaymaster` has `sponsorAll` enabled, so it accepts an operation from an arbitrary sender.

### Attack, step by step

1. Mallory deploys the always-approving account `A` from finding 1.
2. Mallory reads the paymaster's deposit `D` from `EntryPoint.balanceOf(paymaster)`.
3. Mallory builds a UserOp with `sender` = `A`, `paymasterAndData` = the paymaster address, `preVerificationGas` = 1, `maxFeePerGas` = `D`, and the gas limits set to zero. The computed `maxCost` is `1 * D`, which passes the check `deposits[paymaster] >= maxCost`.
4. Mallory calls `handleOps([op], Mallory)`. The charge `gasUsed * D` exceeds the deposit, so the EntryPoint takes the whole deposit and credits it to Mallory.
5. Mallory calls `EntryPoint.withdrawTo(Mallory, D)`.

In the simulation, the paymaster's deposit went from 0.0575 QMS to zero and the withdrawal transferred 0.0575 QMS.

A related defect affects operations without a paymaster. The check `deposits[sender] >= maxCost || depositBefore + missingFunds >= maxCost` is true for every input, because `missingFunds` is defined as `maxCost - depositBefore`. An account that does not pay its prefund is still accepted, and the party that submitted `handleOps` is left unpaid.

### Fix

The canonical EntryPoint resolves both. With a custom EntryPoint, charge at most `min(maxFeePerGas, basefee + maxPriorityFeePerGas)`, verify the deposit after `validateUserOp` returns, and restrict whom the paymaster sponsors.

## 5. The Last Key of a Batch Can Lock the Account (Medium)

A batch holds 16 one-time keys. Installing a new batch with `rotateKey` is itself a UserOp and needs one signature. Neither `HashBasedValidator` nor the send flow reserves a key for that purpose. The Settings page shows a reminder only.

For example, Alice has one unused leaf and sends a transfer. The batch is now exhausted. No operation can be signed, including the rotation and a switch back to ECDSA. The funds in the account are unrecoverable.

The fix is to accept the last remaining leaf only for a signature that carries a `nextKeyCommitment`, a field the validator already supports. Enforcing this in the contract ensures that it holds for every client.

**Status (source, needs redeploy):** `HashBasedValidator` now rejects the last unused leaf of a 16-key epoch unless `nextKeyCommitment` is attached. Switching back to ECDSA is a UserOp without that field, so it is allowed while 2 or more leaves remain. If only one leaf is left, rotate first, then switch. `rotateKey` is a no-op when the new root is already installed, so a reseed UserOp can carry `nextKeyCommitment` and still call `rotateKey` without skipping an extra epoch. The UI blocks normal sends at 1 remaining key (including locally burned leaves) and offers “Start new key batch”. Live accounts keep the old validator until `HashBasedValidator` is redeployed and accounts switch to it.

## 6. Smaller Issues (Low)

- **Landing page claim.** The page says the owner wallet "stays in charge." After the switch to the hash-based validator, the browser seed controls the account, and the owner wallet only submits transactions.
- **EIP-1271.** `isValidSignature` uses `staticcall`, which forbids state changes, on `validateSignature`, which writes `usedLeaves`. The call reverts, so the function reports every signature as invalid while the hash-based validator is active.
- **Algorithm name.** The code and interface say Winternitz OTS. The implementation is the original Winternitz algorithm. Winternitz OTS (RFC 8391) additionally mixes a per-key seed, the chain index, and the step index into each hash, which protects against attacks that target many keys at once. Either adopt these inputs or change the name.
- **Unverified contracts.** The deployed contracts have no verified source on the explorer, so users cannot confirm that the deployment matches the repository.
