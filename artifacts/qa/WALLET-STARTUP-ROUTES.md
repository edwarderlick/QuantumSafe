# Wallet startup and public routes

Local implementation, 31 December 2026. No push, deployment, wallet connection or on-chain transaction was performed.

- Landing Open wallet now links directly to `/dashboard`.
- Canonical route mapping is in `src/utils/walletRoutes.js`. Sidebar navigation uses History API routes, with Back/Forward support. Old HTML/hash bookmarks normalize without a document redirect.
- Startup source is in `src/wallet/`. The generated HTML includes the startup screen before JavaScript downloads. A small bootstrap loads theme/startup first, then the wallet runtime and React bridge.
- Startup waits for connection/account/key loading to settle. After eight seconds, an initialized interface opens with its existing account-discovery states. A stalled module load offers retry after 30 seconds. There are no automatic document reloads.
- Same-page structural updates finish finite entrance animations. Existing quiet updates and editing protections remain in use.
- Visible connected accounts refresh native and token balances every 30 seconds, plus throttled focus, online and visibility events. Hidden/offline tabs do not initiate this refresh.
- Existing design-source variants and local backups were preserved. The generated HTML entry remains necessary for the current Vite multi-page build; it is independent of the public URL.

Validation:

- `npm test`: 789 passed, 0 failed, including startup timing/failure and route round-trip tests.
- `npm run build` with `QS_SKIP_DOTENV=1`: passed; existing large-bundle and dependency annotation notices remain.
- Chrome production preview: observed startup screen, successful transition to `/dashboard`, sidebar `/swap`, and Back returning to `/dashboard`.
- Existing Vite/Vercel rewrite parity and self-only production script policy tests passed.

Browser checks used the disconnected wallet state. Connected account startup, live RPC recovery and mobile layout were not exercised against a real wallet in this pass. Production behavior remains unchanged until deployment.

## Recent activity redraw follow-up

Balance, price, focus and sync updates previously replaced activity-list HTML even when its content was unchanged, replaying staggered row animations. Activity rendering now compares its last output on each host and preserves unchanged nodes. Actual activity updates suppress entrance animations, rebind receipt actions, and retain scroll position. The empty-state renderer is also idempotent; filters with no matching rows do not clear and rebuild the same placeholder. Activity display change detection includes receipt contents, so pending/confirmed changes with the same transaction ID still update.

Validation: full frontend suite passed with 792 tests; final focused activity suite passed with 63 tests after adding empty-list handling. These tests exercise the actual controller functions with instrumented list hosts, verifying write counts, node preservation, receipt bindings, new rows, status changes, external host replacement, and empty states. This follow-up was not reproduced with a connected browser wallet or deployed.
