**Local premium wallet update**

Work was limited to D:/QuantumSafe-local-premium. The original and v3 workspaces were not edited. Public v3 deployment metadata, ABIs and validator sources were read/copied as requested. No commits, pushes, deployments, wallet connections, or on-chain transactions were performed.

The token popup now shows a balance truncated to at most six decimals, with the exact amount available in its tooltip and copy action. USD value appears underneath. Token/network identity comes first, followed by the chart and balanced Send / Swap / Receive actions. The popup works for built-in and custom assets and has loading, unavailable-history and real-volume states.

QWAP source investigation found that testnet.qwap.xyz uses https://dex-api.net3.test-qms.com, including /v1/pools/{address}/price-history and /volume-history. Unauthenticated public requests returned HTTP 401. No credentials were extracted or copied. The implemented source is public QMS RPC: factory pair lookup, historical reserves, Sync and Swap events, with QMS/USDC pricing and routes through other known QWAP assets for custom pools. The RPC permits only 100-block log windows. Short ranges are fully scanned; larger ranges use explicitly labelled samples with fresh historical reserves at each sample boundary. Prices are actual on-chain observations. Volume is shown only for completely scanned, successfully valued Swap data, never extrapolated. All six built-in assets returned real one-hour histories during read-only checks. Testnet prices have no real monetary value.

No new API origin is used, so connect-src did not need expansion. QMS RPC was already allowed. script-src remains 'self'. Both built HTML entry points have zero inline scripts.

The preceding v3 integration is also included: current v3 addresses/ABIs, operational v2 generation routing by immutable EntryPoint, separate v3 message/UserOp domains, salted 64-key W-OTS+ batches, unchanged legacy 16-key format, encrypted v3 backup restoration, initial ECDSA/W-OTS+/Hybrid choice, backup confirmation before PQ-first creation, v3 recovery clearing and v3 PQ message-signing restrictions. Upgrade is opt-in, with separate account creation and a pre-sign native-QMS move review. ERC-20 tokens and pending switches remain on v2; known v2/v3 accounts can be reopened separately from Security. No funds move on account selection.

Validation:

- npm test: 676 passed, 0 failed.
- npm run wallet:build: passed.
- npm run build: passed, producing dist/index.html and dist/wallet.html. Existing vendor annotation, static/dynamic import and large-chunk warnings remain; there are no compilation errors.
- npm run test:v3-solidity: 3 passed, 0 failed. This is an isolated local Foundry project inside the premium folder, using copied validator sources and public deterministic test vectors. It verifies the client signature, a 64-key last-leaf signature, tampering rejection and leaf reuse rejection. No RPC broadcast is involved.
- Browser: token popup in dark/light at 1440x900 and 390x844, plus unavailable-history state, passed without clipping, scrolling or runtime exceptions. Signup chooser also passed the four theme/viewport combinations. UI fixtures explicitly block transaction actions. Real price history was separately checked through read-only RPC calls.
- localhost:5178 /, /wallet.html and /dashboard all returned HTTP 200. The server remains available.

Live v2 verification limit: the supplied 0xEeF140188305adbf43Cd11C5484EbEc2C7Bfa08e address, normalized to its proper checksum, returned no bytecode from the current chain-19480 RPC. Its live sends/switches could not be verified. V2 routing/signing compatibility was verified using isolated fixtures. The abbreviated 0x00E5...5892 cannot be queried without its full address. No transaction was attempted for either account.

Maintained source/test files changed or added:

- package.json
- scripts/build-wallet-html.mjs
- scripts/check-live-qwap.mjs
- scripts/check-qwap-assets.mjs
- src/contracts/addresses.js
- src/contracts/abis.js
- src/contracts/accountService.js
- src/contracts/v3/EntryPoint.json
- src/contracts/v3/QuantumSafeAccountFactory.json
- src/contracts/v3/QuantumSafeAccount.json
- src/contracts/v3/ECDSAValidator.json
- src/contracts/v3/HashBasedValidator.json
- src/contracts/v3/HybridValidator.json
- src/contracts/v3/BasicPaymaster.json
- src/crypto/wots.js
- src/crypto/seedSession.js
- src/context/WalletContext.jsx
- src/utils/v3Protocol.js
- src/utils/v3Protocol.test.js
- src/utils/fixtures/v3-wots-foundry.json
- src/utils/fixtures/v3-client-batch.json
- src/utils/hybridValidator.js
- src/utils/spentLeaves.js
- src/utils/v2Account.js
- src/utils/paymasterEligibility.js
- src/utils/transactionSafety.js
- src/utils/premiumWalletFlow.js
- src/utils/qwapChart.js
- src/utils/qwapChart.test.js
- src/utils/qwapCustomChart.test.js
- src/wallet-entry.jsx
- src/wallet-controller.js
- src/wallet-flow-ui.js
- src/wallet-flow.css
- src/context/WalletProvider.test.js
- src/contracts/previousGenerations.test.js
- src/crypto/seedVault.test.js
- src/utils/transactionSafety.test.js
- src/utils/premiumWalletUi.test.js

Generated application outputs: wallet.html, src/wallet-theme.generated.js, src/wallet-runtime.generated.js, src/wallet-bootstrap.generated.js, and dist/ assets/pages.

Local verification artifacts: artifacts/v3-protocol-check/{foundry.toml,src/validators/HashBasedValidator.sol,src/validators/WotsPlus.sol,src/interfaces/IValidator.sol,src/interfaces/UserOperation.sol,test/ClientVector.t.sol}; artifacts/qa/final-*.log; final-server-and-assets.json; token-popup-browser.{mjs,json}; v3-signup-browser.{mjs,json}; their dark/light desktop/mobile PNGs; qwap-chart-source.json; qwap-live-history.json; qwap-assets-readonly.json; v2-readonly-routing.json. Compiler/browser caches and temporary test logs are generated local artifacts, not app source. Temporary edit scripts and downloaded public frontend bundles were removed.
