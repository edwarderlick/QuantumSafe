# QuantumSafe v2 - Post-Quantum Ready Smart Account Wallet

QuantumSafe is a modular ERC-4337 smart-account wallet on **QMS Testnet (19480)**. Create a deterministic account with your existing wallet, then choose ECDSA, Winternitz OTS, or Hybrid protection without changing that account's address.

- **Live site:** [https://www.getquantumsafe.xyz/](https://www.getquantumsafe.xyz/)
- **Repository:** [edwarderlick/QuantumSafe](https://github.com/edwarderlick/QuantumSafe)
- **Active network:** QMS Testnet only. Base Sepolia (84532) and Arbitrum Sepolia (421614) remain configured but disabled and marked **coming soon**.

## Live QMS Testnet v2 deployment (19480)

These addresses match [the frontend configuration](src/contracts/addresses.js) and [the deployment manifest](contracts/deployed_addresses.json). The suite was deployed at block **182588** on 21 December 2026.

| Contract | Address | Explorer |
| :--- | :--- | :--- |
| EntryPoint | `0x03afbAee23525d3eC11790912ef3C05f41DB7fae` | [QMSScan](https://testnet.qmsscan.io/address/0x03afbAee23525d3eC11790912ef3C05f41DB7fae) |
| SenderCreator | `0xA41aBE550085d5fA6FC45786F5151B4733bD6e27` | [QMSScan](https://testnet.qmsscan.io/address/0xA41aBE550085d5fA6FC45786F5151B4733bD6e27) |
| ECDSAValidator | `0xF8A81767e52DFdBfA96F2e89628b6068a7996567` | [QMSScan](https://testnet.qmsscan.io/address/0xF8A81767e52DFdBfA96F2e89628b6068a7996567) |
| HashBasedValidator | `0x4540148D88a1D7dB5811824b05d4d10132bf406D` | [QMSScan](https://testnet.qmsscan.io/address/0x4540148D88a1D7dB5811824b05d4d10132bf406D) |
| HybridValidator | `0xB24f55907aa5A43e772B1Ea0d3955c802767adE5` | [QMSScan](https://testnet.qmsscan.io/address/0xB24f55907aa5A43e772B1Ea0d3955c802767adE5) |
| AccountFactory | `0x251E9521bE6B4A42A8F424a0778e13f85FE9FB1E` | [QMSScan](https://testnet.qmsscan.io/address/0x251E9521bE6B4A42A8F424a0778e13f85FE9FB1E) |
| BasicPaymaster | `0x027985143467e4B5b9A5F808E98Dea80c14eA5d0` | [QMSScan](https://testnet.qmsscan.io/address/0x027985143467e4B5b9A5F808E98Dea80c14eA5d0) |
| SampleAccount | `0xDffd04eD14cB4BAa7AF653a7dCED05615cE03af3` | [QMSScan](https://testnet.qmsscan.io/address/0xDffd04eD14cB4BAa7AF653a7dCED05615cE03af3) |

RPC: `https://rpc.testnet.qms.finance` | [Explorer](https://testnet.qmsscan.io/) | [Faucet](https://faucet.testnet.qms.finance/)

`VITE_QMS_HYBRID_VALIDATOR` can override the default Hybrid address. Retired v1 QMS contracts remain in `PREVIOUS_GENERATION_CATALOG` / `RETIRED_QMS_V1_CONTRACTS` in the config **only for the Move all funds rescue flow**. A retired account must use its original immutable EntryPoint; it cannot be submitted through v2's EntryPoint. Create the current account and use the migration UI to sweep the old balance. Older catalog generations are retained too. Historical Base/Arbitrum addresses are not active v2 deployments.

## Features shipped in v2

| Area | Current behavior |
| :--- | :--- |
| Account | `QuantumSafeAccount.VERSION = "2.0.0-quantum-safe"`; `SESSION_KEYS_VERSION = 1`. Factory deployment and initialization are atomic; the CREATE2 address is fixed before deployment. |
| ECDSA | Default engine at creation. secp256k1 owner validation, including EIP-191 wallet signatures. |
| Winternitz OTS | `HashBasedValidator`: 16 leaves per Merkle batch, 67 keccak256 chains with w=16, `usedLeaves` per account/epoch, and `usedRoots` history. The final unused leaf is reserved for next-root rotation. |
| Hybrid | `HybridValidator` requires **ECDSA AND WOTS**. ECDSA is checked first, so an invalid owner signature cannot burn a WOTS leaf. It maintains independent WOTS state; switching to another WOTS engine requires a fresh tree. |
| Validator switching | `proposeValidatorSwitch`, then `executeValidatorSwitch` after **24 hours**; `cancelValidatorSwitch` cancels a proposal. A replacement proposal restarts the delay. Legacy `setValidator` is disabled on v2. |
| Emergency recovery | Offline PQ Emergency Recovery leaves: `setRecoveryRoot` installs a separate recovery tree; `recoverMerkleRoot` authorizes a fresh daily signing root using an unused recovery leaf. Keep the encrypted recovery backup offline. |
| Spending Keys | Scoped Session Keys in the UI: a time window up to **30 days**, per-transfer and total caps, and an optional recipient lock. Only canonical single native transfers are permitted; no token transfers, batches, self-calls, or key management. Self-funded gas is conservatively reserved against the total budget. |
| Single / Batch Send | Native QMS and saved ERC-20 tokens. `executeBatch(address[],uint256[],bytes[])` accepts **1-20 calls** atomically; the Batch UI offers **2-10 recipients** and mixed assets. A primary PQ/Hybrid batch uses one WOTS leaf for the entire UserOperation. |
| Message ownership | Read-only EIP-1271 verification through `isValidSignature` / `checkSignature`. Signing supports the three engines. PQ/Hybrid message signing spends a leaf in the **local ledger**; repeated on-chain view verification never burns a leaf. |
| Local vault | PBKDF2-SHA-256 (600,000 iterations for new encryptions) plus AES-256-GCM encrypted seed vault. Optional WebAuthn PRF passkey unlock supports Windows Hello / biometrics where available, with passphrase fallback. |
| Backup / pending operations | Version-2 encrypted JSON backups carry spent-leaf records; restore merges them. `navigator.locks`, when available, coordinates account signing across tabs. The scoped spent-leaf ledger and Pending UserOp **Resend / Abandon** avoid accidental reuse; abandoning does not make a revealed leaf reusable. |
| Wallet UI | Receive QR, Address Book and lookalike warnings, token balances, activity history, and three Settings tabs: **Security & Backup**, **Permissions & Recovery**, and **Developer Tools**. |

## Architecture

```mermaid
flowchart TD
  Wallet[Connected owner wallet] -->|direct handleOps relay| EP[Custom ERC-4337 EntryPoint]
  Factory[CREATE2 AccountFactory] --> Account[QuantumSafeAccount v2]
  EP -->|validateUserOp and execute / executeBatch| Account
  EP -->|optional inner fee sponsorship| Paymaster[BasicPaymaster]
  EP --> Creator[EntryPoint-only SenderCreator]
  Account --> ECDSA[ECDSAValidator]
  Account --> WOTS[HashBasedValidator]
  Account --> Hybrid[HybridValidator: ECDSA AND WOTS]
  Account --> Session[Scoped session-key validation]
```

This is a **custom lightweight EntryPoint**, not the canonical ERC-4337 v0.6/v0.7 contract. The frontend relays `handleOps` through the connected wallet; a standard commercial bundler is not assumed. The account's primary validator handles normal UserOperations. Session signatures take the account's restricted session-validation path. View-only EIP-1271 verification uses a static call and does not mutate validator state.

### Fees and paymaster defaults

| Fee | Who pays |
| :--- | :--- |
| Account creation | Connected wallet, via factory `createAccount`; gas is estimated dynamically. |
| Outer `handleOps` transaction | Connected wallet, even when the UserOp is sponsored. |
| Inner UserOp execution | An eligible allowlisted sender uses the paymaster deposit; otherwise the smart account funds its own EntryPoint prefund. |

`BasicPaymaster` starts **allowlist-only**, with `sponsorAll=false` and `sponsorFactoryAccounts=false`. Default caps: `maxOpCost=0.001` QMS, `maxSponsoredGas=1,200,000`, `maxCostPerAccount=0.002` QMS, and `maxOpsPerAccount=10`. Funding its EntryPoint deposit does not automatically enable sponsorship. These are constructor defaults, configurable by the paymaster owner.

### Transaction and key safety

- EntryPoint and account routing are checked before signing. Live deployed v2 accounts remain ready even while migration/factory flags catch up.
- Send/batch preflight checks cover execution, balances, transfer values plus gas, and ERC-20 return/balance behavior. Full signed-operation simulation is required for ordinary, non-delegated wallets before submission.
- Batch execution rolls back all sub-calls on failure. A leaf consumed during successful validation can remain spent even if the inner execution fails; simulation does not guarantee future execution.
- Local seeds must match the installed Merkle root. A locally revealed leaf remains unavailable even if a transaction is canceled or fails. The last unused daily leaf installs the next root rather than authorizing an ordinary transfer.
- On-chain success is determined by the matching `UserOperationEvent` hash **and** EntryPoint address, not only the outer receipt's status.
- Web Locks and the local ledger do not synchronize across browsers or devices. Keep the origin stable and save fresh backups. Clearing site data cannot reconstruct signing keys.

## Local development and verification

Use Node.js 22 (the verified environment), npm, and Foundry (`forge` / `cast`).

```sh
npm ci
npm run dev
```

Vite defaults to [http://localhost:3000/](http://localhost:3000/); use the URL printed by the server if another port is selected. `VITE_WALLETCONNECT_PROJECT_ID` is an optional frontend configuration value. Keep deployment credentials in the gitignored `contracts/.env`; never print, log, or commit private keys or environment-file contents.

```sh
npm test
npm run build
cd contracts
forge test
```

Verified totals: **274 frontend tests across 32 suites** and **75 Foundry tests** across `QuantumSafeTest` (60) and `SessionKeysTest` (15). Coverage includes v1 migration gates, all validator modes, replay/leaf handling, batches, session policies, timelocks, recovery, message verification, vault backup/restore, and passkey fallback. The production build passes; dependency annotation and bundle-size advisories are non-blocking.

## Project map

- [Contract documentation](contracts/README.md) and [QMS v2 redeploy checklist](docs/redeploy-checklist.md)
- [Hybrid validator](docs/hybrid-validator.md), [Session Keys](docs/session-keys.md), [Batch transfers](docs/batch-transfers.md), [EIP-1271 and passkey vault](docs/eip1271-passkey-vault.md)
- [Historical v1 security report](docs/security-report.md) and [Finding 1/4 fixes](docs/finding-1-and-4-fixes.md); these are historical records, not a v2 audit certification.
- `contracts/src/`: contracts; `contracts/test/`: Foundry suites; `src/contracts/`: ABI/config/transaction service; `src/crypto/`: vault/signing; `src/utils/`: scoped state and helpers; `src/pages/`: React screens.

## Roadmap

Already shipped: Hybrid validation, scoped spending/session keys, offline PQ recovery leaves, batch sends, token support, EIP-1271 signing/verification, passkey vault unlock, and the v2 UI/state fixes.

Future work includes additional validator engines (SLH-DSA / SPHINCS+ and ML-DSA), social recovery, multi-signer treasury workflows, DeFi integrations, and production-oriented paymaster policy management. Offline PQ recovery already exists; social recovery is a separate future feature.

## Testnet scope

QuantumSafe remains a testnet prototype, not a production key-management product. QMS Testnet can reset; addresses and local account state must then be reconciled using the redeploy checklist. There is no on-chain freeze or cross-chain bridge. Accounts, balances, and key batches are scoped by chain. A frontend update cannot upgrade an old immutable account's EntryPoint.
