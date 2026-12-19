# Quantum Safe — Post-Quantum Ready Smart Account Wallet

Modular ERC-4337 account-abstraction wallet on **QMS Testnet** (`19480`), **Base Sepolia** (`84532`), and **Arbitrum Sepolia** (`421614`). Create a smart account with your existing wallet (MetaMask / WalletConnect), send native tokens, then hot-swap the on-chain validator from classical ECDSA to hash-based **Winternitz OTS** at the **same CREATE2 address** on that chain.

- **Live demo**: [https://www.getquantumsafe.xyz](https://www.getquantumsafe.xyz/)
- **GitHub**: [https://github.com/edwarderlick/QuantumSafe](https://github.com/edwarderlick/QuantumSafe)

QMS Testnet can reset. After a reset, redeploy with `contracts/deploy.ps1` and keep `src/contracts/addresses.js` in sync with `contracts/deployed_addresses.json`.

---

## Active cryptography

| Module | Status | Details |
| :--- | :--- | :--- |
| **ECDSA (secp256k1)** | **Live** | Default at CREATE2 deploy (`Post-Quantum Ready / ECDSA Active`). MetaMask, WalletConnect, hardware wallets. `ECDSAValidator.sol`. |
| **Winternitz OTS (Merkle batch)** | **Live** | Winternitz OTS ($w=16$, 67 keccak256 chains) in a 16-leaf Merkle tree (depth 4). One-time leaf burn on-chain. `HashBasedValidator.sol`. |
| **ML-DSA (Dilithium)** | Roadmap (FIPS 204) | See [Roadmap (Coming Next)](#roadmap-coming-next). |
| **SLH-DSA (SPHINCS+)** | Roadmap (FIPS 205) | See [Roadmap (Coming Next)](#roadmap-coming-next). |

---

## Live user flow

The in-app setup is four steps. Funding can happen after create, before a send or validator switch.

1. **Connect wallet** — injected browser wallet or WalletConnect. Switch to QMS Testnet (`19480`), Base Sepolia (`84532`), or Arbitrum Sepolia (`421614`).
2. **Create smart account** — `QuantumSafeAccountFactory.createAccount` deploys a CREATE2 `QuantumSafeAccount` with **ECDSA** as the initial validator (`Post-Quantum Ready / ECDSA Active`). Your wallet pays this factory transaction. The counterfactual address is fixed before deploy.
3. **Turn on Winternitz OTS** — `setValidator` UserOp switches ECDSA → hash-based Winternitz OTS **without changing the smart-account address**. You set a passphrase, download an encrypted backup (seed + used-key record), then sign one UserOp. The dashboard then reads `Post-Quantum Winternitz OTS Active`. You can switch back to ECDSA later.
4. **Send** — ERC-4337 UserOperation: `execute(recipient, amount, "")`. Recipients are validated as 20-byte EVM addresses (`viem` `isAddress` + checksum `getAddress`). Success requires a mined `UserOperationEvent` with `args.success == true`. A receipt without that event, or with `success == false`, is a failed UserOp.

Also in this build:

- **Encrypted backup and restore** — Winternitz OTS seeds are encrypted in the browser (PBKDF2-SHA-256, AES-256-GCM). The JSON backup includes the used-key record. Restore merges that record. An older backup with no used-key record asks you to rotate/reseed before sending.
- **`WOTS_ROOT_MISMATCH` pre-sign check** — before a Winternitz OTS UserOp is signed, the app checks that the local Merkle root matches `HashBasedValidator.pqPublicKeys` on chain. A mismatch fails closed and does not burn a one-time key.
- **Move all funds** — accounts on a previous EntryPoint stay on those contracts. The app discovers retired generations and sweeps leftover native token to the current factory account, one old account at a time.
- **Key batches and reseed** — each Winternitz OTS batch has **16 one-time signatures**. Remaining count is `HashBasedValidator.getRemainingSignatures`. Rotation is `account.execute(HashBasedValidator.rotateKey(newRoot))`, which increments the on-chain epoch. Do not re-init via `setValidator` to reseed.

---

## Direct-relay gas (not $0)

There is no third-party bundler on QMS Testnet. The connected wallet **broadcasts `EntryPoint.handleOps` itself**.

| Fee | Who pays |
| :--- | :--- |
| **Outer `handleOps` gas** | Your wallet (MetaMask / WalletConnect). You need a small QMS balance on the EOA. |
| **Inner UserOp execution** | Allowlisted senders: `BasicPaymaster`, from its EntryPoint deposit. Everyone else: native token on the smart account. |
| **Account create** | Your wallet, via `createAccount`. Not paymaster-sponsored. |

`BasicPaymaster` is **allowlist-only** by default (`sponsorAll = false`, `sponsorFactoryAccounts = false`). Do not describe this as “100% sponsored” or “$0.00 gas”. Faucet: [https://faucet.testnet.qms.finance](https://faucet.testnet.qms.finance).

---

## Architecture

```
                      ┌────────────────────────────────────────┐
                      │          ERC-4337 EntryPoint           │
                      │       (Coordinates UserOperations)     │
                      └───────┬────────────────────────┬───────┘
                              │                        │
         validatePaymasterUserOp │                        │ validateUserOp
                              ▼                        ▼
                    ┌──────────────────┐     ┌───────────────────────┐
                    │  BasicPaymaster  │     │  QuantumSafeAccount   │
                    │ (Inner UserOp)   │     │(Modular Smart Wallet) │
                    └──────────────────┘     └───────────┬───────────┘
                                                         │
                                  Delegates Verification │
                                                         ▼
                                       ┌─────────────────┴─────────────────┐
                                       ▼                                   ▼
                             ┌──────────────────┐                ┌──────────────────┐
                             │  ECDSAValidator  │                │HashBasedValidator│
                             │ (secp256k1/EVM)  │                │(Winternitz OTS 16-Key MT)│
                             └──────────────────┘                └──────────────────┘
```

1. **`QuantumSafeAccount.sol`** — modular account. Validation is delegated to `activeValidator`. `setValidator` hot-swaps modules. Initialized atomically in the factory CREATE2 tx.
2. **`HashBasedValidator.sol`** — Winternitz OTS ($w=16$). `usedLeaves[account][epoch][leafIndex]` enforces one-time use. On-chain `usedRoots` records every Merkle root that was installed, so a prior root cannot be reused (`A → B → A`). `validateSignature` requires `msg.sender == account`. `rotateKey` advances epoch. `getRemainingSignatures` is the on-chain remaining count.
3. **`ECDSAValidator.sol`** — 65-byte secp256k1, raw digest and EIP-191 `personal_sign`.
4. **`BasicPaymaster.sol`** — allowlist-only inner UserOp sponsorship from its EntryPoint deposit, with per-op and per-account caps (see [Contract security](#contract-security)).
5. **`EntryPoint.sol`** — custom lightweight ERC-4337 coordinator (not canonical v0.6/v0.7). Direct `handleOps` from the wallet. `handleOps` and `withdrawTo` are `nonReentrant`.
6. **`SenderCreator.sol`** — deploys the account during `handleOps` initCode. Calls are locked to `msg.sender == entryPoint`.
7. **`QuantumSafeAccountFactory.sol`** — CREATE2. Salt is `keccak256(validator, keccak256(initData), salt)`. ECDSA init data is the owner address, so the predicted address stays stable when you later switch to Winternitz OTS.

---

## Tech stack

| Layer | Stack |
| :--- | :--- |
| App | React 18, Vite 5, React Router 6 |
| Motion / 3D | Framer Motion, Three.js (quantum hero) |
| UI | Custom `src/styles/theme.css` — light canvas, pink accents (`#e81899` / `#ff4fb8`). Clash / Bricolage Grotesque, Figtree, IBM Plex Mono. |
| Web3 | **Wagmi v3**, Viem, WalletConnect |
| Contracts | Solidity `^0.8.24`, Foundry (Forge / Cast) |
| Network | QMS Testnet `19480`, Base Sepolia `84532`, Arbitrum Sepolia `421614` |

---

## Supported networks

QMS Testnet uses its own CREATE addresses. Base Sepolia and Arbitrum Sepolia share the same CREATE addresses after matching deployer nonces. Addresses below match `src/contracts/addresses.js` and the per-chain JSON in `contracts/`.

| Network | Chain ID | Native | RPC | Explorer | Faucet |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **QMS Testnet** (primary) | `19480` | QMS | `https://rpc.testnet.qms.finance` | [testnet.qmsscan.io](https://testnet.qmsscan.io) | [faucet.testnet.qms.finance](https://faucet.testnet.qms.finance) |
| **Base Sepolia** | `84532` | ETH | `https://sepolia.base.org` | [sepolia.basescan.org](https://sepolia.basescan.org) | [Alchemy](https://www.alchemy.com/faucets/base-sepolia) |
| **Arbitrum Sepolia** | `421614` | ETH | `https://sepolia-rollup.arbitrum.io/rpc` | [sepolia.arbiscan.io](https://sepolia.arbiscan.io) | [Alchemy](https://www.alchemy.com/faucets/arbitrum-sepolia) |

There is no bridge. Accounts, balances, and Winternitz OTS batches are per chain.

---

## Contract security

Live addresses are the security-fix generation (paymaster caps, SenderCreator lock, `usedRoots`, EntryPoint reentrancy). Older accounts on previous EntryPoints stay on those contracts; the app offers **Move all funds**.

| Contract | Hardening |
| :--- | :--- |
| **BasicPaymaster** | Allowlist-only by default (`sponsorAll = false`, `sponsorFactoryAccounts = false`). Per-op cap `0.001` native. Per-account caps `0.002` total / `10` ops. |
| **SenderCreator** | Locked to EntryPoint (`msg.sender == entryPoint`). |
| **HashBasedValidator** | On-chain `usedRoots` history. A Merkle root that was installed once cannot be installed again (`A → B → A` is rejected). |
| **EntryPoint** | `nonReentrant` guard on `handleOps` and `withdrawTo`. |
| **EIP-1271 `isValidSignature`** | Read-only `view` call. It staticcalls `IValidator.checkSignature` and does **not** consume a Winternitz OTS leaf on-chain. Off-chain EIP-1271 signatures must never reuse an active UserOp WOTS leaf — use ECDSA or a dedicated non-UserOp key. |

---

## QMS Testnet deployment (`19480`)

Source: `contracts/deployed_addresses.json`.

- **RPC**: `https://rpc.testnet.qms.finance`
- **Explorer**: [https://testnet.qmsscan.io](https://testnet.qmsscan.io)
- **Faucet**: [https://faucet.testnet.qms.finance](https://faucet.testnet.qms.finance)

| Contract | Address | Explorer |
| :--- | :--- | :--- |
| **EntryPoint** | `0x4DC22AdFc2DCe434025218DEB14C88C01821C7a7` | [qmsscan](https://testnet.qmsscan.io/address/0x4DC22AdFc2DCe434025218DEB14C88C01821C7a7) |
| **SenderCreator** | `0x24dbF1A9ccf3CB4F1C4ECA6B29260B1E63a4387a` | [qmsscan](https://testnet.qmsscan.io/address/0x24dbF1A9ccf3CB4F1C4ECA6B29260B1E63a4387a) |
| **ECDSAValidator** | `0x0f7a6FFdcb91a37bE61FE82a0915F9D9B066EBAD` | [qmsscan](https://testnet.qmsscan.io/address/0x0f7a6FFdcb91a37bE61FE82a0915F9D9B066EBAD) |
| **HashBasedValidator** | `0x8A7f64a8f3a9D78B06f1359bf1Bc43504FFB4Ad9` | [qmsscan](https://testnet.qmsscan.io/address/0x8A7f64a8f3a9D78B06f1359bf1Bc43504FFB4Ad9) |
| **BasicPaymaster** | `0xbE1fdA73Da8938b06f490EB208c80C82e000cAB2` | [qmsscan](https://testnet.qmsscan.io/address/0xbE1fdA73Da8938b06f490EB208c80C82e000cAB2) |
| **QuantumSafeAccountFactory** | `0x04c55d9EaB127210B284D278449f45510776E35b` | [qmsscan](https://testnet.qmsscan.io/address/0x04c55d9EaB127210B284D278449f45510776E35b) |
| **Reference smart account** | `0x764f31dFb1fDF2e8984a121c8ffF17dE6e3C3FDb` | [qmsscan](https://testnet.qmsscan.io/address/0x764f31dFb1fDF2e8984a121c8ffF17dE6e3C3FDb) |

---

## Base Sepolia (`84532`) and Arbitrum Sepolia (`421614`)

Same CREATE addresses on both L2s. Sources: `contracts/deployed_addresses_base_sepolia.json`, `contracts/deployed_addresses_arbitrum_sepolia.json`.

| Contract | Address | Explorers |
| :--- | :--- | :--- |
| **EntryPoint** | `0x6960D44539cb600D780D2C08199CE13809F31610` | [BaseScan](https://sepolia.basescan.org/address/0x6960D44539cb600D780D2C08199CE13809F31610), [Arbiscan](https://sepolia.arbiscan.io/address/0x6960D44539cb600D780D2C08199CE13809F31610) |
| **SenderCreator** | `0xD7F2FAD4A34b555933E421b4EBF75191bC5E63D2` | [BaseScan](https://sepolia.basescan.org/address/0xD7F2FAD4A34b555933E421b4EBF75191bC5E63D2), [Arbiscan](https://sepolia.arbiscan.io/address/0xD7F2FAD4A34b555933E421b4EBF75191bC5E63D2) |
| **ECDSAValidator** | `0xeB9C81c64E093aB6a11Fe2dBd333B8576ee7cDDE` | [BaseScan](https://sepolia.basescan.org/address/0xeB9C81c64E093aB6a11Fe2dBd333B8576ee7cDDE), [Arbiscan](https://sepolia.arbiscan.io/address/0xeB9C81c64E093aB6a11Fe2dBd333B8576ee7cDDE) |
| **HashBasedValidator** | `0xB96Adb7541c5d0247A859348b565768595232Df8` | [BaseScan](https://sepolia.basescan.org/address/0xB96Adb7541c5d0247A859348b565768595232Df8), [Arbiscan](https://sepolia.arbiscan.io/address/0xB96Adb7541c5d0247A859348b565768595232Df8) |
| **BasicPaymaster** | `0x0f7a6FFdcb91a37bE61FE82a0915F9D9B066EBAD` | [BaseScan](https://sepolia.basescan.org/address/0x0f7a6FFdcb91a37bE61FE82a0915F9D9B066EBAD), [Arbiscan](https://sepolia.arbiscan.io/address/0x0f7a6FFdcb91a37bE61FE82a0915F9D9B066EBAD) |
| **QuantumSafeAccountFactory** | `0x4DC22AdFc2DCe434025218DEB14C88C01821C7a7` | [BaseScan](https://sepolia.basescan.org/address/0x4DC22AdFc2DCe434025218DEB14C88C01821C7a7), [Arbiscan](https://sepolia.arbiscan.io/address/0x4DC22AdFc2DCe434025218DEB14C88C01821C7a7) |
| **Reference smart account** | `0x86909dEFBfBcC34D6b85CF3d82d0B63418605F3b` | [BaseScan](https://sepolia.basescan.org/address/0x86909dEFBfBcC34D6b85CF3d82d0B63418605F3b), [Arbiscan](https://sepolia.arbiscan.io/address/0x86909dEFBfBcC34D6b85CF3d82d0B63418605F3b) |

The reference account is a sample deploy, not a connected user’s wallet.

Older accounts on previous EntryPoints stay on those contracts. The app shows **Move all funds** for those.

---

## Verified Live On-Chain Evidence

| Network | What ran | Tx |
| :--- | :--- | :--- |
| **Base Sepolia (84532)** | Post-Quantum Winternitz OTS UserOp (8,036 bytes calldata, 466,772 gas, Paymaster sponsored) | [0xf257eeb8…d75d](https://sepolia.basescan.org/tx/0xf257eeb85efe0cf87024f52a43cb70ae10b7b3aa8bf0505cc855efd4ba2ad75d) |
| **Arbitrum Sepolia (421614)** | ERC-4337 Paymaster-Sponsored UserOp (136,096 gas, ECDSA) | [0x8ec768bc…04b0](https://sepolia.arbiscan.io/tx/0x8ec768bc9b7030c3f65a6a94497bd7f19af6b512aec2a58e1b8018733fe104b0) |

---

## Testnet Prototype Limits

This is a **testnet demo**, not a production key-management product.

- Winternitz OTS seeds are **encrypted in the browser** with a passphrase (PBKDF2-SHA-256, AES-256-GCM). The encrypted JSON backup includes the used-key record. Restore merges that record; an older backup without it asks you to rotate/reseed before sending.
- Clearing site data, another browser, or another device cannot reconstruct those one-time keys. If the local seeds are gone, restore a backup or send from the origin where Winternitz OTS was turned on.
- Native token sent to a guessed (non-CREATE2) address cannot be spent with UserOps. Always deposit to the factory-predicted smart-account address.
- The paymaster only covers inner UserOp cost for allowlisted senders, while its EntryPoint deposit is high enough. Outer `handleOps` is always paid by the connected wallet.

---

## Roadmap (Coming Next)

Planned after Cohort 1. Not live in this build.

- **SLH-DSA / SPHINCS+** (FIPS 205) — stateless hash signatures for long-term / cold storage
- **ML-DSA** (FIPS 204, Dilithium) — lattice signatures when an EVM verifier is practical
- Per-account **paymaster counter resets / epoch windows** for mainnet
- One-click **DeFi** (swaps, staking, lending) from the smart account
- **AI transaction risk checker** before you sign
- **Spending limits** on the account
- **Social recovery**
- **Multi-signer treasury vaults**

---

## Local setup

**Prerequisites:** Node.js 18+, Foundry (`forge`, `cast`).

```bash
npm install
```

Create a root `.env` (do not commit it):

```env
VITE_WALLETCONNECT_PROJECT_ID=your_walletconnect_project_id
```

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

```bash
npm run build
npm run preview
```

---

## Tests

App (`npm test`): **102 passed**. Foundry (`forge test` in `contracts/`): **32 passed**.

```bash
npm test
npm run build
```

```bash
cd contracts
forge test -vv
```

Coverage includes CREATE2 deploy, ECDSA UserOps, Winternitz OTS UserOps, one-time leaf enforcement, Merkle batch usage, `rotateKey` reseed, ECDSA → Winternitz OTS switch, griefing on `validateSignature`, `nextKeyCommitment` binding, paymaster caps / allowlist, SenderCreator EntryPoint lock, `usedRoots` reuse rejection, and EntryPoint reentrancy.

Contract deploy keys belong in `contracts/.env` (gitignored). Template: `contracts/.env.example`.
