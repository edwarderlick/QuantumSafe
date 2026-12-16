# Quantum Safe — Post-Quantum Ready Smart Account Wallet

Modular ERC-4337 account-abstraction wallet on **QMS Testnet** (`19480`), **Base Sepolia** (`84532`), and **Arbitrum Sepolia** (`421614`). Create a smart account with your existing wallet (MetaMask / WalletConnect), send native tokens, then hot-swap the on-chain validator from classical ECDSA to hash-based **Winternitz OTS** at the **same CREATE2 address** on that chain.

- **Live demo**: [https://quantumsafe-wallet.vercel.app](https://quantumsafe-wallet.vercel.app)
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

1. **Connect wallet** — injected browser wallet or WalletConnect. Switch to QMS Testnet (`19480`), Base Sepolia (`84532`), or Arbitrum Sepolia (`421614`).
2. **Create smart account** — `QuantumSafeAccountFactory.createAccount` deploys a CREATE2 `QuantumSafeAccount` with **ECDSA** as the initial validator (`Post-Quantum Ready / ECDSA Active`). Your wallet pays this factory transaction. The counterfactual address is fixed before deploy.
3. **Fund** — send native QMS to the smart-account address (not the EOA).
4. **Send QMS** — ERC-4337 UserOperation: `execute(recipient, amount, "")`. Recipients are validated as 20-byte EVM addresses (`viem` `isAddress` + checksum `getAddress`). Success requires a mined `UserOperationEvent` with `args.success == true`. A receipt without that event, or with `success == false`, is a failed UserOp.
5. **Hot-swap validator** — `setValidator` UserOp switches ECDSA ↔ hash-based Winternitz OTS **without changing the smart-account address**. After the switch the dashboard reads `Post-Quantum Winternitz OTS Active`.
6. **Key batches & reseed** — each Winternitz OTS batch has **16 one-time signatures**. Remaining count is `HashBasedValidator.getRemainingSignatures`. Rotation is `account.execute(HashBasedValidator.rotateKey(newRoot))`, which increments the on-chain epoch. Do not re-init via `setValidator` to reseed (that would reset epoch and keep burned leaves).

---

## Direct-relay gas (not $0)

There is no third-party bundler on QMS Testnet. The connected wallet **broadcasts `EntryPoint.handleOps` itself**.

| Fee | Who pays |
| :--- | :--- |
| **Outer `handleOps` gas** | Your wallet (MetaMask / WalletConnect). You need a small QMS balance on the EOA. |
| **Inner UserOp execution** | `BasicPaymaster`, from its deposit on the EntryPoint (`balanceOf(paymaster)`). |
| **Account create** | Your wallet, via `createAccount`. Not paymaster-sponsored. |

Do not describe this as “100% sponsored” or “$0.00 gas”. Faucet: [https://faucet.testnet.qms.finance](https://faucet.testnet.qms.finance).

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
2. **`HashBasedValidator.sol`** — Winternitz OTS ($w=16$). `usedLeaves[account][epoch][leafIndex]` enforces one-time use. `validateSignature` requires `msg.sender == account`. `rotateKey` advances epoch. `getRemainingSignatures` is the on-chain remaining count.
3. **`ECDSAValidator.sol`** — 65-byte secp256k1, raw digest and EIP-191 `personal_sign`.
4. **`BasicPaymaster.sol`** — sponsors inner UserOp maxCost from its EntryPoint deposit.
5. **`EntryPoint.sol`** — custom lightweight ERC-4337 coordinator for QMS Testnet (not canonical v0.6/v0.7). Direct `handleOps` from the wallet.
6. **`QuantumSafeAccountFactory.sol`** — CREATE2. Salt is `keccak256(validator, keccak256(initData), salt)`. ECDSA init data is the owner address, so the predicted address stays stable when you later switch to Winternitz OTS.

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

The six core contracts are **deployed to the same deterministic addresses across all 3 chains**.

| Network | Chain ID | Native | RPC | Explorer | Faucet |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **QMS Testnet** (primary) | `19480` | QMS | `https://rpc.testnet.qms.finance` | [testnet.qmsscan.io](https://testnet.qmsscan.io) | [faucet.testnet.qms.finance](https://faucet.testnet.qms.finance) |
| **Base Sepolia** | `84532` | ETH | `https://sepolia.base.org` | [sepolia.basescan.org](https://sepolia.basescan.org) | [Alchemy](https://www.alchemy.com/faucets/base-sepolia) |
| **Arbitrum Sepolia** | `421614` | ETH | `https://sepolia-rollup.arbitrum.io/rpc` | [sepolia.arbiscan.io](https://sepolia.arbiscan.io) | [Alchemy](https://www.alchemy.com/faucets/arbitrum-sepolia) |

There is no bridge. Accounts, balances, and Winternitz OTS batches are per chain.

---

## QMS Testnet deployment

- **RPC**: `https://rpc.testnet.qms.finance`
- **Chain ID**: `19480`
- **Explorer**: [https://testnet.qmsscan.io](https://testnet.qmsscan.io)
- **Faucet**: [https://faucet.testnet.qms.finance](https://faucet.testnet.qms.finance)

Addresses match `src/contracts/addresses.js` and `contracts/deployed_addresses.json` (Finding 5 last-key fix and EIP-1271). Older accounts can use **Move all funds**.

| Contract | Address | Explorer |
| :--- | :--- | :--- |
| **EntryPoint** | `0x27a510a274A7D2ede2A11a6929b60A406d7f326D` | [qmsscan](https://testnet.qmsscan.io/address/0x27a510a274A7D2ede2A11a6929b60A406d7f326D) |
| **SenderCreator** | `0x9a988b128b7AC2Ed9E9160976cCE2894BB60Dd06` | [qmsscan](https://testnet.qmsscan.io/address/0x9a988b128b7AC2Ed9E9160976cCE2894BB60Dd06) |
| **ECDSAValidator** | `0xFD75F719e7d8C7fC3ACc4a54E6d9F10453Dc89b2` | [qmsscan](https://testnet.qmsscan.io/address/0xFD75F719e7d8C7fC3ACc4a54E6d9F10453Dc89b2) |
| **HashBasedValidator** | `0x23b23B34BabD152FB4af9e4e83ebD1Bbc62B02E5` | [qmsscan](https://testnet.qmsscan.io/address/0x23b23B34BabD152FB4af9e4e83ebD1Bbc62B02E5) |
| **BasicPaymaster** | `0x6960D44539cb600D780D2C08199CE13809F31610` | [qmsscan](https://testnet.qmsscan.io/address/0x6960D44539cb600D780D2C08199CE13809F31610) |
| **QuantumSafeAccountFactory** | `0xBB92204312007d08A1568Ed67AfB877034e9023A` | [qmsscan](https://testnet.qmsscan.io/address/0xBB92204312007d08A1568Ed67AfB877034e9023A) |
| **Reference smart account** | `0x7516e71Ab06084D4e21c76458C4486134738ffe5` | [qmsscan](https://testnet.qmsscan.io/address/0x7516e71Ab06084D4e21c76458C4486134738ffe5) |

Base Sepolia and Arbitrum Sepolia share a different set (same CREATE2 on those two L2s). See `contracts/deployed_addresses_base_sepolia.json` and `contracts/deployed_addresses_arbitrum_sepolia.json`.

| Contract | Address |
| :--- | :--- |
| **EntryPoint** | `0x6a0DaD332E9d847D6742550B3fb11903770EeA5e` ([BaseScan](https://sepolia.basescan.org/address/0x6a0DaD332E9d847D6742550B3fb11903770EeA5e), [Arbiscan](https://sepolia.arbiscan.io/address/0x6a0DaD332E9d847D6742550B3fb11903770EeA5e)) |
| **SenderCreator** | `0x860e511e7E5E68bbFf34B03b0354D62E67F31809` |
| **ECDSAValidator** | `0x41B471c63206047876C168Ae902E202a998De683` |
| **HashBasedValidator** | `0xf5b94636Bd2C8A5A5c035555cEEf7724A8319D22` |
| **BasicPaymaster** | `0xFD75F719e7d8C7fC3ACc4a54E6d9F10453Dc89b2` |
| **QuantumSafeAccountFactory** | `0x27a510a274A7D2ede2A11a6929b60A406d7f326D` |
| **Reference smart account** | `0xE11f6aB6e00ab27fDd8FdeD9E7c730e914503037` |

The reference account is a sample deploy, not a connected user’s wallet.

Older accounts on previous EntryPoints stay on those contracts. The app shows **Move all funds** for those.

Sample QMS txs: [EntryPoint deploy](https://testnet.qmsscan.io/tx/0xcf7dc2e0eac9b1acaebe36b5345b03f98c17cd35666490fbf460335bc16a767b), [HashBasedValidator deploy](https://testnet.qmsscan.io/tx/0xec2fccc878722dc1723edeeab7ab9424a2a1386e1801b96d7054f192483fb455), [PQ UserOp](https://testnet.qmsscan.io/tx/0x522e62dae1f545eacac8328a11c9cee60fa71743c4d4e3e8ce898351d94fa84c).

---

## Verified Live On-Chain Evidence

| Network | What ran | Tx |
| :--- | :--- | :--- |
| **Base Sepolia (84532)** | Post-Quantum Winternitz OTS UserOp (8,036 bytes calldata, 466,772 gas, Paymaster sponsored) | [0xf257eeb8…d75d](https://sepolia.basescan.org/tx/0xf257eeb85efe0cf87024f52a43cb70ae10b7b3aa8bf0505cc855efd4ba2ad75d) |
| **Arbitrum Sepolia (421614)** | ERC-4337 Paymaster-Sponsored UserOp (136,096 gas, ECDSA) | [0x8ec768bc…04b0](https://sepolia.arbiscan.io/tx/0x8ec768bc9b7030c3f65a6a94497bd7f19af6b512aec2a58e1b8018733fe104b0) |

---

## Testnet Prototype Limits

This is a **testnet demo**, not a production key-management product.

- Winternitz OTS seeds are **encrypted in the browser** with a passphrase (PBKDF2-SHA-256, AES-256-GCM). The app offers an encrypted backup.
- Clearing site data, another browser, or another device cannot reconstruct those one-time keys. If the local seeds are gone, Winternitz OTS UserOps cannot be signed.
- QMS sent to a guessed (non-CREATE2) address cannot be spent with UserOps. Always deposit to the factory-predicted smart-account address.
- The paymaster only covers inner UserOp cost while its EntryPoint deposit is high enough. Outer `handleOps` is always paid by the connected wallet.

---

## Roadmap (Coming Next)

Planned after Cohort 1. Not live in this build.

- **SLH-DSA / SPHINCS+** (FIPS 205) — stateless hash signatures for long-term / cold storage
- **ML-DSA** (FIPS 204, Dilithium) — lattice signatures when an EVM verifier is practical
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

## Contract tests (Foundry)

```bash
cd contracts
forge test -vv
```

Coverage includes CREATE2 deploy, ECDSA UserOps, Winternitz OTS UserOps, one-time leaf enforcement, Merkle batch usage, `rotateKey` reseed, ECDSA → Winternitz OTS switch, griefing on `validateSignature`, and `nextKeyCommitment` binding.

Contract deploy keys belong in `contracts/.env` (gitignored). Template: `contracts/.env.example`.
