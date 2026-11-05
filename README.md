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
   - Subsidizes gas fees for smart account transactions, enabling gas-free UserOperations for end users.

5. **Custom EntryPoint (`EntryPoint.sol`)**:
   - Lightweight custom ERC-4337 EntryPoint tailored for QMS Testnet.
   - Handles account deployment, paymaster validation, account signature verification, and gas settlement.
   - *Note*: This is a custom lightweight implementation, not the canonical ERC-4337 v0.6/v0.7 contract; standard commercial bundlers should use the provided testnet scripts.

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

## 🌐 QMS Testnet Details
- **RPC URL**: `https://rpc.testnet.qms.finance`
- **Chain ID**: `19480`
- **Block Explorer**: [https://testnet.qmsscan.io](https://testnet.qmsscan.io)
- **Faucet**: [https://faucet.testnet.qms.finance](https://faucet.testnet.qms.finance)
