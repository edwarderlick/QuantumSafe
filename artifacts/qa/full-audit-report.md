# Local QuantumSafe audit

Scope: D:\QuantumSafe-local-premium only. No commits, remote writes, deployments, wallet connections, signatures or transactions.

## Fixes
- src/wallet-flow.css: Receive uses content-sized layout in both themes. Its QR, address and buttons no longer compete with a sticky action footer on narrow screens.
- src/wallet-flow.css: Accent primary buttons in compact dialogs now have a distinct disabled appearance in both themes. The dApp Connect button remains disabled and visibly muted until input passes its existing validation.
- src/wallet-flow-ui.js: Bridge preview copy now says no verified route is configured in this wallet, avoiding an unsupported claim about all QMS bridges.
- Generated outputs refreshed with wallet:build and Vite build, including wallet.html and src/wallet-runtime.generated.js.

## Verification
- npm test: 626 passed, zero failed, 51 suites.
- npm run wallet:build: passed.
- npm run build: passed. Existing dependency annotation and large-chunk warnings remain.
- 50 browser observations: landing, Home, Send, Batch, Swap, Bridge, Activity, Security and Settings; network details, wallet updates, dApp connect and wallet-choice dialogs. Wallet checks covered light/dark themes at 1440x900 and 390x844. No captured browser console/runtime errors.
- The automatic bounds scan flagged oversized decorative wallet watermark SVG paths on mobile Home. They are clipped decorations inside their cards, not page-width overflow. No document horizontal overflow was observed.
- Production preview routes /, /wallet.html, /dashboard and /security load the intended pages. Wallet bridge initialization succeeds under the built CSP; no captured CSP errors.
- QMS read-only RPC returned chain ID 19480. All eight configured wallet addresses returned bytecode. Contract presence does not establish correctness or security of every function.
- A live QWAP quote for 0.001 QMS to USDC returned successfully. This was a view call, not an executed swap, and does not guarantee later liquidity or execution.
- Onboarding, cold account lookup, returning accounts, owner/chain changes, encrypted restore, amount validation and transaction state handling are covered by the regression suite with mocked wallet actions.

## Limits and remaining blocker
- No injected provider was installed in the isolated audit browser. The no-extension state correctly offers a mobile wallet connection and restore guidance. No real wallet was connected.
- Creation, backup/unlock with actual keys, deposits, send/batch/swap settlement, validator changes, revokes and dApp signing were not tested on-chain. They must not be reported as end-to-end verified.
- Bridge remains a visual preview. The previously investigated external deployment was not a valid verified bridge route. Enabling transfers requires current compatible contracts and an operating relayer.
- This is a UI, functional regression, route/CSP and read-only integration audit, not a full smart-contract security audit or a measured performance benchmark.

Evidence: full-audit-browser.json, full-audit-production.json, full-audit-rpc.json, full-audit-live-quote.json, full-audit-tests.log, full-audit-build.log and audit-*.png in this directory.

Development server: http://localhost:5178/ and http://localhost:5178/wallet.html#home remain available.
