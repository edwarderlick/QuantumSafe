# Quantum Safe — Post-Quantum Ready Smart Account Wallet

Modular ERC-4337 account-abstraction wallet on **QMS Testnet** (`19480`), **Base Sepolia** (`84532`), and **Arbitrum Sepolia** (`421614`). Create a smart account with your existing wallet (MetaMask / WalletConnect), send native tokens, then hot-swap the on-chain validator from classical ECDSA to hash-based **W-OTS+** at the **same CREATE2 address** on that chain.

- **Live demo**: [https://quantumsafe-wallet.vercel.app](https://quantumsafe-wallet.vercel.app)
- **GitHub**: [https://github.com/edwarderlick/QuantumSafe](https://github.com/edwarderlick/QuantumSafe)

QMS Testnet can reset. After a reset, redeploy with `contracts/deploy.ps1` and keep `src/contracts/addresses.js` in sync with `contracts/deployed_addresses.json`.

---

## Active cryptography

| Module | Status | Details |
| :--- | :--- | :--- |
| **ECDSA (secp256k1)** | **Live** | Default at CREATE2 deploy (`Post-Quantum Ready / ECDSA Active`). MetaMask, WalletConnect, hardware wallets. `ECDSAValidator.sol`. |
| **W-OTS+ (Merkle batch)** | **Live** | Winternitz OTS ($w=16$, 67 keccak256 chains) in a 16-leaf Merkle tree (depth 4). One-time leaf burn on-chain. `HashBasedValidator.sol`. |
| **ML-DSA (Dilithium)** | Roadmap (FIPS 204) | See [Roadmap (Coming Next)](#roadmap-coming-next). |
| **SLH-DSA (SPHINCS+)** | Roadmap (FIPS 205) | See [Roadmap (Coming Next)](#roadmap-coming-next). |

---

## Live user flow

1. **Connect wallet** — injected browser wallet or WalletConnect. Switch to QMS Testnet (`19480`), Base Sepolia (`84532`), or Arbitrum Sepolia (`421614`).
2. **Create smart account** — `QuantumSafeAccountFactory.createAccount` deploys a CREATE2 `QuantumSafeAccount` with **ECDSA** as the initial validator (`Post-Quantum Ready / ECDSA Active`). Your wallet pays this factory transaction. The counterfactual address is fixed before deploy.
3. **Fund** — send native QMS to the smart-account address (not the EOA).
4. **Send QMS** — ERC-4337 UserOperation: `execute(recipient, amount, "")`. Recipients are validated as 20-byte EVM addresses (`viem` `isAddress` + checksum `getAddress`). Success requires a mined `UserOperationEvent` with `args.success == true`. A receipt without that event, or with `success == false`, is a failed UserOp.
5. **Hot-swap validator** — `setValidator` UserOp switches ECDSA ↔ hash-based W-OTS+ **without changing the smart-account address**. After the switch the dashboard reads `Post-Quantum W-OTS+ Active`.
6. **Key batches & reseed** — each W-OTS+ batch has **16 one-time signatures**. Remaining count is `HashBasedValidator.getRemainingSignatures`. Rotation is `account.execute(HashBasedValidator.rotateKey(newRoot))`, which increments the on-chain epoch. Do not re-init via `setValidator` to reseed (that would reset epoch and keep burned leaves).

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
                             │ (secp256k1/EVM)  │                │(W-OTS+ 16-Key MT)│
                             └──────────────────┘                └──────────────────┘
```

1. **`QuantumSafeAccount.sol`** — modular account. Validation is delegated to `activeValidator`. `setValidator` hot-swaps modules. Initialized atomically in the factory CREATE2 tx.
2. **`HashBasedValidator.sol`** — W-OTS+ ($w=16$). `usedLeaves[account][epoch][leafIndex]` enforces one-time use. `validateSignature` requires `msg.sender == account`. `rotateKey` advances epoch. `getRemainingSignatures` is the on-chain remaining count.
3. **`ECDSAValidator.sol`** — 65-byte secp256k1, raw digest and EIP-191 `personal_sign`.
4. **`BasicPaymaster.sol`** — sponsors inner UserOp maxCost from its EntryPoint deposit.
5. **`EntryPoint.sol`** — custom lightweight ERC-4337 coordinator for QMS Testnet (not canonical v0.6/v0.7). Direct `handleOps` from the wallet.
6. **`QuantumSafeAccountFactory.sol`** — CREATE2. Salt is `keccak256(validator, keccak256(initData), salt)`. ECDSA init data is the owner address, so the predicted address stays stable when you later switch to W-OTS+.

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

There is no bridge. Accounts, balances, and W-OTS+ batches are per chain.

---

## QMS Testnet deployment

- **RPC**: `https://rpc.testnet.qms.finance`
- **Chain ID**: `19480`
- **Explorer**: [https://testnet.qmsscan.io](https://testnet.qmsscan.io)
- **Faucet**: [https://faucet.testnet.qms.finance](https://faucet.testnet.qms.finance)

Addresses match `src/contracts/addresses.js` and `contracts/deployed_addresses.json`:

| Contract | Address | Explorer |
| :--- | :--- | :--- |
| **EntryPoint** | `0x238fcCE01e9dC3279C0b0868fCfb2cA3e1Ed2152` | [qmsscan](https://testnet.qmsscan.io/address/0x238fcCE01e9dC3279C0b0868fCfb2cA3e1Ed2152) |
| **ECDSAValidator** | `0x932Dc77d98010cef34eAA1d3C2A222047E6A1E65` | [qmsscan](https://testnet.qmsscan.io/address/0x932Dc77d98010cef34eAA1d3C2A222047E6A1E65) |
| **HashBasedValidator** | `0x454ad7dc725C645A6F1b78059B5335b6Fe5c42Ba` | [qmsscan](https://testnet.qmsscan.io/address/0x454ad7dc725C645A6F1b78059B5335b6Fe5c42Ba) |
| **BasicPaymaster** | `0xE97408a04D91cc9502D79577b6113c384f9AE606` | [qmsscan](https://testnet.qmsscan.io/address/0xE97408a04D91cc9502D79577b6113c384f9AE606) |
| **QuantumSafeAccountFactory** | `0x95c9666200751695fDa00db6D41e22565464244C` | [qmsscan](https://testnet.qmsscan.io/address/0x95c9666200751695fDa00db6D41e22565464244C) |
| **Reference smart account** | `0xd43Fb85A98F88F805affe27f31330FF5B0E6A6b4` | [qmsscan](https://testnet.qmsscan.io/address/0xd43Fb85A98F88F805affe27f31330FF5B0E6A6b4) |

These six addresses are the same on Base Sepolia and Arbitrum Sepolia. The reference account is a sample deploy, not a connected user’s wallet. Explorer links for those chains: [BaseScan](https://sepolia.basescan.org/address/0x238fcCE01e9dC3279C0b0868fCfb2cA3e1Ed2152), [Arbiscan](https://sepolia.arbiscan.io/address/0x238fcCE01e9dC3279C0b0868fCfb2cA3e1Ed2152).

Sample QMS txs: [EntryPoint deploy](https://testnet.qmsscan.io/tx/0xcf7dc2e0eac9b1acaebe36b5345b03f98c17cd35666490fbf460335bc16a767b), [HashBasedValidator deploy](https://testnet.qmsscan.io/tx/0xec2fccc878722dc1723edeeab7ab9424a2a1386e1801b96d7054f192483fb455), [PQ UserOp](https://testnet.qmsscan.io/tx/0x522e62dae1f545eacac8328a11c9cee60fa71743c4d4e3e8ce898351d94fa84c).

---

## Verified Live On-Chain Evidence

| Network | What ran | Tx |
| :--- | :--- | :--- |
| **Base Sepolia (84532)** | Post-Quantum W-OTS+ UserOp (8,036 bytes calldata, 466,772 gas, Paymaster sponsored) | [0xf257eeb8…d75d](https://sepolia.basescan.org/tx/0xf257eeb85efe0cf87024f52a43cb70ae10b7b3aa8bf0505cc855efd4ba2ad75d) |
| **Arbitrum Sepolia (421614)** | ERC-4337 Paymaster-Sponsored UserOp (136,096 gas, ECDSA) | [0x8ec768bc…04b0](https://sepolia.arbiscan.io/tx/0x8ec768bc9b7030c3f65a6a94497bd7f19af6b512aec2a58e1b8018733fe104b0) |

---

## Testnet Prototype Limits

This is a **testnet demo**, not a production key-management product.

- W-OTS+ private seeds live in **browser `localStorage`** so reviewers can try the flow. Production would use a hardware enclave (WebAuthn / Secure Enclave) or a salted passphrase.
- Clearing site data, another browser, or another device cannot reconstruct those one-time keys. If the local seeds are gone, W-OTS+ UserOps cannot be signed.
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

Coverage includes CREATE2 deploy, ECDSA UserOps, W-OTS+ UserOps, one-time leaf enforcement, Merkle batch usage, `rotateKey` reseed, ECDSA → W-OTS+ switch, griefing on `validateSignature`, and `nextKeyCommitment` binding.

Contract deploy keys belong in `contracts/.env` (gitignored). Template: `contracts/.env.example`.
