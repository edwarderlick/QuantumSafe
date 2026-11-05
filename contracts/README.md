# QuantumSafe Smart Account System (ERC-4337 on QMS Testnet)

Modular ERC-4337 Account Abstraction smart contract suite featuring post-quantum hash-based validation (W-OTS+ Merkle Tree batching), classical ECDSA validation, and gas sponsorship paymaster on **QMS Testnet** (`Chain ID: 19480`).

---

## 🏗️ Architecture & Security Model

```
┌─────────────────────────────────────────────────────────────────┐
│                       ERC-4337 EntryPoint                       │
│                   (Coordinates UserOperations)                  │
└───────────────┬─────────────────────────────────┬───────────────┘
                │                                 │
                ▼ (validatePaymasterUserOp)       ▼ (validateUserOp)
      ┌──────────────────┐              ┌───────────────────────────┐
      │  BasicPaymaster  │              │    QuantumSafeAccount     │
      │ (Sponsored Gas)  │              │   (Modular Smart Wallet)  │
      └──────────────────┘              └─────────────┬─────────────┘
                                                      │
                       Delegates Signature Validation │
                                                      ▼
                       ┌──────────────────────────────┴──────────────────────────────┐
                       │                                                             │
                       ▼                                                             ▼
              ┌──────────────────┐                                          ┌──────────────────┐
              │  ECDSAValidator  │                                          │HashBasedValidator│
              │  (secp256k1/EVM) │                                          │(W-OTS+ 16-Key MT)│
              └──────────────────┘                                          └──────────────────┘
```

### Security Considerations & Technical Notes
1. **Custom EntryPoint**: `EntryPoint.sol` is a custom lightweight ERC-4337 EntryPoint implementation optimized for QMS Testnet. It is not the canonical ERC-4337 v0.6/v0.7 contract, and standard commercial bundlers will not operate against it directly without configuration.
2. **Account Initialization Security**: `QuantumSafeAccount.initialize` can only be invoked once. In production, accounts are deployed and initialized atomically in a single transaction via `QuantumSafeAccountFactory.createAccount` using `CREATE2`, preventing front-running.
3. **One-Time Key Reuse Protection**: `HashBasedValidator` tracks consumed OTS leaves in contract storage (`usedLeaves[account][epoch][leafIndex]`). Attempting to submit a second signature with an expended leaf will fail validation on-chain, preventing Winternitz key-leakage attacks.
4. **Caller Authorization (`msg.sender == account`)**: In `HashBasedValidator`, `validateSignature` strictly requires `msg.sender == account`. Third parties cannot call `validateSignature` directly on the validator to grief accounts by burning OTS leaves.
5. **Mempool Hijacking Prevention (`nextKeyCommitment` Cryptographic Binding)**: When atomic root rotation is used via `nextKeyCommitment`, the signature digest verified on-chain is `keccak256(abi.encode(userOpHash, nextCommitment))`. An attacker in the mempool cannot alter or inject an evil root without invalidating the W-OTS+ signature.
6. **EIP-1271 Staticcall Behavior**: `QuantumSafeAccount.isValidSignature` invokes validators via `staticcall`. Because post-quantum one-time signatures require state mutation to prevent key reuse, read-only staticcalls will safely return `0xffffffff`. Single-use post-quantum signatures must be verified through stateful UserOperations.

---

## ⚡ Active Implementation Scope

| Cryptographic Scheme | Status | Details |
| :--- | :--- | :--- |
| **W-OTS+ (Merkle Tree Batch)** | **Implemented & Live** | Winternitz One-Time Signatures ($w=16$, 67 hash chains) arranged in a 16-leaf Merkle Tree (depth 4) over `keccak256`. Enforces on-chain one-time leaf consumption. |
| **ECDSA (secp256k1)** | **Implemented & Live** | Classical EVM digital signature scheme (`ecrecover`). Compatible with MetaMask and WalletConnect. |
| **ML-DSA (Dilithium)** | *Roadmap (FIPS 204)* | Module-Lattice-Based Digital Signature Standard. |
| **SLH-DSA (SPHINCS+)** | *Roadmap (FIPS 205)* | Stateless Hash-Based Digital Signature Standard. |

---

## 🧪 Testing with Foundry

The test suite thoroughly verifies:
1. Deterministic CREATE2 account deployment
2. ECDSA signature validation and UserOp execution
3. Post-Quantum WOTS+ signature validation and UserOp execution
4. Strict on-chain one-time leaf consumption enforcement (replaying a consumed leaf fails)
5. 16-leaf Merkle tree batch verification and remaining signature counter tracking
6. Key batch reseeding and epoch rotation
7. Real-time validator switching on an active account
8. Gas sponsorship via `BasicPaymaster`

Run tests:
```bash
forge test -vv
```

---

## 🚀 Deployment to QMS Testnet

### 1. Fund the Deployer Address
Configure `contracts/.env` (use `contracts/.env.example` as a template):
```env
DEPLOYER_PRIVATE_KEY=0xYOUR_TESTNET_PRIVATE_KEY
QMS_RPC_URL=https://rpc.testnet.qms.finance
CHAIN_ID=19480
EXPLORER_URL=https://testnet.qmsscan.io
```

Ensure the deployer account has at least 0.05 QMS for gas and the paymaster deposit from [https://faucet.testnet.qms.finance/](https://faucet.testnet.qms.finance/).

### 2. Broadcast Deployment
```powershell
.\deploy.ps1
```

All deployed addresses are logged and exported to `deployed_addresses.json`.
