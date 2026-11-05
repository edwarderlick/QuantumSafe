# QuantumSafe — Post-Quantum Smart Account Wallet

QuantumSafe is a modular, post-quantum ERC-4337 Account Abstraction smart wallet built on **QMS Testnet** (`Chain ID: 19480`).

- **Live Production App**: [https://quantumsafe-wallet.vercel.app](https://quantumsafe-wallet.vercel.app)
- **GitHub Repository**: [https://github.com/edwarderlick/QuantumSafe](https://github.com/edwarderlick/QuantumSafe)
- **Automated Redeploy**: Because QMS Testnet undergoes scheduled resets (e.g. early December), `contracts/deploy.ps1` serves as the one-command redeployment and verification suite.

It allows users to hold and transact native assets on QMS with classical EVM wallets (MetaMask / WalletConnect) today, while providing the capability to hot-swap their signature verification engine to quantum-resistant hash-based cryptography (W-OTS+ Merkle Tree batches) with zero downtime.

---

## ⚡ Active Implementation Scope

To maintain absolute technical transparency:

| Cryptographic Module | Status | Algorithm Details | On-Chain Verification |
| :--- | :--- | :--- | :--- |
| **W-OTS+ (Merkle Batch)** | **Implemented & Live** | Winternitz One-Time Signatures ($w=16$, 67 hash chains) structured into a 16-leaf Merkle Tree (depth 4) over `keccak256`. | Verified in `HashBasedValidator.sol`. Enforces on-chain one-time key consumption to strictly prevent signature reuse. |
| **ECDSA (secp256k1)** | **Implemented & Live** | Classical EVM digital signature scheme (`ecrecover`). Compatible with MetaMask, WalletConnect, and standard hardware wallets. | Verified in `ECDSAValidator.sol`. |
| **ML-DSA (Dilithium)** | *Roadmap (FIPS 204)* | Module-Lattice-Based Digital Signature Standard. | Planned for future release when precompiles or optimized EVM verifiers are finalized. |
| **SLH-DSA (SPHINCS+)** | *Roadmap (FIPS 205)* | Stateless Hash-Based Digital Signature Standard. | Planned for future release for multi-use stateless post-quantum storage. |

---

## 🏗️ Architecture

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
                    │ (Sponsored Gas)  │     │(Modular Smart Wallet) │
                    └──────────────────┘     └───────────┬───────────┘
                                                         │
                                  Delegates Verification │
                                                         ▼
                                       ┌─────────────────┴─────────────────┐
                                       │                                   │
                                       ▼                                   ▼
                             ┌──────────────────┐                ┌──────────────────┐
                             │  ECDSAValidator  │                │HashBasedValidator│
                             │ (secp256k1/EVM)  │                │(W-OTS+ 16-Key MT)│
                             └──────────────────┘                └──────────────────┘
```

### Core Architecture Components
1. **Modular Smart Account (`QuantumSafeAccount.sol`)**:
   - Decouples validation from execution logic.
   - Holds account balances and dispatches transactions (`execute` / `executeBatch`).
   - Active validator can be switched at any time via a verified UserOperation (`setValidator`).
   - *Initialization Security*: Initialized atomically in a single transaction during CREATE2 deployment via `QuantumSafeAccountFactory.sol`.

2. **Hash-Based Validator (`HashBasedValidator.sol`)**:
   - Implements Winternitz OTS ($w=16$, 67 hash chains) with a 16-leaf Merkle tree (depth 4).
   - *Strict One-Time Enforcement*: Writes `usedLeaves[account][epoch][leafIndex] = true` on-chain. Replaying a used leaf reverts and fails UserOp verification.
   - *Caller Authorization (`msg.sender == account`)*: Only the smart account executing its validation phase can invoke `validateSignature`, preventing third-party leaf-burning griefing attacks.
   - *Mempool Hijacking Prevention*: When atomic rotation is used via `nextKeyCommitment`, it is cryptographically bound into the signed digest `keccak256(abi.encode(userOpHash, nextCommitment))`, preventing front-runners from hijacking roots.
   - *Key Reseed / Rotation*: Users can rotate their Merkle root commitment to a new batch of 16 keys at any time via `rotateKey()` or through `nextKeyCommitment`.
   - On-chain view method `getRemainingSignatures(account)` accurately reflects remaining unused keys.

3. **ECDSA Validator (`ECDSAValidator.sol`)**:
   - Manages owner addresses and validates standard 65-byte ECDSA signatures (supporting both raw hashes and EIP-191 personal sign).

4. **Gas Sponsorship Paymaster (`BasicPaymaster.sol`)**:
   - Subsidizes internal gas fee accounting for smart account transactions on the EntryPoint.
   - *Direct Relay Notice*: In the absence of an external third-party bundler service on QMS Testnet, the browser directly submits `handleOps` via direct relay; MetaMask pays outer execution gas while the Paymaster contract handles inner execution fee accounting.

5. **Custom EntryPoint (`EntryPoint.sol`)**:
   - Lightweight custom ERC-4337 EntryPoint tailored for QMS Testnet.
   - Handles account deployment, paymaster validation, account signature verification, and gas settlement.
   - *Note*: This is a custom lightweight implementation, not the canonical ERC-4337 v0.6/v0.7 contract; standard commercial bundlers should use the provided testnet scripts.

6. **Key Security & Testnet Notice**:
   - *Key Storage*: In this testnet prototype, W-OTS+ private seeds are stored in local browser storage for rapid developer experimentation. Production deployments would secure seeds within hardware enclaves (e.g. WebAuthn / Secure Enclave) or derive them from salted passphrases.
   - *Post-Quantum Ready*: Accounts initialize with classical ECDSA for frictionless Web3 wallet onboarding and hot-swap to post-quantum W-OTS+ validation on demand.

---

## 💻 Tech Stack & Frontend

- **Framework**: Vite + React 18
- **Styling**: Tailwind CSS with an industrial brutalist aesthetic (monochrome black/white with high-voltage electric yellow `#DEED00` accents)
- **Web3 Integration**: Wagmi v2, Viem, and WalletConnect
- **Contracts**: Solidity `^0.8.24`, Foundry (Forge / Cast)
- **Target Network**: QMS Testnet (`Chain ID: 19480`, RPC: `https://rpc.testnet.qms.finance`)

---

## 🛠️ Getting Started Locally

### Prerequisites
- Node.js 18+
- Foundry (`forge`, `cast`)

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment
Create `.env` in the root:
```env
VITE_WALLETCONNECT_PROJECT_ID=82a3e381618373fba2f6e309f96ff6ed
```

### 3. Run Development Server
```bash
npm run dev
```
Open `http://localhost:3000` in your browser.

---

## 🧪 Smart Contract Testing (Foundry)

The contract suite includes comprehensive test cases verifying CREATE2 deployment, ECDSA validation, W-OTS+ validation, on-chain one-time leaf consumption enforcement, key reseeding, and validator hot-swapping:

```bash
cd contracts
forge test -vv
```

All 10 test suites pass:
- `test_AccountDeployment()`: Deterministic CREATE2 deployment and validator assignment.
- `test_UserOpWithECDSAValidator()`: End-to-end sponsored execution with secp256k1 signature.
- `test_UserOpWithHashBasedValidator()`: End-to-end sponsored execution with W-OTS+ signature.
- `test_HashBasedOneTimeEnforcement_ReplayFails()`: Strictly asserts that replaying a consumed W-OTS+ key fails verification.
- `test_HashBasedMerkleTreeBatch()`: 16-leaf Merkle tree verification, leaf consumption, counter decrement, and second-leaf usage.
- `test_HashBasedKeyReseed()`: Epoch advancement and key batch rotation.
- `test_SwitchValidator()`: Live validator switching from ECDSA to Hash-Based PQ validator via UserOp.
- `test_Attack_DirectCallGriefingFails()`: Verifies that direct third-party invocation of `validateSignature` to burn leaves reverts.
- `test_Attack_TamperedNextCommitmentFails()`: Verifies that mempool root hijacking via tampered `nextKeyCommitment` fails verification.
- `test_AtomicKeyRotation_SucceedsWithSignedCommitment()`: Verifies valid atomic root rotation with cryptographically bound commitment.

---

## 🌐 QMS Testnet Live Deployment

- **RPC URL**: `https://rpc.testnet.qms.finance`
- **Chain ID**: `19480`
- **Block Explorer**: [https://testnet.qmsscan.io](https://testnet.qmsscan.io)
- **Faucet**: [https://faucet.testnet.qms.finance](https://faucet.testnet.qms.finance)

### Verified Deployed Contracts

| Contract | Address | Explorer Link |
| :--- | :--- | :--- |
| **`EntryPoint`** | `0x238fcCE01e9dC3279C0b0868fCfb2cA3e1Ed2152` | [View on QMSSCAN](https://testnet.qmsscan.io/address/0x238fcCE01e9dC3279C0b0868fCfb2cA3e1Ed2152) |
| **`ECDSAValidator`** | `0x932Dc77d98010cef34eAA1d3C2A222047E6A1E65` | [View on QMSSCAN](https://testnet.qmsscan.io/address/0x932Dc77d98010cef34eAA1d3C2A222047E6A1E65) |
| **`HashBasedValidator` (PQ)** | `0x454ad7dc725C645A6F1b78059B5335b6Fe5c42Ba` | [View on QMSSCAN](https://testnet.qmsscan.io/address/0x454ad7dc725C645A6F1b78059B5335b6Fe5c42Ba) |
| **`BasicPaymaster`** | `0xE97408a04D91cc9502D79577b6113c384f9AE606` | [View on QMSSCAN](https://testnet.qmsscan.io/address/0xE97408a04D91cc9502D79577b6113c384f9AE606) |
| **`QuantumSafeAccountFactory`** | `0x95c9666200751695fDa00db6D41e22565464244C` | [View on QMSSCAN](https://testnet.qmsscan.io/address/0x95c9666200751695fDa00db6D41e22565464244C) |
| **Reference Smart Account** | `0xd43Fb85A98F88F805affe27f31330FF5B0E6A6b4` | [View on QMSSCAN](https://testnet.qmsscan.io/address/0xd43Fb85A98F88F805affe27f31330FF5B0E6A6b4) |

### Sample Broadcast Transactions
- **EntryPoint Deploy**: [`0xcf7dc2e0eac9b1acaebe36b5345b03f98c17cd35666490fbf460335bc16a767b`](https://testnet.qmsscan.io/tx/0xcf7dc2e0eac9b1acaebe36b5345b03f98c17cd35666490fbf460335bc16a767b)
- **HashBasedValidator Deploy**: [`0xec2fccc878722dc1723edeeab7ab9424a2a1386e1801b96d7054f192483fb455`](https://testnet.qmsscan.io/tx/0xec2fccc878722dc1723edeeab7ab9424a2a1386e1801b96d7054f192483fb455)
- **Live Sponsored PQ UserOp**: [`0x522e62dae1f545eacac8328a11c9cee60fa71743c4d4e3e8ce898351d94fa84c`](https://testnet.qmsscan.io/tx/0x522e62dae1f545eacac8328a11c9cee60fa71743c4d4e3e8ce898351d94fa84c) (Mined in Block #281943)
