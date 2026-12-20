# Finding 1 and Finding 4 — what changed

This note is written in plain language. It covers only the two issues we fixed in this task.

## Can we use the official ERC-4337 EntryPoint v0.7?

**No, not without a big rewrite.**

The official contract at `0x0000000071727De22E5E9d8BAf0edAc6f37da032` is already deployed on QMS Testnet, Base Sepolia, and Arbitrum Sepolia. The HashBasedValidator itself would still check signatures the same way.

The rest of this project would not. Official v0.7 uses a packed UserOperation (gas fields and paymaster data are packed into bytes). Our account, paymaster, factory, tests, and frontend all speak the older unpacked UserOp: `handleOps`, `getUserOpHash`, `paymasterAndData`, `simulateContract`. Switching would mean rewriting those pieces.

So we kept the custom EntryPoint and fixed it the way the report asked.

## Finding 1 (Critical) — anyone could spend your account

**In simple words:** the old EntryPoint itself called whatever address sat in `initCode`. Your account trusts the EntryPoint. So an attacker could make the EntryPoint call `execute` or `setValidator` on your account with no signature.

**What we changed:**

1. A small helper contract, `SenderCreator`, now makes the factory call. The EntryPoint is no longer `msg.sender` during account creation.
2. The created address must equal `userOp.sender`. An existing contract at `sender` is no longer enough.

HashBasedValidator signature logic was not changed.

**Old accounts:** each QuantumSafe account stores the EntryPoint address forever (`immutable`). Accounts already on the old EntryPoint stay exposed. After you redeploy, the app shows a “Move funds to a new account” banner. Create a new account and send remaining funds there.

## Finding 4 (Medium) — anyone could empty the paymaster

**In simple words:** the EntryPoint charged `gasUsed * maxFeePerGas` and sent that to the bundler. `sponsorAll` was on, so a fake account with a huge `maxFeePerGas` could take the whole paymaster deposit.

**What we changed:**

1. Charge at most `min(maxFeePerGas, block.basefee + maxPriorityFeePerGas)`.
2. After `validateUserOp`, check the paying deposit again.
3. An account that does not actually prefund is rejected (the old OR-check was always true).
4. `BasicPaymaster` has `sponsorAll` off. It only sponsors factory-made accounts (or an owner allowlist). Each op has a gas cap (`maxSponsoredGas`) and a cost cap (`maxOpCost`).

## Deploy (do not run until you are ready)

From `contracts/`, with `DEPLOYER_PRIVATE_KEY` or `PRIVATE_KEY` in `contracts/.env`:

```
forge script script/Deploy.s.sol:DeployQuantumSafe --rpc-url https://rpc.testnet.qms.finance --broadcast
forge script script/Deploy.s.sol:DeployQuantumSafe --rpc-url https://sepolia.base.org --broadcast
forge script script/Deploy.s.sol:DeployQuantumSafe --rpc-url https://sepolia-rollup.arbitrum.io/rpc --broadcast
```

The script writes:

- QMS (19480) → `contracts/deployed_addresses.json`
- Base Sepolia (84532) → `contracts/deployed_addresses_base_sepolia.json`
- Arbitrum Sepolia (421614) → `contracts/deployed_addresses_arbitrum_sepolia.json`

Each JSON now includes `senderCreator`.

## Frontend addresses to update after a live deploy

`src/contracts/addresses.js` now matches the patched JSON for 19480, 84532, and 421614. If you redeploy again, recopy:

Copy the JSON fields into `src/contracts/addresses.js` for each chain:

| Field | Where |
| --- | --- |
| `entryPoint` | `CHAINS_CONFIG[19480|84532|421614].contracts.entryPoint` |
| `senderCreator` | same object, `senderCreator` |
| `ecdsaValidator` | `ecdsaValidator` |
| `hashBasedValidator` | `hashBasedValidator` |
| `basicPaymaster` | `basicPaymaster` |
| `accountFactory` | `accountFactory` |
| `sampleAccount` | `sampleAccount` (reference account only) |

Other files that *read* those values (no extra hardcoded addresses after this patch):

- `src/contracts/accountService.js` — EntryPoint `handleOps` / `getUserOpHash` / `balanceOf`, factory `createAccount` / `getAddress`, paymaster deposit
- `src/contracts/abis.js` — ABIs only
- `src/pages/CreateAccountPage.jsx` — factory and validator from `contractAddresses` (no more hardcoded `0x95c9…244C`)
- `src/pages/SendTransferPage.jsx` — shows `contractAddresses.entryPoint`
- `src/pages/SettingsPage.jsx` — manifest `contracts.*`
- `src/components/Layout.jsx` — explorer link for EntryPoint
- `src/context/WalletContext.jsx` — `getContractAddresses(chainId)`

Also keep the three JSON files in `contracts/` in sync with the live deploy. Do not leave the old six CREATE2 addresses in `addresses.js` after the patched contracts go live, or the app will keep talking to the vulnerable EntryPoint.

The migrate banner compares `account.entryPoint()` on-chain with `contractAddresses.entryPoint`. It stays hidden until those two differ.
