# Premium wallet and v3 sync verification

Branch: ui-redesign-taiko. Backup: backup/pre-premium-sync-2026-12-29 at 7cff5a419ff0050ca79518664b04c9bdf5e86d0f.

## Existing work and layout

All 26 original local changes are accounted for in PREMIUM-SYNC-EXISTING-WORK.md. Overwritten source snapshots remain in ignored .local-preservation/pre-premium-sync/. README edits and two unclear prototype variants are preserved and intentionally unstaged. No files were deleted.

Premium UI source, assets, builder input and configuration are synced. Existing v2 contracts/src, test, lib and Foundry config remain unchanged. v3 is isolated under contracts/v3, sharing forge-std through its explicit remapping. The public deployment manifest and V3-REPORT.md are included. src/config/addresses.js re-exports the generation catalog; all seven operational v3 suite addresses match the deployment manifest, with v2 retained as previous.

## Test setup

Both D:/QuantumSafe/package.json and D:/QuantumSafe-local-premium/package.json now use pretest: npm run wallet:build. Generated wallet modules remain ignored. test:v3-solidity points at contracts/v3; artifacts/v3-protocol-check is no longer required by the repository command.

The previous attempt stopped with missing generated modules. That prerequisite is now fixed and the complete validation passed.

## Results

| Check | Result |
| --- | --- |
| npm test | 720 passed, 0 failed, 0 skipped |
| npm run wallet:build | Passed |
| npm run build | Passed |
| v2 forge build --offline | Passed |
| v2 forge test --offline | 75 passed, 0 failed, 0 skipped, 2 suites |
| v3 forge build --offline | Passed |
| v3 forge test --offline | 93 passed, 0 failed, 0 skipped, 3 suites |
| Production wallet inline scripts | 0 |
| Wallet rewrites before catch-all | 17 |
| CSP | script-src 'self' retained |
| npm run preview, / | HTTP 200, rendered, 0 console errors |
| npm run preview, /wallet.html | HTTP 200, rendered, 0 console errors |
| npm run preview, /dashboard | HTTP 200, rendered, 0 console errors |
| Candidate credential-pattern scan | 0 findings |

Vite checks ran with QS_SKIP_DOTENV=1 so no repository dotenv files were loaded. Foundry ran in sanitized temporary trees with no dotenv ancestors; all 35 production/test Solidity files matched the synced v2/v3 files byte for byte. No RPC, broadcast, contract deployment or on-chain transaction was performed. Dependency annotation, Solidity lint and bundle-size notices are nonfatal.

Generated runtime modules, dist, node_modules, caches, temporary snapshots and dotenv files are ignored and excluded from staging. This sync does not change Vercel production settings, merge master, or push master.

## Environment variables: names only

| Variable | Purpose | Requirement | Missing behavior |
| --- | --- | --- | --- |
| VITE_WALLETCONNECT_PROJECT_ID | WalletConnect owner connection and wallet-side dApp pairing | Required only for WalletConnect features | Clear setup error; injected-wallet features remain usable |
| VITE_QMS_HYBRID_VALIDATOR | Optional operational v2 Hybrid validator override | Optional | Uses the checked-in public v2 address; v3 uses its separate catalog |

No environment variable values are included. The embedded WalletConnect project-ID fallback was removed. GitHub/Vercel status and final commit hashes are reported after the branch push; no production settings are modified.
