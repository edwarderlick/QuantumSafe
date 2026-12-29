# Compact dialogs and owner deposits

Scope: D:\QuantumSafe-local-premium only. Original project unchanged. No commits, pushes, deployments or on-chain transactions.

Implemented:
- Landing navbar keeps a QMS Testnet LIVE badge and opens /wallet.html#home, for connected and disconnected visitors.
- Account creation, pending creation and account-ready screens use a compact centered square-style shell, with shorter copy and smaller cards/owner rows.
- Deposit uses the existing confirmed EOA-to-smart-account action. Entry points: Home plus, Receive and the zero-account-balance banner when the owner is funded. Validation preserves exact 18-decimal amounts. Max reserves 0.0001 QMS for EOA gas; the signing wallet shows the final fee. No signing happens on opening, input or chips.
- Existing provider deposit logging is reused after receipt confirmation, avoiding duplicate Activity rows. Balances refresh on confirmation.
- Recent activity row spacing is inside the row; highlights reach the card edges.
- Vault modes share a compact 680px desktop two-lane layout and stack below 640px. Action buttons are outside the scrollable field area. Backup saved-file validation remains enforced.

Source files changed:
- src/components/Layout.jsx
- src/components/SeedVaultDialog.jsx
- src/context/WalletContext.jsx
- src/styles/theme.css
- src/styles/seed-vault.css
- src/utils/premiumDeposit.js
- src/utils/premiumWalletFlow.js
- src/wallet-entry.jsx
- src/wallet-controller.js
- src/wallet-flow-ui.js
- src/wallet-flow.css
- scripts/build-wallet-html.mjs
- src/utils/premiumWalletFlow.test.js
- src/utils/premiumWalletUi.test.js
- src/utils/liveQa.test.js

Generated files: wallet.html and dist/. QA logs are in artifacts/qa/.

Validation:
- npm test: 520 passed, 0 failed, 47 suites.
- npm run wallet:build: passed.
- npm run build: passed; Vite reports chunks over 500 kB.
- Both http://localhost:5178/ and http://localhost:5178/wallet.html return HTTP 200. Dev server left running.
- Browser/native host unavailable, so desktop and 390px visual rendering could not be checked in this session. Tests cover rendering structure, navbar connection states, exact Deposit validation and signing boundaries with fixtures.
