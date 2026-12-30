# QuantumSafe v3 contracts

This isolated workspace is the live QMS Testnet v3 suite (chain 19480).
The public manifest is [`../../deployments/qms-testnet-v3.json`](../../deployments/qms-testnet-v3.json). See [`../../V3-REPORT.md`](../../V3-REPORT.md) for results.
Do not redeploy or use another network without new authorization.
Do not use legacy deployment scripts or legacy addresses with this version.

```powershell
forge build --offline
forge test --offline
forge test --offline --match-test test_GasComparisonEcdsaWots16Wots64 -vv
```

See [`../../V3-REPORT.md`](../../V3-REPORT.md) for protocol changes, test results, gas measurements,
and frontend migration notes.

No environment file or RPC is required. Test signing identities exist only in memory.
The test-only depth-4 comparator is regenerated with:

```powershell
python script/generate-gas-comparator.py
```

Never broadcast private OTS seeds to `computePublicKeyRoot`; it is an eth_call helper.
All production key generation must run locally with fresh cryptographically random material.
