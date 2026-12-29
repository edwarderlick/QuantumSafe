# QuantumSafe v2 / v3 parity fixes

Date: 2026-12-29
Workspace: D:\QuantumSafe-local-premium only.

## Changes

1. v3 creation calculates its address using the selected validator and its real initialization data. Creation and resume paths read AccountCreated from the factory receipt before checking deployed bytecode. Undeployed prior predictions are excluded from rescue-gas reads.
2. Fresh-browser discovery scans the current factory's creation logs and matches the connected creation sender. Restores use the backup's account metadata after chain and discovery checks. Existing owner/chain startup cache helpers are preserved.
3. v2 activation passes an array of candidate IDs. listWotsBatches accepts a string or an array.
4. Swap completion decodes actual ERC-20 receipts, with native QMS output decoded by the existing QWAP receipt helper. Direct wrapping is 1:1. If receipt output cannot be established, the UI labels the minimum honestly.
5. Recovery commit re-reads recovery state and updates the modal, including Configured, root, epoch and Clear recovery. The waiting button is replaced.
6. Security preserves one-time-key content and the refresh button while PQ/Hybrid key records load.
7. Read-only HTTP RPC requests share a bounded queue across account service and wagmi. Matching in-flight reads are coalesced, recent reads have a short TTL, and HTTP 429 receives bounded exponential backoff. Signing and write methods bypass this mechanism.
8. v3 message copy explains that one-time keys are reserved for transactions. Unsupported PQ/Hybrid message signing remains disabled.
9. Wrap/unwrap uses direct conversion titles and review copy without exchange slippage or 30-second quote wording.
10. Chart prices and dollar changes with magnitude at least one dollar use exactly two decimal places.
11. Security batch-size labels follow the account generation. Security and Settings grids stop stretching short cards to match taller neighbors.
12. Result/utility modals dismiss with Escape and sidebar navigation. Backup preparation hides the transaction overlay. Raw viem fallback errors become plain QMS messages.
13. Active signing batch is shown from the on-chain epoch. While unavailable, the UI says Checking current batch rather than inventing Batch #1.
14. Paymaster top-up has +0.05, +0.1 and +0.2 QMS amount chips. They only fill the amount; confirmation remains explicit.
15. Get test QMS stays visible in Settings, Send and Security.
16. Settings Developer tools exposes public account/contract address copies, QMSScan, a public JSON manifest and a read-only key-record recheck.
17. Security includes a compact comparison of configured ECDSA/W-OTS+/Hybrid validation gas budgets. These are labeled limits, not measured fees.
18. Token approvals supports checking another spender.
19. Send has 25/50/75 percent controls with exact decimal arithmetic. Swap has 0.5/1/2 percent and custom slippage plus refresh; custom validation matches QWAP's 0.1 to 10 percent limits. Activity has a UserOps filter. Message tools have Copy hash and Copy signature.

## Changed source and test files

- package.json
- src/config/wagmi.js
- src/contracts/accountService.js
- src/crypto/seedStore.js
- src/context/WalletContext.jsx
- src/context/WalletProvider.test.js
- src/wallet-entry.jsx
- src/wallet-flow-ui.js
- src/wallet-flow.css
- src/wallet-responsive-trade.css
- src/utils/accountDiscovery.js
- src/utils/rpcReads.js
- src/utils/readCache.js
- src/utils/premiumParity.js
- src/utils/premiumParity.test.js
- src/utils/premiumWalletFlow.js
- src/utils/premiumWalletUi.test.js
- src/utils/premiumSecurityBridge.test.js
- src/utils/userErrors.js

Generated outputs were rebuilt: wallet.html, src/wallet-runtime.generated.js, src/wallet-theme.generated.js, src/wallet-bootstrap.generated.js, public/generated wallet fonts, and dist/.

QA scripts added: artifacts/qa/parity-controls-audit.mjs. QA logs, JSON audit results and screenshots are under artifacts/qa/.

## Validation

- npm test: 698 passed, 0 failed.
- npm run wallet:build: passed.
- npm run build: passed; dist/index.html and dist/wallet.html exist. Dependency annotation and bundle-size warnings remain non-fatal.
- Modal audit: 120 checks, 0 layout failures, 0 runtime errors.
- All-page responsive audit: 144 checks over 8 routes, 9 widths from 390 to 1920 pixels, both themes; 0 failures and 0 runtime errors.
- New parity controls: 24 desktop/mobile and dark/light checks, all passed, 0 runtime errors.
- http://localhost:5178/ and http://localhost:5178/wallet.html: HTTP 200. Dev server remains running.

Regression coverage includes validator-specific Hybrid prediction, receipt-selected deployed address through the real deployment helper, cold factory-log account resolution through the real resolver, string/array WOTS batch lookup, actual received transfers, recovery modal refresh, chart formatting, precise Send percentages and RPC deduplication/backoff.

## Verification limits

Browser checks use isolated fixtures and blocked signing actions. Deployment, transaction submission, real approvals, recovery writes and fund movement were not performed. No commit, push or deployment was made. D:\QuantumSafe and D:\QuantumSafe-v3 were not edited.
