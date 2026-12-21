# QMS Testnet v2 deployment reference

The active suite is **QMS Testnet (19480) v2**. See the [root README](../README.md#live-qms-testnet-v2-deployment-19480), [contract README](../contracts/README.md), [frontend config](../src/contracts/addresses.js), and [QMS manifest](../contracts/deployed_addresses.json) for the exact eight live addresses, including HybridValidator. HashBasedValidator deployment block: **182588**. Base Sepolia and Arbitrum Sepolia are disabled and coming soon.

## Current v2 procedure

1. Work from `contracts/` with Solidity 0.8.24, Shanghai, optimizer 200 runs, and via IR. Keep credentials local and gitignored; never print, log, paste, or commit private keys or environment-file contents.
2. Confirm the RPC chain ID is **19480**. Check only the deployer's public address, balance, and estimated gas cost. Stop if the balance cannot cover deployment plus gas margin.
3. Back up all three `deployed_addresses*.json` manifests before simulation. **Deploy.s.sol writes manifests even without broadcast.** Restore changed manifests after dry-runs so unbroadcast addresses cannot reach funding or frontend config.
4. Simulate the QMS deployment with the command below. Broadcast only after explicit deployment authorization. Do not deploy Base or Arbitrum as part of a QMS update.

```sh
forge script script/Deploy.s.sol:DeployQuantumSafe --rpc-url https://rpc.testnet.qms.finance
# After authorization, repeat with --broadcast.
```

5. Record all eight addresses: EntryPoint, its SenderCreator, ECDSAValidator, HashBasedValidator, **HybridValidator**, AccountFactory, BasicPaymaster, and SampleAccount. Compare the QMS manifest with broadcast receipts. Restore unrelated L2 manifests if changed. Use `cast code <ADDRESS> --rpc-url https://rpc.testnet.qms.finance` for every address and require non-empty bytecode. Check factory/account/paymaster EntryPoint links, paymaster owner, account `VERSION = 2.0.0-quantum-safe`, and `SESSION_KEYS_VERSION = 1`. Bytecode presence does not establish explorer source verification; use Blockscout with exact compiler settings and constructor arguments separately.
6. Retain the previous active QMS suite in the retired-generation catalog before replacing `CHAINS_CONFIG[19480].contracts`. Preserve every existing historical entry for **Move all funds**. Old accounts must use their original immutable EntryPoint. Update all eight active QMS fields, including the Hybrid default with its optional environment override, and the HashBasedValidator creation block. Leave Base/Arbitrum addresses and disabled flags unchanged.
7. Fund separately only if the public balance covers deposit plus gas. Confirm the manifest lists live addresses, and check the new paymaster's owner and EntryPoint. Set `PAYMASTER_DEPOSIT` locally, simulate `script/FundPaymaster.s.sol:FundPaymaster` against the QMS RPC, then add `--broadcast` only when funding is authorized. Confirm `getDeposit()` increased. Funding does not enable sponsorship: defaults are allowlist-only, `sponsorAll=false`, `sponsorFactoryAccounts=false`, `maxOpCost=0.001` QMS, `maxSponsoredGas=1,200,000`, `maxCostPerAccount=0.002` QMS, and `maxOpsPerAccount=10`. Outer gas is still paid by the connected wallet. Leave retired deposits alone; the old withdrawal script targets historical addresses.
8. Run `forge test` from `contracts/`, then `npm test`, `npm run build`, and `git diff --check` from the root. Current totals: **75 Foundry tests** (60 QuantumSafeTest + 15 SessionKeysTest) and **274 frontend tests across 32 suites**.
9. Check localhost creation/readiness, native/ERC-20 sends, PQ/Hybrid signing, the 24-hour propose/execute/cancel switch flow, and replacement proposals restarting the delay. Verify mixed batches (UI 2-10 recipients; contract maximum 20 calls), one-leaf signing, and atomic rollback. Check Spending Key time/cap/recipient restrictions and native-only single-transfer enforcement, offline recovery, EIP-1271 view verification, passphrase/passkey unlock, backups carrying spent leaves, Pending UserOp Resend/Abandon, Receive QR, Address Book, three Settings tabs, and retired-v1 rescue through the original EntryPoint.

Update the READMEs alongside confirmed deployment data. Review changes for simulated addresses, secrets, and unrelated-network edits before publishing.

---

## Archived v1 / Finding 5 checklist

**Historical record only.** Everything below describes an earlier generation. Its all-three-chain commands, address lists, instant-switch QA assumptions, and instructions not to extend the migration catalog are superseded by the v2 procedure above. Do not use the archived commands as the current deployment runbook.

### Original Finding 5 last-leaf + EIP-1271 notes

Do these in order. Dry-run first (no `--broadcast`). You run the live commands. Do not git push until localhost tests pass.

Work from `contracts/` so Foundry loads `contracts/.env`.

```
cd d:\QuantumSafe\contracts
```

This redeploy puts two local contract fixes on-chain:

- Finding #5: last unused Winternitz OTS leaf is reserved for rotation
- EIP-1271: `isValidSignature` uses view `checkSignature` (does not burn a leaf)

New addresses are created. Existing smart accounts stay bound to the EntryPoint they were created with. After you copy the new addresses into `src/contracts/addresses.js`, **Move all funds** can drain both previous generations:

1. First deploy — EntryPoint `0x238fcCE01e9dC3279C0b0868fCfb2cA3e1Ed2152` (all three chains)
2. Finding 1 / 4 (current live) — QMS EntryPoint `0xB284D272fCF50BC9CEDe0dCEA41bB7FD95298608`; Base/Arb EntryPoint `0xa2728183e0124772Fd80A2D2a0BC3Fc53eDFe779`

Do not edit `PREVIOUS_GENERATION_CATALOG` in `addresses.js` when you copy the new deploy. Only replace `CHAINS_CONFIG`.

---

## What you need in `contracts/.env`

Do not paste real values into chat or into git.

| Name | Used for |
| --- | --- |
| `PRIVATE_KEY` or `DEPLOYER_PRIVATE_KEY` | Sign deploy and fund. |
| `PAYMASTER_DEPOSIT` | New paymaster fill, ether units, e.g. `0.01` |
| `ETHERSCAN_API_KEY` | Verify on Base Sepolia and Arbitrum Sepolia (one key from etherscan.io) |

QMSScan verification does not need an API key.

---

## Do not withdraw the current paymaster with `WithdrawOldPaymaster.s.sol`

That script is hardcoded to the **first** old paymaster:

- EntryPoint: `0x238fcCE01e9dC3279C0b0868fCfb2cA3e1Ed2152`
- BasicPaymaster: `0xE97408a04D91cc9502D79577b6113c384f9AE606`

It will not touch the current Finding 1 / 4 paymasters (`0x6a0DaD332E9d847D6742550B3fb11903770EeA5e` on QMS, `0xeF75c3e037d29A384b656fcD5558ee61379f2971` on Base/Arb). Do not run it for this redeploy unless you change that script on purpose.

Leave the current paymaster deposit in place until accounts have moved. Rescue UserOps on previous generations pay gas from the old account (no paymaster), same as now.

---

## Step 1 — Dry-run the new deploy (no broadcast)

Compiler: **solc 0.8.24**, **EVM shanghai**, **optimizer on / 200 runs**, **via IR on**.

**Warning:** `Deploy.s.sol` writes `deployed_addresses*.json` even without `--broadcast`. The deployer's nonce has moved on since the last deploy, so a dry-run can overwrite those files with new addresses that are not on-chain. `FundPaymaster` could then try to fund contracts that do not exist.

Before any dry-run, back up these three files:

- `contracts/deployed_addresses.json`
- `contracts/deployed_addresses_base_sepolia.json`
- `contracts/deployed_addresses_arbitrum_sepolia.json`

After the dry-run, compare each file with its backup. If a file changed, restore it from the backup before doing anything else. Only the live deploy should leave new addresses in these files.

```
forge script script/Deploy.s.sol:DeployQuantumSafe --rpc-url https://rpc.testnet.qms.finance
forge script script/Deploy.s.sol:DeployQuantumSafe --rpc-url https://sepolia.base.org
forge script script/Deploy.s.sol:DeployQuantumSafe --rpc-url https://sepolia-rollup.arbitrum.io/rpc
```

Check the log for five new contract addresses plus `SenderCreator (from EntryPoint)`. Restore the JSON backups if the files changed.

Do **not** add `--broadcast` until you are told to go live.

---

## Step 2 — Live deploy on all three chains (only when told to go)

Deploy overwrites `deployed_addresses*.json` with **new** addresses.

**Base Sepolia** (forge `--verify` talks to Etherscan):

```
forge script script/Deploy.s.sol:DeployQuantumSafe --rpc-url https://sepolia.base.org --broadcast --verify --chain-id 84532
```

**Arbitrum Sepolia:**

```
forge script script/Deploy.s.sol:DeployQuantumSafe --rpc-url https://sepolia-rollup.arbitrum.io/rpc --broadcast --verify --chain-id 421614
```

**QMS Testnet** — deploy only. QMSScan is Blockscout; `forge script --verify` (Etherscan) is the wrong verifier:

```
forge script script/Deploy.s.sol:DeployQuantumSafe --rpc-url https://rpc.testnet.qms.finance --broadcast
```

---

## Step 3 — Verify every new contract, including SenderCreator

Compiler for every verify (matches `contracts/foundry.toml`): **solc 0.8.24**, **EVM shanghai**, **optimizer on / 200 runs**, **via IR on**.

Work from `contracts/`. Replace the placeholders with the **new** addresses from the deploy console (or `deployed_addresses*.json`). `<OWNER>` is the deployer / paymaster owner (the address of `PRIVATE_KEY`).

Encode constructor args once, then reuse the hex:

```
cast abi-encode "constructor(address)" <ENTRYPOINT>
cast abi-encode "constructor(address,address,address)" <ENTRYPOINT> <OWNER> <FACTORY>
```

PowerShell:

```
$epArgs = cast abi-encode "constructor(address)" <ENTRYPOINT>
$pmArgs = cast abi-encode "constructor(address,address,address)" <ENTRYPOINT> <OWNER> <FACTORY>
```

### Constructor arguments

| Contract | Constructor | Args |
| --- | --- | --- |
| EntryPoint | `constructor()` | none |
| SenderCreator | `constructor()` | none (created inside EntryPoint) |
| ECDSAValidator | `constructor()` | none |
| HashBasedValidator | `constructor()` | none |
| QuantumSafeAccountFactory | `constructor(IEntryPoint)` | new EntryPoint |
| BasicPaymaster | `constructor(IEntryPoint, address owner, QuantumSafeAccountFactory)` | new EntryPoint, deployer, new factory |
| QuantumSafeAccount (sample) | `constructor(IEntryPoint)` | new EntryPoint |

### Step 0 — Current QMS SenderCreator (already done)

Finding 1 / 4 SenderCreator `0x61BE470494D257eb6f4e25097153BE16335eB7ee` was verified on QMSScan at 3:36 PM IST, 16 Dec 2026. Do not run this again.

```
forge verify-contract --chain-id 19480 --verifier blockscout --verifier-url https://testnet.qmsscan.io/api/ --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch 0x61BE470494D257eb6f4e25097153BE16335eB7ee src/core/SenderCreator.sol:SenderCreator
```

### QMS Testnet (19480) — Blockscout — new deploy

```
forge verify-contract --chain-id 19480 --verifier blockscout --verifier-url https://testnet.qmsscan.io/api/ --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch <ENTRYPOINT> src/core/EntryPoint.sol:EntryPoint
forge verify-contract --chain-id 19480 --verifier blockscout --verifier-url https://testnet.qmsscan.io/api/ --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch <SENDER_CREATOR> src/core/SenderCreator.sol:SenderCreator
forge verify-contract --chain-id 19480 --verifier blockscout --verifier-url https://testnet.qmsscan.io/api/ --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch <ECDSA> src/validators/ECDSAValidator.sol:ECDSAValidator
forge verify-contract --chain-id 19480 --verifier blockscout --verifier-url https://testnet.qmsscan.io/api/ --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch <HASH> src/validators/HashBasedValidator.sol:HashBasedValidator
forge verify-contract --chain-id 19480 --verifier blockscout --verifier-url https://testnet.qmsscan.io/api/ --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch --constructor-args $epArgs <FACTORY> src/factory/QuantumSafeAccountFactory.sol:QuantumSafeAccountFactory
forge verify-contract --chain-id 19480 --verifier blockscout --verifier-url https://testnet.qmsscan.io/api/ --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch --constructor-args $pmArgs <PAYMASTER> src/paymasters/BasicPaymaster.sol:BasicPaymaster
forge verify-contract --chain-id 19480 --verifier blockscout --verifier-url https://testnet.qmsscan.io/api/ --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch --constructor-args $epArgs <SAMPLE> src/core/QuantumSafeAccount.sol:QuantumSafeAccount
```

If Blockscout rejects a contract, open the address on https://testnet.qmsscan.io → **Verify & publish**: compiler **0.8.24**, EVM **shanghai**, optimizer **on / 200 runs**, **via IR on**.

### Base Sepolia (84532) — Etherscan

`forge script --verify` may miss `SenderCreator`. Verify each contract. Needs `ETHERSCAN_API_KEY`.

If Etherscan verification fails on Base Sepolia, use Blockscout or Sourcify instead. Those worked for the current contracts.

```
forge verify-contract --chain-id 84532 --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch <ENTRYPOINT> src/core/EntryPoint.sol:EntryPoint
forge verify-contract --chain-id 84532 --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch <SENDER_CREATOR> src/core/SenderCreator.sol:SenderCreator
forge verify-contract --chain-id 84532 --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch <ECDSA> src/validators/ECDSAValidator.sol:ECDSAValidator
forge verify-contract --chain-id 84532 --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch <HASH> src/validators/HashBasedValidator.sol:HashBasedValidator
forge verify-contract --chain-id 84532 --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch --constructor-args $epArgs <FACTORY> src/factory/QuantumSafeAccountFactory.sol:QuantumSafeAccountFactory
forge verify-contract --chain-id 84532 --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch --constructor-args $pmArgs <PAYMASTER> src/paymasters/BasicPaymaster.sol:BasicPaymaster
forge verify-contract --chain-id 84532 --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch --constructor-args $epArgs <SAMPLE> src/core/QuantumSafeAccount.sol:QuantumSafeAccount
```

### Arbitrum Sepolia (421614) — Etherscan

Same as Base, with `--chain-id 421614` and addresses from `deployed_addresses_arbitrum_sepolia.json`.

If Etherscan verification fails on Arbitrum Sepolia, use Blockscout or Sourcify instead. Those worked for the current contracts.

```
forge verify-contract --chain-id 421614 --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch <ENTRYPOINT> src/core/EntryPoint.sol:EntryPoint
forge verify-contract --chain-id 421614 --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch <SENDER_CREATOR> src/core/SenderCreator.sol:SenderCreator
forge verify-contract --chain-id 421614 --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch <ECDSA> src/validators/ECDSAValidator.sol:ECDSAValidator
forge verify-contract --chain-id 421614 --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch <HASH> src/validators/HashBasedValidator.sol:HashBasedValidator
forge verify-contract --chain-id 421614 --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch --constructor-args $epArgs <FACTORY> src/factory/QuantumSafeAccountFactory.sol:QuantumSafeAccountFactory
forge verify-contract --chain-id 421614 --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch --constructor-args $pmArgs <PAYMASTER> src/paymasters/BasicPaymaster.sol:BasicPaymaster
forge verify-contract --chain-id 421614 --compiler-version 0.8.24 --optimizer-runs 200 --via-ir --watch --constructor-args $epArgs <SAMPLE> src/core/QuantumSafeAccount.sol:QuantumSafeAccount
```

---

## Step 4 — Fund the new paymaster

Set `PAYMASTER_DEPOSIT=0.01` (or another amount) in `.env`. The script reads the **new** JSON. It refuses to run if JSON still lists a previous EntryPoint or paymaster (first generation **or** Finding 1 / 4).

**Look first:**

```
forge script script/FundPaymaster.s.sol:FundPaymaster --rpc-url https://rpc.testnet.qms.finance
forge script script/FundPaymaster.s.sol:FundPaymaster --rpc-url https://sepolia.base.org
forge script script/FundPaymaster.s.sol:FundPaymaster --rpc-url https://sepolia-rollup.arbitrum.io/rpc
```

**Then deposit:**

```
forge script script/FundPaymaster.s.sol:FundPaymaster --rpc-url https://rpc.testnet.qms.finance --broadcast
forge script script/FundPaymaster.s.sol:FundPaymaster --rpc-url https://sepolia.base.org --broadcast
forge script script/FundPaymaster.s.sol:FundPaymaster --rpc-url https://sepolia-rollup.arbitrum.io/rpc --broadcast
```

Confirm `Deposit after wei` went up by the amount you set.

---

## Step 5 — Point the frontend at the new addresses

Copy fields from:

| Chain | File |
| --- | --- |
| 19480 | `contracts/deployed_addresses.json` |
| 84532 | `contracts/deployed_addresses_base_sepolia.json` |
| 421614 | `contracts/deployed_addresses_arbitrum_sepolia.json` |

into `src/contracts/addresses.js` → `CHAINS_CONFIG[<id>].contracts`:

- `entryPoint`
- `senderCreator`
- `ecdsaValidator`
- `hashBasedValidator`
- `basicPaymaster`
- `accountFactory`
- `sampleAccount`

Also set `hashBasedValidatorDeployBlock` from the HashBasedValidator creation receipt in `contracts/broadcast/Deploy.s.sol/<chainId>/run-latest.json`.

**Do not change** `PREVIOUS_GENERATION_CATALOG`, `FIRST_GENERATION_CONTRACTS`, or `FINDING_1_4_GENERATION`. Those are how Move all funds still finds both old EntryPoints.

Restart or hard-refresh http://localhost:3000/ (`npm run dev` from the repo root).

### Localhost test checklist

Use a wallet that **does not** already have an old live account if you want a clean create. Use a wallet that **does** have an old live account to see the migrate banner.

1. **Create a new account** on Create account. Factory tx is paid by your wallet. Address should match the new factory, not a Finding 1 / 4 or first-generation account.
2. **ECDSA send** — stay on ECDSA, send a small amount. `handleOps` should succeed; Activity shows the UserOp.
3. **Quantum-safe send** — switch to Winternitz OTS on Choose security, then send once. Keep the browser origin the same so the seed is there. Last unused leaf stays reserved for rotation.
4. **Migrate banner** — connect the owner of a **previous-generation** account (first deploy **or** Finding 1 / 4) that still holds funds. Dashboard, Create account, and Settings should show **Move funds to a new account**. Rescue must go through that account's own EntryPoint. A brand-new account on the new EntryPoint should **not** show the banner.

Do not `git push` until those four checks pass.
