import React, { useEffect, useRef, useState } from 'react';
import { formatEther, parseEther } from 'viem';
import { useWallet } from '../context/WalletContext';
import { AddressCopy, Alert, Badge, Button } from './ui';
import ConfirmDialog from './ConfirmDialog';
import ActionTxModal from './ActionTxModal';
import { useTxStages } from '../motion';
import { isCanceledByUser } from '../utils/userErrors';
import { validateSessionPolicy, ZERO_ADDRESS } from '../utils/sessionKeys';
import { createSessionKeyAndRefresh } from '../utils/securityUi.js';

export default function SessionKeysCard() {
  const wallet = useWallet();
  const { sessionKeysSupported, sessionKeys = [], nativeSymbol, smartAccountAddress, activeChainId, isCorrectChain, isActionLoading } = wallet;
  const [perTx, setPerTx] = useState('0.01');
  const [total, setTotal] = useState('0.05');
  const [hours, setHours] = useState('1');
  const [target, setTarget] = useState('');
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [modal, setModal] = useState({ open: false, status: 'idle' });
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const scope = `${activeChainId}:${smartAccountAddress}`;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const stage = useTxStages(modal.status === 'pending', 3, [1400, 3200]);
  useEffect(() => {
    setConfirm(null); setModal({ open: false, status: 'idle' }); setError('');
  }, [smartAccountAddress, activeChainId]);
  useEffect(() => { const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000); return () => clearInterval(timer); }, []);

  const prepare = (event) => {
    event.preventDefault();
    setError('');
    try {
      const start = Math.floor(Date.now() / 1000);
      const duration = Math.floor(Number(hours) * 3600);
      const policy = validateSessionPolicy({ validAfter: start, validUntil: start + duration,
        maxPerTx: parseEther(perTx), maxTotal: parseEther(total), allowedTarget: target.trim() || ZERO_ADDRESS }, smartAccountAddress, start);
      setConfirm({ kind: 'create', policy });
    } catch (err) { setError(err.message); }
  };

  const run = async () => {
    const action = confirm;
    if (!action) return;
    const actionScope = scopeRef.current;
    setConfirm(null);
    setModal({ open: true, status: 'pending', kind: action.kind });
    try {
      const result = action.kind === 'create' ? await createSessionKeyAndRefresh(wallet, action.policy, () => {
        if (scopeRef.current !== actionScope) return;
        setPerTx(''); setTotal(''); setHours(''); setTarget('');
      })
        : action.kind === 'revoke' ? await wallet.revokeSessionKeyAction(action.keyAddress)
        : await wallet.clearSessionKeyLocallyAction(action.keyAddress);
      if (scopeRef.current === actionScope) setModal({ open: true, status: 'success', kind: action.kind, result });
    } catch (err) {
      if (scopeRef.current !== actionScope) return;
      if (isCanceledByUser(err)) setModal({ open: false, status: 'idle' });
      else setModal({ open: true, status: 'error', kind: action.kind, error: err });
    }
  };

  return (
    <section className="card mt-24" id="session-keys-card">
      <div className="row-wrap between"><h3>Temporary spending keys</h3><Badge>{sessionKeysSupported ? 'Single native sends' : 'Available with v2 wallets'}</Badge></div>
      <p className="text-muted">Create a temporary spending key with strict limits.</p>
      <details className="disclosure"><summary>How spending keys work</summary><Alert tone="info" title="Browser-local spending key">
        The secret stays in this tab's session storage and disappears when the tab closes. Public key metadata stays on this browser for revocation. Clear locally removes the secret; only Revoke disables it on-chain. Limits include native transfers and conservatively reserved gas for self-funded UserOps. Your connected wallet still pays the outer transaction gas.
      </Alert></details>
      {!sessionKeysSupported ? <p className="text-muted mt-16">Create your smart account first to set up temporary spending keys.</p> : (
        <>
          <form onSubmit={prepare} className="stack-sm mt-16">
            <div className="grid grid-2">
              <label>Per-transfer limit ({nativeSymbol})<input className="input" inputMode="decimal" value={perTx} placeholder="0.01" onChange={(e) => setPerTx(e.target.value)} required /></label>
              <label>Total budget ({nativeSymbol})<input className="input" inputMode="decimal" value={total} placeholder="0.05" onChange={(e) => setTotal(e.target.value)} required /></label>
              <label>Duration (hours, up to 720)<input className="input" type="number" min="0.0167" max="720" step="any" value={hours} placeholder="1" onChange={(e) => setHours(e.target.value)} required /></label>
              <label>Optional recipient<input className="input" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="0x… or any non-self recipient" /></label>
            </div>
            {error && <Alert tone="error">{error}</Alert>}
            <Button type="submit" disabled={!isCorrectChain || isActionLoading || modal.status === 'pending'}>Create spending key</Button>
          </form>
          <div className="stack-sm mt-16">
            {modal.result?.sessionRefreshFailed && <Alert tone="info">The key was authorized. Refresh the list to load its latest status.<Button size="sm" variant="secondary" onClick={() => wallet.refreshSessionKeysAction()}>Refresh list</Button></Alert>}
            {sessionKeys.length === 0 && <p className="text-muted">No session keys recorded in this browser.</p>}
            {sessionKeys.map((session) => {
              const status = session.readError ? 'Could not read on-chain state' : !session.active ? (session.validUntil ? 'Revoked' : 'Not authorized') : now > session.validUntil ? 'Expired' : now < session.validAfter ? 'Scheduled' : 'Active';
              return (
                <div className="card-soft" key={session.keyAddress} style={{ padding: 16 }}>
                  <div className="row-wrap between"><AddressCopy value={session.keyAddress} /><Badge>{status}</Badge></div>
                  {!session.readError && session.validUntil > 0 && <>
                    <p className="text-muted text-sm">Per transfer: {formatEther(session.maxPerTx)} {nativeSymbol} · Total: {formatEther(session.maxTotal)} {nativeSymbol} · Transferred: {formatEther(session.spent)} {nativeSymbol} · Gas reserved: {formatEther(session.gasReserved)} {nativeSymbol}</p>
                    <p className="text-muted text-sm">Expires {new Date(session.validUntil * 1000).toLocaleString()} · {session.allowedTarget === ZERO_ADDRESS ? 'Any non-self recipient' : `Only ${session.allowedTarget.slice(0, 6)}…${session.allowedTarget.slice(-4)}`}</p>
                  </>}
                  {!session.hasPrivateKey && <p className="text-muted text-sm">The secret is no longer present in this tab. You can still revoke with your primary validator.</p>}
                  <div className="row-wrap mt-8">
                    {session.active && <Button size="sm" variant="outline" disabled={!isCorrectChain || !session.active || isActionLoading || modal.status === 'pending'} onClick={() => setConfirm({ kind: 'revoke', keyAddress: session.keyAddress })}>Revoke on-chain</Button>}
                    <Button size="sm" variant="secondary" disabled={!session.hasPrivateKey || modal.status === 'pending'} onClick={() => setConfirm({ kind: 'clear', keyAddress: session.keyAddress })}>Clear locally</Button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      <ConfirmDialog open={!!confirm} title={confirm?.kind === 'create' ? 'Authorize scoped session key?' : confirm?.kind === 'revoke' ? 'Revoke this session on-chain?' : 'Clear this tab’s session secret?'}
        summary={confirm?.kind === 'create' ? `Allow native transfers up to ${formatEther(confirm.policy.maxPerTx)} ${nativeSymbol} each, with a total budget of ${formatEther(confirm.policy.maxTotal)} ${nativeSymbol}.` : confirm?.kind === 'revoke' ? 'Approve with your primary validator. The key stops working as soon as revocation mines.' : 'This removes the local spending secret and retains the public entry for later revocation. The on-chain key remains authorized until revoked or expired.'}
        confirmLabel={confirm?.kind === 'clear' ? 'Clear secret locally' : 'Continue'} onConfirm={run} onCancel={() => setConfirm(null)} />
      <ActionTxModal open={modal.open} status={modal.status} stage={stage} error={modal.error} id="session-key-tx-modal"
        steps={[{ label: 'Primary authorization', sub: 'Approve with the active validator' }, { label: 'Submitting UserOp', sub: 'Sending to EntryPoint' }, { label: 'Confirming', sub: 'Waiting for the receipt' }]}
        pendingTitle={modal.kind === 'revoke' ? 'Revoking session key' : 'Authorizing session key'}
        successTitle={modal.kind === 'clear' ? 'Local secret cleared' : modal.kind === 'revoke' ? 'Session key revoked' : 'Session key authorized'}
        txHash={modal.result?.txHash} userOpHash={modal.result?.userOpHash} onClose={() => setModal({ open: false, status: 'idle' })} />
    </section>
  );
}
