import React from 'react';
import { formatEther } from 'viem';
import { ZERO_ADDRESS } from '../utils/sessionKeys.js';

export default function SpendingKeySelector({ keys, value, onChange, disabled, primaryOnly = false, symbol }) {
  if (!keys.length) return null;
  const selected = keys.find((key) => key.keyAddress === value);
  const budget = selected ? BigInt(selected.maxTotal) - BigInt(selected.spent) - BigInt(selected.gasReserved || 0) : 0n;
  return <div className="card-soft spending-key-selector mb-16">
    <label>Sign with
      <select className="input mt-8" aria-label="Transfer signer" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        <option value="">Primary key</option>
        {keys.map((key) => <option key={key.keyAddress} value={key.keyAddress}>Spending key ({key.keyAddress.slice(0, 6)}…{key.keyAddress.slice(-4)})</option>)}
      </select>
    </label>
    {primaryOnly ? <p className="text-muted text-sm mb-0">Spending keys support single native QMS transfers only. Batch and token sends use your primary key.</p> : selected ? <p className="text-muted text-sm mb-0">
      Per transfer: {formatEther(selected.maxPerTx)} {symbol} · Remaining: {formatEther(budget > 0n ? budget : 0n)} {symbol}
      {selected.allowedTarget !== ZERO_ADDRESS && <> · Only {selected.allowedTarget.slice(0, 6)}…{selected.allowedTarget.slice(-4)}</>}
    </p> : <p className="text-muted text-sm mb-0">Use your wallet's main security engine, or choose a temporary spending key.</p>}
  </div>;
}
