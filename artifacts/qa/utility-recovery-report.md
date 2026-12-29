# Local approvals, recovery and utility dialog fixes

Scope: D:/QuantumSafe-local-premium only. No original-project edits, commits, pushes, deployments, signatures, or on-chain transactions were performed.

## Changes

- Imported the real listWalletTokens export in src/wallet-entry.jsx. The existing approvals action now resolves its token enumeration correctly; approval-list refresh always releases its Checking state on failures.
- Added tests which extract and execute the actual wallet-entry refreshTokenApprovals method with its real token imports and mocked public-client reads. Tests cover positive allowances, failed RPC reads, and client setup errors.
- Rebuilt Emergency recovery as a compact summary plus Set up recovery / Restore / Recover tabs. Setup validates the backup passphrase, includes a visibility toggle, generates/downloads the backup, then enables Commit root. Pending roots are scoped to their original wallet/account. Restore uses a custom JSON picker/drop area, chosen filename, passphrase visibility, file validation, and the existing conflict handling and recovery actions.
- Added shared rounded utility input styling with dark/light theme colors, consistent vertical labels, focus rings, compact spacing, native-asset/hour unit suffixes and balanced actions. Applied to spending keys, custom tokens, paymaster, message signing/verifying, saved contacts, dApp Connect and recovery.
- Finished the interrupted background-processing card work: closing a tracked processing dialog minimizes it rather than cancelling the request. Its bottom-right status card shows real wallet-approval/submission stages, can reopen details, and records success/decline/errors without automatically reopening the dialog. Deposit stages now report the real transaction hash and receipt result; no fake progress percentages. Reduced motion is respected.

## Exact intentional source/config files changed across the resumed work

1. src/wallet-entry.jsx
2. src/wallet-flow-ui.js
3. src/wallet-flow.css
4. src/utils/premiumSecurityBridge.test.js
5. src/utils/premiumWalletUi.test.js
6. scripts/build-wallet-html.mjs (background status-card host from the interrupted work)
7. src/contracts/accountService.js (deposit progress events and retained submitted hash from the interrupted work)

Generated content: wallet.html, src/wallet-runtime.generated.js and dist/ production outputs. The wallet builder also rewrites its existing theme/bootstrap/font outputs.

QA artifacts: utility-initial-tests.log, utility-focused-tests.log, utility-regression-tests.log, utility-full-tests.log, utility-wallet-build.log, utility-build.log, and this report under artifacts/qa/.

## Validation

- npm test: PASS, 624 tests, 51 suites, zero failures.
- npm run wallet:build: PASS.
- npm run build: PASS. Existing third-party PURE-annotation and large-chunk warnings remain; no build errors.
- HTTP 200 on http://localhost:5178/, /wallet.html and /dashboard. Dev server restarted and remains running on port 5178.
- Production contains both dist/index.html and dist/wallet.html.
- Production wallet retains script-src 'self' and zero inline script bodies.
- Mocked modal tests verify setup/restore separation, password visibility, backup generation before commit, chosen filenames, file validation, explicit recovery invocation, approval button cleanup, and minimized send/deposit/rejection outcomes without duplicate execution.
- Browser host and native pipe are unavailable. Desktop and 390px visual overflow checks could not be performed in a real browser; responsive CSS and content-sized layouts were implemented, and modal flows were exercised through the test harness. No real wallet transactions or signatures were used for validation.
