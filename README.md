# QuantumSafe

Post-quantum ready ERC-4337 smart account wallet on QMS Testnet.

**Live app:** [https://www.getquantumsafe.xyz/](https://www.getquantumsafe.xyz/)

New accounts use the v3 contract suite. Existing v2 accounts stay operational and can **Move to v3**. The connected owner wallet submits `handleOps`; a standard bundler is not required.

## Features

- Refreshed wallet UI for desktop and mobile, light and dark
- v3 smart accounts on QMS Testnet
- W-OTS+, Hybrid, and ECDSA signing
- Temporary spending keys (scoped session keys)
- Batch sends
- Fast account discovery on a new browser
- **Move to v3** for existing v2 accounts
- **Start a new account** if the backup is lost
- Encrypted local key vault with backup and restore
- In-wallet swaps through QWAP, including QMS / WQMS wrap and unwrap
- Token approvals manager
- Sign and verify message (EIP-1271). ECDSA accounts can sign. v3 W-OTS+ and Hybrid keep one-time keys for transactions, so they do not sign messages.
- WalletConnect
- Paymaster gas sponsoring for inner UserOps (allowlist-based; the owner wallet still pays outer `handleOps` gas)
- Bridge: Coming soon

## How it works

You connect an owner wallet (for example MetaMask). QuantumSafe deploys a smart account for that owner. UserOperations are validated by one of three modules: **W-OTS+** (hash-based one-time signatures), **Hybrid** (ECDSA and W-OTS+ together), or **ECDSA**. The custom EntryPoint checks the UserOp, optionally asks the paymaster to sponsor inner gas, then the account executes the call.

```mermaid
flowchart TD
  Owner[Owner wallet] -->|broadcasts handleOps| EP[Custom ERC-4337 EntryPoint]
  Factory[CREATE2 AccountFactory] --> Account[QuantumSafeAccount v3]
  EP -->|validateUserOp then execute| Account
  EP -->|optional inner gas sponsorship| Paymaster[BasicPaymaster]
  EP --> Creator[EntryPoint-only SenderCreator]
  Account --> ECDSA[ECDSAValidator]
  Account --> WOTS[HashBasedValidator W-OTS+]
  Account --> Hybrid[HybridValidator]
  Account -->|execute / executeBatch| Router[QWAP Router]
  Account -->|deposit / withdraw| WQMS[Wrapped QMS]
```

This EntryPoint is a custom lightweight coordinator, not the canonical ERC-4337 v0.6/v0.7 contract. v3 W-OTS+ batches use 64 one-time keys (Merkle depth 6). v2 accounts use 16 keys per batch.

## Network

| | |
| :--- | :--- |
| Network | QMS Testnet |
| Chain ID | 19480 |
| RPC | https://rpc.testnet.qms.finance |
| Explorer | https://testnet.qmsscan.io |
| Faucet | https://faucet.testnet.qms.finance |

Base Sepolia and Arbitrum Sepolia remain configured in the repo and are disabled in the app.

## Contract addresses

### v3 (live)

From [deployments/qms-testnet-v3.json](deployments/qms-testnet-v3.json), matching [src/contracts/addresses.js](src/contracts/addresses.js). Deployed around block **247152**. Source verified on QMSScan for every contract in this table.

| Contract | Address | Explorer | Verified |
| :--- | :--- | :--- | :--- |
| EntryPoint | `0x80b02DfAd89fBF69B69C4FfCccF218a3aAAd7396` | [QMSScan](https://testnet.qmsscan.io/address/0x80b02DfAd89fBF69B69C4FfCccF218a3aAAd7396) | Yes |
| SenderCreator | `0x6947a23C13d6f0222dD5277c724cfBfedebc1b22` | [QMSScan](https://testnet.qmsscan.io/address/0x6947a23C13d6f0222dD5277c724cfBfedebc1b22) | Yes |
| ECDSAValidator | `0x69e001645d57Da9E8422c90AC2041bd70Cacce5A` | [QMSScan](https://testnet.qmsscan.io/address/0x69e001645d57Da9E8422c90AC2041bd70Cacce5A) | Yes |
| HashBasedValidator | `0xE9fc870D131421e9F32d3cb48BbC397B73F07c65` | [QMSScan](https://testnet.qmsscan.io/address/0xE9fc870D131421e9F32d3cb48BbC397B73F07c65) | Yes |
| HybridValidator | `0x35B2Ff179177934c2734b5e2F42F0238d0260044` | [QMSScan](https://testnet.qmsscan.io/address/0x35B2Ff179177934c2734b5e2F42F0238d0260044) | Yes |
| AccountFactory | `0x0f3DF29cAa2ceB10f3C5E078962339b0c053EC17` | [QMSScan](https://testnet.qmsscan.io/address/0x0f3DF29cAa2ceB10f3C5E078962339b0c053EC17) | Yes |
| BasicPaymaster | `0x4a24C2f1E1bda0F767898749747BDd0c82F15413` | [QMSScan](https://testnet.qmsscan.io/address/0x4a24C2f1E1bda0F767898749747BDd0c82F15413) | Yes |

`BasicPaymaster` starts allowlist-only (`sponsorAll=false`, `sponsorFactoryAccounts=false`). Funding its EntryPoint deposit does not sponsor an account by itself.

### v2 (legacy)

Operational v2 accounts keep this suite and can Move to v3. Addresses from [contracts/deployed_addresses.json](contracts/deployed_addresses.json). Factory deploy block **182588**.

| Contract | Address | Explorer |
| :--- | :--- | :--- |
| EntryPoint | `0x03afbAee23525d3eC11790912ef3C05f41DB7fae` | [QMSScan](https://testnet.qmsscan.io/address/0x03afbAee23525d3eC11790912ef3C05f41DB7fae) |
| SenderCreator | `0xA41aBE550085d5fA6FC45786F5151B4733bD6e27` | [QMSScan](https://testnet.qmsscan.io/address/0xA41aBE550085d5fA6FC45786F5151B4733bD6e27) |
| ECDSAValidator | `0xF8A81767e52DFdBfA96F2e89628b6068a7996567` | [QMSScan](https://testnet.qmsscan.io/address/0xF8A81767e52DFdBfA96F2e89628b6068a7996567) |
| HashBasedValidator | `0x4540148D88a1D7dB5811824b05d4d10132bf406D` | [QMSScan](https://testnet.qmsscan.io/address/0x4540148D88a1D7dB5811824b05d4d10132bf406D) |
| HybridValidator | `0xB24f55907aa5A43e772B1Ea0d3955c802767adE5` | [QMSScan](https://testnet.qmsscan.io/address/0xB24f55907aa5A43e772B1Ea0d3955c802767adE5) |
| AccountFactory | `0x251E9521bE6B4A42A8F424a0778e13f85FE9FB1E` | [QMSScan](https://testnet.qmsscan.io/address/0x251E9521bE6B4A42A8F424a0778e13f85FE9FB1E) |
| BasicPaymaster | `0x027985143467e4B5b9A5F808E98Dea80c14eA5d0` | [QMSScan](https://testnet.qmsscan.io/address/0x027985143467e4B5b9A5F808E98Dea80c14eA5d0) |

`VITE_QMS_HYBRID_VALIDATOR` can override the v2 Hybrid address. Older retired suites stay in the previous-generation catalog only for fund rescue.

### QWAP (swaps)

Factory and Router from [src/utils/qwapConfig.js](src/utils/qwapConfig.js). Separate from the QuantumSafe account deployment.

| Contract / token | Address | Decimals |
| :--- | :--- | :--- |
| Router | `0x59Ca63b6C1e0B42377edB27d93AA9c1a211f1cb1` | — |
| Factory | `0x2654735749D263ae355565a448d75c7D4184646b` | — |
| WQMS | `0x9AA510295aC664A3d5A3182a3eFe959DE2B12c34` | 18 |
| USDC | `0xDd4D61DF875cc613E1372c78827a5F4C2741bf11` | 6 |
| USDT | `0x5D1386fC130143F92511bC2D18124D3E414ed429` | 6 |
| WBTC | `0x5eBfE302200a5b22E182a5C0D10444Fe44b2A678` | 8 |
| WETH | `0x43D7c8434A5290a32C8725224870ad6f85132a31` | 18 |

QMS ↔ WQMS wrap and unwrap are 1:1. Dashboard USD figures are testnet pool estimates against testnet USDC, not real-world prices. External liquidity: [QWAP testnet pools](https://testnet.qwap.xyz/explore/pools).

## Project structure

```
src/              Wallet UI, landing page, and frontend services
contracts/        v2 Solidity (legacy operational accounts)
contracts/v3/     Live v3 Solidity and Foundry tests
deployments/      On-chain address manifests
scripts/          wallet.html build and QA helpers
public/           Static assets served by Vite
artifacts/qa/     QA notes and screenshots
```

The landing page is React at `/`. The public wallet opens at `/dashboard`; its other pages use `/swap`, `/send`, `/activity`, `/security`, and `/settings`. Navigation uses browser history without reloading the document. Existing `/wallet.html#…` bookmarks are normalized to clean routes when opened.

`wallet.html` is the generated internal Vite entry, built from `artifacts/QuantumSafe-Premium.html` and the live frontend sources. Edit the source files rather than the generated entry. Startup markup, animation and loading behavior live in `src/wallet/startup.{html,css,js}`; public route mappings live in `src/utils/walletRoutes.js`. The runtime controller is `src/wallet-controller.js`, live view behavior is `src/wallet-flow-ui.js`, and the React wallet bridge is `src/wallet-entry.jsx`.

The startup screen loads before the wallet runtime and web3 dependencies, then reveals the initialized interface once. Longer chain lookups continue in the wallet's account-discovery UI after eight seconds. Failed interface loads offer an explicit retry. Visible connected wallets refresh native and token balances every 30 seconds and when returning to the tab or going back online; routine data updates preserve current forms and do not replay page entrance animations.

## Local setup

Use **Node.js 22** (verified on 22.24.0), npm, and Foundry (`forge`).

```sh
npm ci
npm run dev
```

Vite listens on [http://localhost:3000/](http://localhost:3000/). Wallet routes such as `/wallet`, `/swap`, and `/settings` rewrite to `wallet.html`.

Frontend environment variables (names only; put values in a gitignored `.env`):

| Name | Use |
| :--- | :--- |
| `VITE_WALLETCONNECT_PROJECT_ID` | WalletConnect project id |
| `VITE_QMS_HYBRID_VALIDATOR` | Optional override of the v2 Hybrid validator address |

```sh
npm test
npm run build
cd contracts
forge test
cd ../contracts/v3
forge test
```

`npm run test:v3-solidity` runs `forge test --root contracts/v3`.

## Testing

Last local run:

| Suite | Result |
| :--- | :--- |
| `npm test` | 784 passed, 0 failed |
| `forge test` in `contracts/` | 75 passed, 0 failed |
| `forge test --root contracts/v3` | 93 passed, 0 failed |

`npm run build` completes with Vite 6. Dependency annotation and large-chunk advisories are non-blocking.

## Security

This is a **testnet prototype**. It is **not audited**. Use small amounts of testnet funds.

Signing keys are encrypted in the browser (PBKDF2-SHA-256 and AES-256-GCM). Clearing site data, changing origin, or losing the backup and passphrase can lock W-OTS+ and Hybrid accounts.

Report issues at [github.com/edwarderlick/QuantumSafe/issues](https://github.com/edwarderlick/QuantumSafe/issues). Do not include seeds, passphrases, private keys, or `.env` contents.

## Roadmap

- More security measures
- Continued UI improvements
- Bridge (coming soon)
- End-to-end WalletConnect testing with QWAP and QMS dApps
- Balance change preview before confirming
- Larger W-OTS+ signature batches (v3 already ships 64 keys per batch vs 16 on v2)
