import React, { useEffect, useRef, useState } from 'react';
import { useWallet } from '../context/WalletContext';
import { Alert, Badge, Button, CopyButton } from './ui';
import ConfirmDialog from './ConfirmDialog';
import { hashEip1271Message } from '../utils/eip1271';
import { usesWots, validatorLabel } from '../utils/hybridValidator';
import { isCanceledByUser } from '../utils/userErrors';

export default function Eip1271Card() {
  const wallet = useWallet();
  const { smartAccountAddress, activeChainId, activeValidator, isCorrectChain, isAccountDeployed, isActionLoading } = wallet;
  const [message, setMessage] = useState('Hello from QuantumSafe');
  const [signature, setSignature] = useState('');
  const [signedSnapshot, setSignedSnapshot] = useState(null);
  const [result, setResult] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const scope = `${activeChainId}:${smartAccountAddress}:${activeValidator}`;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  useEffect(() => { setSignature(''); setSignedSnapshot(null); setResult(null); setConfirmation(null); setBusy(''); setError(''); }, [scope]);
  const hash = hashEip1271Message(message);
  const pq = usesWots(activeValidator);
  const ready = isCorrectChain && isAccountDeployed && !!smartAccountAddress && !busy && !isActionLoading;

  const sign = async (snapshot) => {
    setConfirmation(null);
    if (!snapshot || snapshot.scope !== scopeRef.current) return;
    setBusy('sign'); setError(''); setResult(null); setSignature(''); setSignedSnapshot(null);
    try {
      const signed = await wallet.signAccountMessageAction({ message: snapshot.message, confirmedPq: snapshot.pq, expectedMode: snapshot.mode });
      if (scopeRef.current === snapshot.scope) { setSignature(signed.signature); setSignedSnapshot(signed); }
    } catch (err) { if (scopeRef.current === snapshot.scope && !isCanceledByUser(err)) setError(err.shortMessage || err.message); }
    finally { if (scopeRef.current === snapshot.scope) setBusy(''); }
  };
  const verify = async () => {
    const snapshot = scope;
    setBusy('verify'); setError(''); setResult(null);
    try {
      const verified = await wallet.verifyAccountMessageAction({ message, signature: signature.trim() });
      if (scopeRef.current === snapshot) setResult(verified);
    } catch (err) { if (scopeRef.current === snapshot) setError(err.shortMessage || err.message); }
    finally { if (scopeRef.current === snapshot) setBusy(''); }
  };

  return <section className="card mt-24" id="eip1271-demo">
    <div className="row-wrap between"><h3>Sign &amp; verify a message</h3><Badge>{validatorLabel(activeValidator)}</Badge></div>
    <p className="text-muted">Sign a message to prove you own this wallet (free, no gas).</p>
    <label className="field">Message<textarea className="input" rows={3} value={message} disabled={!!busy} onChange={(event) => { setMessage(event.target.value); setResult(null); }} /></label>
    <div className="row-wrap mt-16">
      <Button disabled={!ready || !['ecdsa', 'pq', 'hybrid'].includes(activeValidator) || (pq && (wallet.isLastKeyReserved || wallet.wotsLedgerDamaged || wallet.signaturesLeft <= 0))} loading={busy === 'sign'} onClick={() => {
        const snapshot = { scope, message, mode: activeValidator, pq };
        if (pq) setConfirmation(snapshot); else sign(snapshot);
      }}>Sign message</Button>
      <Button variant="secondary" disabled={!ready || !signature.trim()} loading={busy === 'verify'} onClick={verify}>Verify On-Chain</Button>
    </div>
    {result && <div className="eip1271-result" aria-live="polite"><Alert tone={result.valid ? 'success' : 'error'}
      title={<span>{result.valid ? 'Valid' : 'Invalid'} · <code>{result.magic}</code></span>}>
      {result.valid ? 'This account accepts the message and signature.' : 'This account rejected the message and signature.'}
    </Alert></div>}
    <div className="eip1271-status mt-16">
      <span className="text-sm">{signature
        ? `${signedSnapshot?.signature === signature && signedSnapshot?.hash === hash ? 'Signed' : 'Signature ready'} · ${/^0x(?:[0-9a-f]{2})+$/i.test(signature.trim()) ? (signature.trim().length - 2) / 2 + ' bytes' : 'Check hex'}`
        : 'Ready to sign or paste a signature'}</span>
      <div className="row-wrap"><CopyButton value={hash} label="Copy hash" /><CopyButton value={signature.trim()} label="Copy signature" disabled={!signature.trim()} /></div>
    </div>
    <details className="eip1271-inspect mt-12">
      <summary>Inspect / edit signature hex (tamper test)</summary>
      <div className="stack-sm mt-16">
        <div><span className="field-label">EIP-191 message hash</span><div className="mono text-sm" style={{ overflowWrap: 'anywhere' }}>{hash}</div></div>
        <label className="field">Signature hex<textarea className="input mono" rows={4} value={signature} disabled={!!busy} placeholder="Paste a signature, or sign a message first" onChange={(event) => { setSignature(event.target.value); setResult(null); }} /></label>
        <p className="text-muted text-sm">Edit a character in the message or signature, then verify again.</p>
      </div>
    </details>
    {pq && <p className="text-muted text-sm mt-12">Signing uses 1 local PQ leaf. Verification is read-only. Save a fresh backup after signing.</p>}
    {error && <Alert tone="error">{error}</Alert>}
    <ConfirmDialog open={!!confirmation} title="Consume one leaf to sign this message?" confirmLabel="Use 1 PQ leaf and sign"
      summary={confirmation?.message} steps={[`EIP-191 hash: ${hashEip1271Message(confirmation?.message || '')}`]}
      note="Signing consumes 1 local WOTS leaf so it is never reused. It stays spent even if signing fails afterward. The last leaf remains reserved for rotation."
      onConfirm={() => sign(confirmation)} onCancel={() => setConfirmation(null)} />
  </section>;
}
