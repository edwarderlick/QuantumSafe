# Local backend integration review

Scope: D:\QuantumSafe-local-premium only. Review, automated tests, and bounded public read-only service calls. No wallet connection, signatures, account creation, deposits, swaps, deployments, or other transactions were submitted. No application source or dependencies changed during this review; builds regenerated wallet.html and dist.

## Result

Core integration checks passed, but the review is not a clean bill of health. Activity error handling and dependency maintenance need attention. This is a functional integration review, not a cryptographic security assessment or an end-to-end transaction execution test.

## Verified

- npm test: 528 passed, 0 failed, 48 suites.
- npm run build: passed, including the wallet:build prebuild. Existing greater-than-500-kB bundle warnings remain.
- QMS RPC reported chain 19480 and a recent block (16 seconds old in the first snapshot). Gas-price and browser CORS preflight reads passed.
- All 15 configured core/sample/QWAP/token addresses checked had deployed bytecode. Bytecode presence does not establish audited contract correctness.
- Factory ECDSA address prediction returned a valid address for a fixed public dummy owner. This did not deploy an account.
- The configured sample account returned the expected EntryPoint and ECDSA validator, SESSION_KEYS_VERSION=1, no pending validator proposal, and nonce zero. These checks do not establish any particular user's wallet state.
- All five token symbols and decimal counts matched configuration.
- All 28 swap directions across QMS, WQMS, USDC, USDT, WBTC, and WETH returned quotes at the tested sizes. The two native wrap/unwrap directions returned the expected local 1:1 quote. These were not executed.
- The QWAP router factory and WQMS getter match configured addresses. An optional generic WETH() getter probe reverted because this router exposes WQMS(); the app does not call WETH(), so that probe is not an application defect.
- The explorer transaction API responded with a valid empty result for the configured sample account. A 100-block RPC event scan also returned an empty result. This verifies those read paths respond, not that an arbitrary user's full history is complete.
- Paymaster EntryPoint deposit was 0.01 QMS at the read snapshot. Account sponsorship eligibility and operation-specific caps still determine whether any transaction is sponsored.
- Code review confirmed successful-receipt checks for deposits, activity recording after confirmation, account/network/protection scope checks before submitting reviews, 30-second swap quote expiry, exact token amount parsing, and native gas/funds checks. Existing tests cover backup round trips, wrong passphrases, deployment preflight, batches, sessions, pending operations and failed receipts.

## Findings

### 1. Activity sync can report success after failed log scans

Location: src/contracts/accountService.js around 4049-4095; consumers in src/wallet-entry.jsx around 100-115 and 335-340.

The RPC fallback catches a failed getLogs chunk and returns an empty list for that chunk. The overall function still returns scannedTo=latest. Its callers save that cursor and mark sync ready, so history can be incomplete while the UI claims synchronization succeeded. Existing local records are merged and are not erased by an empty result; the problem is missing or misleadingly complete chain history.

Reproduced with the exact function body and isolated read mocks: an explorer outage plus failure of every RPC chunk returned items=[], source=rpc, scannedTo=100 without rejecting. See backend-activity-failure-repro.json. No external fault was injected.

Recommended correction: propagate an incomplete/error scan result, preserve the last fully scanned cursor, and let the UI offer Retry instead of reporting a completed sync. Add regression cases for all-failed and partially failed scans.

### 2. Explorer requests have no explicit timeout

Location: src/contracts/accountService.js around 3738-3751. fetchExplorerJson retries HTTP 429, but fetch(url) has no AbortSignal or bounded application timeout. Activity and related explorer-dependent reads can wait indefinitely from the app's perspective when a server leaves the request open. This is a source-review finding, not an observed outage during the live checks.

Recommended correction: bounded fetch timeouts and clear timeout/fallback status. Keep failed or partial reads distinct from genuinely empty history.

### 3. Dependency audit is not clean

npm audit reported 20 affected package entries: 18 high, 2 moderate, 0 critical. These entries include propagated transitive dependency findings, not 20 independent confirmed exploits in this app. Direct flagged packages include @walletconnect/ethereum-provider and wagmi (high), and react-router-dom (moderate). The audit includes issues in transitive es-toolkit, zod and react-router paths. Reachability depends on APIs actually used by the wallet.

No npm audit fix, package update, or forced major-version change was run. Some automatic suggestions change major compatibility or even suggest older provider versions, so they need a separate compatibility-tested dependency change. Full machine-readable registry results are saved in backend-dependency-audit.json (PowerShell UTF-16LE output).

## Limits and next validation

Injected-wallet and WalletConnect authorization, actual smart-account creation, owner deposits, native/ERC-20 sends, batch sends, final swap execution, validator proposals/activation, and key rotation were not exercised against a signing wallet. Their unit/integration tests pass, but read-only checks cannot prove transaction submission and confirmation end to end. Restore tests use test fixtures and did not read user backups or browser vaults. Bridge remains deliberately preview-only.

## Evidence

- backend-audit-tests.log
- backend-audit-build.log
- backend-readonly.mjs and backend-readonly-results.json
- backend-extended.mjs and backend-extended-results.json
- backend-router-check.mjs
- backend-activity-failure-repro.mjs and backend-activity-failure-repro.json
- backend-dependency-audit.json
