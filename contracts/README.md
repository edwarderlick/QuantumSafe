# QuantumSafe Smart Account System (ERC-4337 on QMS Testnet)

Modular ERC-4337 Account Abstraction smart contract suite featuring post-quantum hash-based validation (Winternitz OTS Merkle Tree batching), classical ECDSA validation, and gas sponsorship paymaster on **QMS Testnet** (`Chain ID: 19480`).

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
              │  (secp256k1/EVM) │                                          │(Winternitz OTS 16-Key MT)│
              └──────────────────┘                                          └──────────────────┘
```

### Security Considerations & Technical Notes
1. **Custom EntryPoint**: `EntryPoint.sol` is a custom lightweight ERC-4337 EntryPoint implementation optimized for QMS Testnet. It is not the canonical ERC-4337 v0.6/v0.7 contract, and standard commercial bundlers will not operate against it directly without configuration.
2. **Account Initialization Security**: `QuantumSafeAccount.initialize` can only be invoked once. In production, accounts are deployed and initialized atomically in a single transaction via `QuantumSafeAccountFactory.createAccount` using `CREATE2`, preventing front-running.
3. **One-Time Key Reuse Protection**: `HashBasedValidator` tracks consumed OTS leaves in contract storage (`usedLeaves[account][epoch][leafIndex]`). Attempting to submit a second signature with an expended leaf will fail validation on-chain, preventing Winternitz key-leakage attacks.
4. **Caller Authorization (`msg.sender == account`)**: In `HashBasedValidator`, `validateSignature` strictly requires `msg.sender == account`. Third parties cannot call `validateSignature` directly on the validator to grief accounts by burning OTS leaves.
5. **Mempool Hijacking Prevention (`nextKeyCommitment` Cryptographic Binding)**: When atomic root rotation is used via `nextKeyCommitment`, the signature digest verified on-chain is `keccak256(abi.encode(userOpHash, nextCommitment))`. An attacker in the mempool cannot alter or inject an evil root without invalidating the Winternitz OTS signature.
6. **EIP-1271**: `QuantumSafeAccount.isValidSignature` uses `staticcall` on `checkSignature`, a view function that verifies a Winternitz signature without writing `usedLeaves`. A valid signature returns the ERC-1271 magic `0x1626ba7e`. Consuming a one-time leaf still happens only in `validateSignature` during a UserOp.

---

## ⚡ Active Implementation Scope

| Cryptographic Scheme | Status | Details |
| :--- | :--- | :--- |
| **Winternitz OTS (Merkle Tree Batch)** | **Implemented & Live** | Winternitz One-Time Signatures ($w=16$, 67 hash chains) arranged in a 16-leaf Merkle Tree (depth 4) over `keccak256`. Enforces on-chain one-time leaf consumption. |
| **ECDSA (secp256k1)** | **Implemented & Live** | Classical EVM digital signature scheme (`ecrecover`). Compatible with MetaMask and WalletConnect. |
| **ML-DSA (Dilithium)** | *Roadmap (FIPS 204)* | Module-Lattice-Based Digital Signature Standard. |
| **SLH-DSA (SPHINCS+)** | *Roadmap (FIPS 205)* | Stateless Hash-Based Digital Signature Standard. |

---

## 🧪 Testing with Foundry

The test suite thoroughly verifies:
1. Deterministic CREATE2 account deployment
2. ECDSA signature validation and UserOp execution
3. Post-Quantum Winternitz OTS signature validation and UserOp execution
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

---

## 🌐 Live Deployed Addresses on QMS Testnet

This deploy includes the Finding 5 last-key fix and the EIP-1271 fix. Older accounts can use **Move all funds**.

| Contract | Address | Explorer Link |
| :--- | :--- | :--- |
| **`EntryPoint`** | `0x27a510a274A7D2ede2A11a6929b60A406d7f326D` | [View on QMSSCAN](https://testnet.qmsscan.io/address/0x27a510a274A7D2ede2A11a6929b60A406d7f326D) |
| **`SenderCreator`** | `0x9a988b128b7AC2Ed9E9160976cCE2894BB60Dd06` | [View on QMSSCAN](https://testnet.qmsscan.io/address/0x9a988b128b7AC2Ed9E9160976cCE2894BB60Dd06) |
| **`ECDSAValidator`** | `0xFD75F719e7d8C7fC3ACc4a54E6d9F10453Dc89b2` | [View on QMSSCAN](https://testnet.qmsscan.io/address/0xFD75F719e7d8C7fC3ACc4a54E6d9F10453Dc89b2) |
| **`HashBasedValidator` (PQ)** | `0x23b23B34BabD152FB4af9e4e83ebD1Bbc62B02E5` | [View on QMSSCAN](https://testnet.qmsscan.io/address/0x23b23B34BabD152FB4af9e4e83ebD1Bbc62B02E5) |
| **`BasicPaymaster`** | `0x6960D44539cb600D780D2C08199CE13809F31610` | [View on QMSSCAN](https://testnet.qmsscan.io/address/0x6960D44539cb600D780D2C08199CE13809F31610) |
| **`QuantumSafeAccountFactory`** | `0xBB92204312007d08A1568Ed67AfB877034e9023A` | [View on QMSSCAN](https://testnet.qmsscan.io/address/0xBB92204312007d08A1568Ed67AfB877034e9023A) |
| **Reference Smart Account** | `0x7516e71Ab06084D4e21c76458C4486134738ffe5` | [View on QMSSCAN](https://testnet.qmsscan.io/address/0x7516e71Ab06084D4e21c76458C4486134738ffe5) |

Base Sepolia and Arbitrum Sepolia use the addresses in `deployed_addresses_base_sepolia.json` and `deployed_addresses_arbitrum_sepolia.json` (same CREATE2 on those two L2s): EntryPoint `0x6a0DaD332E9d847D6742550B3fb11903770EeA5e`, SenderCreator `0x860e511e7E5E68bbFf34B03b0354D62E67F31809`, ECDSAValidator `0x41B471c63206047876C168Ae902E202a998De683`, HashBasedValidator `0xf5b94636Bd2C8A5A5c035555cEEf7724A8319D22`, BasicPaymaster `0xFD75F719e7d8C7fC3ACc4a54E6d9F10453Dc89b2`, Factory `0x27a510a274A7D2ede2A11a6929b60A406d7f326D`, sample `0xE11f6aB6e00ab27fDd8FdeD9E7c730e914503037`.

### Verified Live Sponsored PQ UserOp
- **Tx Hash**: [`0x522e62dae1f545eacac8328a11c9cee60fa71743c4d4e3e8ce898351d94fa84c`](https://testnet.qmsscan.io/tx/0x522e62dae1f545eacac8328a11c9cee60fa71743c4d4e3e8ce898351d94fa84c)
- **Status**: Success (`0x1`) in Block `#281943`
- **Result**: Leaf 0 consumed, remaining signatures decremented on-chain from 16 to 15.
