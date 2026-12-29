# Local premium wallet UX fixes ? 2026-12-28

Scope: D:\QuantumSafe-local-premium only. No Git operations, deployments or on-chain submissions. Landing page design and original D:\QuantumSafe project were not edited.

Changes:
- Account lookup stage participates in render keys. Completion repaints every direct route, including when a field is focused; drafts remain captured. Retry buttons restart the account-discovery effect rather than merely refreshing balances. Lookup errors remain retryable.
- Automatically reconnected new owners see Welcome after account lookup finishes.
- Core token displays use up to six truncated decimal places. Send/Batch/Swap previews do not display negative remaining balances. Saved tokens missing from the current token table fall back safely for display.
- Wrap/unwrap review and success labels identify the operation. Confirmed swap summaries use receipt-derived output amounts, otherwise a clearly labeled minimum. Transaction details include paid and received amounts. Recent swaps refresh on activity updates.
- Local/chain account-creation activity is merged by transaction hash and type before display and badge calculation.
- Zero-QMS owner wallets see a setup-gas warning and disabled creation button. Unfunded W-OTS+/Hybrid proposals offer Receive before opening a signer. Pending proposals disable other engine choices. Engine names are ECDSA, W-OTS+ and Hybrid.
- Backup Continue requires the saved-file checkbox. Saved-backup acknowledgement is scoped to the encrypted vault contents and survives locking; replacing or adding encrypted key batches invalidates it.
- Settings identifies undeployed accounts as predicted/not created. Compact review balances and receipt identifiers do not split mid-number.

Validation:
- npm test: 500 passed, 0 failed, 45 suites.
- npm run wallet:build: passed; generated wallet.html.
- npm run build: passed. Vite reports chunks over 500 kB; no build errors.
- HTTP GET / and /wallet.html on 127.0.0.1:5178: 200. Served wallet contains the lookup retry, new amount formatter and success labels.
- Dev server restarted on port 5178 and left running for review.

Limitations:
- Browser/native automation host is unavailable in this session. Requested 1440x900 desktop and 390x844 mobile visual checks were not completed.
- On-chain account creation, protection proposals and transactions were not submitted, as requested. Automated tests exercise state transitions, UI handlers and transaction-value preservation with fixtures.
