# New-account escape

Implemented only in D:/QuantumSafe-local-premium. No commits, pushes, deployments or on-chain transactions.

## Behavior

- Protect your quantum key, Unlock and Restore include a lost-passphrase/backup escape link.
- The warning reads the old account generation, protection, QMS and tracked token balances. It requires explicit acknowledgement and offers configured emergency recovery or the ECDSA move-funds path.
- New v3 creation uses the next owner factory salt, a separate vault namespace and a fresh passphrase prompt for W-OTS+/Hybrid. Its full validator-specific predicted address is reviewed before wallet approval.
- Existing vaults, key records and backups are preserved. Previous accounts have read-only balances and restore controls. Factory discovery retains both accounts and selects the newest v3 account on fresh-browser startup.
- ECDSA Move funds first opens Send with Max and the new destination after account creation. It still needs the normal transfer review and signing. The account menu provides Return to new account.
- Vault warning and hint spacing is compact. New-account review cancellation releases the pending prompt.

## Changed source files

- package.json
- src/utils/newAccountEscape.js
- src/utils/newAccountEscape.test.js
- src/utils/accountDiscovery.js
- src/contracts/accountService.js
- src/context/WalletContext.jsx
- src/context/WalletProvider.test.js
- src/components/SeedVaultDialog.jsx
- src/styles/seed-vault.css
- src/wallet-entry.jsx
- src/wallet-flow-ui.js
- src/wallet-flow.css
- src/utils/premiumWalletUi.test.js

Generated wallet.html, src/wallet-runtime.generated.js and production dist assets were rebuilt. Local QA scripts and logs are in artifacts/qa/new-account-*.

## Validation

- npm test: 720 passed, 0 failed.
- npm run wallet:build: passed.
- npm run build: passed. Existing dependency annotation and large-chunk warnings remain nonfatal.
- Browser audit: 50 checks passed, 0 failures, 0 JavaScript exceptions. Dark and light themes, 1440x900 desktop and 390x844 mobile. Includes all three actual vault components, checkbox gating, predicted address, previous-account restore target, and ECDSA Max-send prefill. No modal overflow in the checked scenarios.
- Creation action tests mock the chain and verify ECDSA/Hybrid salts, confirmation ordering, isolated vault IDs, preserved records and fresh-passphrase prompting.
- Transaction and restore actions were mocked during browser QA. Real on-chain creation and transfers were not performed.
- http://localhost:5178/ and /wallet.html remain available; wallet endpoint returned HTTP 200.
