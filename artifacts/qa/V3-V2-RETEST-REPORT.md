# v2 / v3 parity retest fixes

Workspace: D:\QuantumSafe-local-premium only.

## Corrected behavior

- Recovery confirmation reads a fast on-chain summary, updates Configured/root/epoch/leaves/Clear recovery, and releases the modal lock before repainting. Full leaf refresh runs independently. A scoped modal snapshot protects the confirmed view from a stale bridge repaint.
- Recovery leaf reads run concurrently behind the existing RPC queue. Confirmation no longer waits through repeated serial scans of all 64 leaves.
- Generation, validator and key readiness are tracked for the current owner/account/chain. Unknown generation has no guessed v2 version, 16-key count or v2 contracts. Cold and cached startups show neutral syncing states until their metadata is verified.
- Security explicitly rebuilds the count, leaf bars and Refresh signing keys button after protection becomes known. The old prototype leaf renderer was replaced because it dereferenced labels removed during loading and stopped later renders. The replacement guards missing nodes and uses the actual generation's batch size.
- Developer manifests select the account's immutable EntryPoint generation or resolved version. Cached contract objects cannot substitute v2 contracts for a v3 account.
- A matching successful UserOperation receipt settles the progress UI immediately. Confirmed pending records can be cleared without another nonce RPC. Activation confirmation does not wait on redundant validator reads. Slow refreshes cannot keep the dialog locked, reopen a dismissed result, or overwrite a newer operation.
- Remaining-signature RPC failures no longer fabricate 16 remaining keys. They preserve the read error rather than presenting a guessed balance of signing keys.
- Settings Network fits its text; Developer tools keeps Re-check key records on one line at 390px. Token prices show the cached price or a compact skeleton while history loads. Recent swap labels wrap instead of truncating.

## Source and test files changed

- package.json
- src/context/WalletContext.jsx
- src/contracts/accountService.js
- src/wallet-entry.jsx
- src/wallet-controller.js
- src/wallet-flow-ui.js
- src/wallet-flow.css
- src/utils/premiumAccountState.js
- src/utils/premiumAccountState.test.js
- src/utils/premiumWalletFlow.js
- src/utils/premiumWalletUi.test.js
- src/utils/transactionSafety.test.js

Generated wallet outputs were rebuilt, including wallet.html, src/wallet-runtime.generated.js and dist/.

Added browser regression runner: artifacts/qa/retest-transitions.mjs.

## Validation

- npm test: 709 passed, 0 failed.
- npm run wallet:build: passed.
- npm run build: passed. Both dist/index.html and dist/wallet.html exist. Non-fatal dependency annotation and bundle-size warnings remain.
- 48 targeted browser transition checks: passed, 0 errors. Covers unknown generation, Hybrid keys loading, restored meter, Network card sizing, Developer button layout and recovery commit refresh in both themes at 1440x900, 1280x720, 1024x768 and 390x844.
- 120 modal layout checks: passed, 0 errors.
- 144 all-page responsive checks: passed, 0 errors.
- Total browser checks: 312.
- Local landing and wallet return HTTP 200. Vite remains running at http://localhost:5178/ and http://localhost:5178/wallet.html.

Regression tests exercise delayed action promises after confirmed events, Escape dismissal without reopening, stale recovery snapshots, missing leaf-label nodes, both account generations' manifests, unknown generation metadata and fast recovery summaries without scanning every leaf.

## Boundaries

No transactions, deployments, commits or pushes were performed. Signing and writes were mocked or blocked during browser checks; receipt fixtures and unit mocks tested confirmation behavior. No files in D:\QuantumSafe or D:\QuantumSafe-v3 were edited.
