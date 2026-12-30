# Wallet discovery and account-flow QA

Date: 2026-12-30. Work branch: ui-redesign-taiko. Sources mirrored into D:\QuantumSafe-local-premium. No commits, pushes, deployments, contract changes or on-chain transactions. Environment files were not opened or copied.

## What changed

- Predictable ECDSA addresses are checked together with batched RPC reads. Existing W-OTS+ and Hybrid accounts are found through the owner transaction index or the factory event index, then verified against live contract bytecode and the account EntryPoint.
- The deployed AccountCreated event indexes account and validator, not owner. An owner-topic filter would be incorrect. W-OTS+ and Hybrid predictions also need the original key root, which is unavailable from an owner address alone after clearing storage. No zero-root addresses are guessed.
- QMSScan v2 transaction and paginated factory-log endpoints avoid its intermittently throttled legacy logs endpoint. A bounded RPC scan uses exact factory deployment blocks and 100-block pages as a fallback. An interrupted in-flight request is not reused by the next owner or retry. Public index and RPC 429 responses use bounded backoff.
- Ownership is decoded from the factory creation input, so accounts created by a different deployer are discovered under their actual owner. Newer v3 creations take priority over old v2 predictions.
- Account visibility is released before keys, activity, prices, paymaster status and retired-account rescue checks. Retired-funds checks run when requested from Settings, rather than delaying Home. Startup skips W-OTS leaf scans for ECDSA and recovery-leaf enumeration. Price requests wait for account discovery, and activity refresh no longer repeats the initial token-balance request.
- The inline discovery card has a soft pulsing real emoji, actual connected/checking progress, balance/asset skeletons, a 400ms anti-flicker threshold, Retry at 6 seconds and three explicit choices after a 15-second timeout or a definitive failure. Returning wallets use scoped read-only account and last-known balance metadata with a small syncing indicator. First-read amounts stay as skeletons until real balances arrive, rather than flashing zero.
- A found-account toast replaces a discovery modal. Header and sidebar protection stay neutral until their generation and validator are known. Selecting Create after a timeout aborts the preceding lookup; switching owners masks the previous terminal state immediately.
- Sign a message uses a content-sized layout, bounded wrapping signature field and copy controls. Protect your quantum key now stacks the introduction above its fields, eliminating the empty warning column and hint gap.
- Lost-backup links were exercised on Protect, Unlock and Restore. The existing explicit checkbox, live old-account balances, ECDSA transfer review path, validator-specific address review, next-salt creation and preservation in Previous accounts have regression coverage. UI checks use blocked transaction actions.
- /wallet and /wallet/ rewrite to /wallet.html before the landing catch-all. CSP keeps script-src self-only.

## Discovery measurements

Initial measurements of the starting working-copy service, before this round of optimization: v3 Hybrid **11.53s / 99 RPC calls**, v2 **11.99s / 101 RPC calls**, and no account **12.18s / 102 RPC calls**. The initial ECDSA deployer sample was excluded because its owner differs from its transaction creator; the corrected owner is covered by the isolated baseline and browser profiles below. These service-level readings are saved in [starting-workspace traces](timings-before-workspace.json).

The before runs execute the committed original discovery service in isolated Node processes with no account cache. Each is stopped at 15 seconds: those times and RPC counts are cutoff observations, not completed lookup timings. The after runs use a fresh browser with empty localStorage, a read-only injected owner provider, real QMS RPC/index data, and the actual wallet UI. After timing starts when Connect is clicked and ends when the account or explicit not-found result is published.

| Case | Before | RPC calls by cutoff | After | RPC calls through result | Home calls after settling | Reload to cached account |
|---|---:|---:|---:|---:|---:|---:|
| v3 ECDSA | >= 15.02s, capped | 47 | 1.05s | 13 | 54 | 0.42s |
| v3 Hybrid | >= 15.00s, capped | 46 | 1.06s | 16 | 121 | 0.39s |
| v2 ECDSA | >= 15.01s, capped | 42 | 0.75s | 10 | 51 | 0.30s |
| v0 None | >= 15.00s, capped | 46 | 1.46s | 27 | 28 | N/A |

Home counts include page startup and six seconds after discovery, with account/balance/key loading flags all settled. The user-reported previous Home baseline was 270 to 290 RPC calls; it was not independently re-measured as a complete legacy Home load. On the after runs, cached accounts became visible before any RPC request and never displayed a Finding card. Timings depend on provider/index availability; an outage takes the bounded retry/backup/create path rather than guaranteeing a sub-3-second result. Full per-method timing traces and public test-owner addresses are in [before](timings-before.json) and [after](timings-after.json).

## Validation

Both folders: npm test **747/747**, 51 suites, zero failures; npm run wallet:build passed; npm run build passed. Builds retain existing dependency annotation and chunk-size warnings. Built wallet.html has zero inline script blocks. The Vercel routes retain strict script-src self. Local development remains at http://localhost:5178/wallet.html.

Layout checks: 56/56, zero browser exceptions, 40 screenshots. Dialog geometry and internal overflow were checked at 1440x900 and 390x844 in dark and light themes. Screenshot states use controlled public-data fixtures and mocked signing; no signature or transaction was requested.

## Screenshots

| State | Desktop dark | Desktop light | 390px dark | 390px light |
|---|---|---|---|---|
| checking | [PNG](checking-desktop-dark.png) | [PNG](checking-desktop-light.png) | [PNG](checking-390-dark.png) | [PNG](checking-390-light.png) |
| slow | [PNG](slow-desktop-dark.png) | [PNG](slow-desktop-light.png) | [PNG](slow-390-dark.png) | [PNG](slow-390-light.png) |
| not-found | [PNG](not-found-desktop-dark.png) | [PNG](not-found-desktop-light.png) | [PNG](not-found-390-dark.png) | [PNG](not-found-390-light.png) |
| failed | [PNG](failed-desktop-dark.png) | [PNG](failed-desktop-light.png) | [PNG](failed-390-dark.png) | [PNG](failed-390-light.png) |
| found | [PNG](found-desktop-dark.png) | [PNG](found-desktop-light.png) | [PNG](found-390-dark.png) | [PNG](found-390-light.png) |
| returning | [PNG](returning-desktop-dark.png) | [PNG](returning-desktop-light.png) | [PNG](returning-390-dark.png) | [PNG](returning-390-light.png) |
| signed-message | [PNG](signed-message-desktop-dark.png) | [PNG](signed-message-desktop-light.png) | [PNG](signed-message-390-dark.png) | [PNG](signed-message-390-light.png) |
| vault-setup | [PNG](vault-setup-desktop-dark.png) | [PNG](vault-setup-desktop-light.png) | [PNG](vault-setup-390-dark.png) | [PNG](vault-setup-390-light.png) |
| vault-unlock | [PNG](vault-unlock-desktop-dark.png) | [PNG](vault-unlock-desktop-light.png) | [PNG](vault-unlock-390-dark.png) | [PNG](vault-unlock-390-light.png) |
| vault-restore | [PNG](vault-restore-desktop-dark.png) | [PNG](vault-restore-desktop-light.png) | [PNG](vault-restore-390-dark.png) | [PNG](vault-restore-390-light.png) |

[Detailed geometry and link checks](visual-results.json).

## Mirrored source files

These 23 local source files include the preceding uncommitted wallet fixes and this discovery/parity round. Existing README, prototype backups and unrelated local work were preserved. Generated runtime modules remain gitignored and are rebuilt locally in each folder.

- package.json
- scripts/build-wallet-html.mjs
- src/context/WalletContext.jsx
- src/context/WalletProvider.test.js
- src/contracts/accountService.js
- src/contracts/addresses.js
- src/styles/seed-vault.css
- src/utils/accountDiscovery.js
- src/utils/newAccountEscape.js
- src/utils/newAccountEscape.test.js
- src/utils/premiumParity.test.js
- src/utils/premiumWalletUi.test.js
- src/utils/rpcReads.js
- src/utils/walletProduction.test.js
- src/wallet-controller.js
- src/wallet-entry.jsx
- src/wallet-flow-ui.js
- src/wallet-flow.css
- vercel.json
- vite.config.js
- wallet.html
- src/utils/fastAccountDiscovery.js
- src/utils/fastAccountDiscovery.test.js
