# Local wallet production and Security update

All work is in D:/QuantumSafe-local-premium. D:/QuantumSafe was not changed. No commit, push, deployment, signature or on-chain transaction was performed.

## Changes

- Added explicit wallet rewrites before the landing catch-all.
- Preserved script-src self in the Vercel CSP and added the compatible production wallet meta policy.
- Externalized prototype/theme code into Vite modules with ordered startup. Externalized five embedded fonts to same-origin files.
- Vite development removes only the wallet meta CSP so its development-only React Refresh preamble works; production retains the strict policy.
- Security now reads positive allowances for known ERC20 tokens against QWAP Router, shows partial-read errors honestly, and requires pre-sign confirmation to revoke through the existing active-validator backend.
- Confirmed revocations are recorded in Activity, and approvals refresh after confirmation.
- Spending keys show actual support, active policies, create/revoke confirmation, and a read-only refresh control. Unsupported accounts show the planned-v3 status.
- Recovery support/configuration is visible, with a Manage action when supported.
- Approval results and spending/recovery changes repaint Security without remounting the wallet. Recovery state clears on owner/chain changes.

## Validation

- npm test: 576 passed, 0 failed, 51 suites.
- npm run wallet:build: passed.
- npm run build: passed. Existing Vite chunk-size warning remains.
- dist/index.html and dist/wallet.html both exist, with zero inline script blocks.
- Wallet source/runtime module parses with no unbound assignments.
- Built wallet script and five self-hosted fonts returned HTTP 200.
- Dev localhost:5178 and preview 127.0.0.1:5180 returned HTTP 200 for /, /wallet.html and /dashboard. Wallet aliases served the wallet document.
- Validation used unit tests and built-asset/HTTP checks. No connected-wallet signing or browser-console CSP monitoring was performed.

## Exact source/config/test files changed

- vercel.json
- vite.config.js
- package.json
- scripts/build-wallet-html.mjs
- src/wallet-entry.jsx
- src/wallet-controller.js
- src/wallet-flow-ui.js
- src/wallet-flow.css
- src/context/WalletContext.jsx
- src/utils/premiumWalletFlow.js
- src/utils/premiumSecurityBridge.js
- src/utils/premiumSecurityBridge.test.js
- src/utils/walletProduction.test.js
- src/utils/premiumWalletUi.test.js
- src/utils/formatCompactAmount.test.js

## Generated files

- wallet.html
- src/wallet-theme.generated.js
- src/wallet-runtime.generated.js
- src/wallet-bootstrap.generated.js
- public/generated/wallet-font-1.woff2
- public/generated/wallet-font-2.woff2
- public/generated/wallet-font-3.woff2
- public/generated/wallet-font-4.woff2
- public/generated/wallet-font-5.woff2
- dist/index.html, dist/wallet.html and Vite-generated dist/assets/* (production output).

## QA artifacts

- artifacts/qa/security-production-tests.log
- artifacts/qa/security-production-wallet-build.log
- artifacts/qa/security-production-build.log
- artifacts/qa/security-production-focused.log
- artifacts/qa/security-production-route-checks.json
- artifacts/qa/security-production-report.md

Local dev server: http://localhost:5178/ and http://localhost:5178/wallet.html
Local production preview: http://127.0.0.1:5180/
