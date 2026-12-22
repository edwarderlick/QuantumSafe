import React, { useCallback, useEffect, useRef, useState } from 'react';
import { formatUnits, getAddress, isAddress } from 'viem';
import { useWallet } from '../context/WalletContext';
import { getPublicClient } from '../contracts/accountService';
import { listWalletTokens } from '../utils/tokens';
import { QWAP, QWAP_APPROVAL_ABI, isQwapSupportedChain } from '../utils/qwap';
import { usesWots } from '../utils/hybridValidator';
import { isCanceledByUser } from '../utils/userErrors';
import { AddressCopy, Alert, Badge, Button } from './ui';
import ActionTxModal from './ActionTxModal';
import ConfirmDialog from './ConfirmDialog';
import { SwapTokenLogo } from './SwapTokenPicker';
import { useTxStages } from '../motion';

export default function TokenApprovalsCard() {
  const wallet = useWallet();
  const { activeChainId, smartAccountAddress, isAccountDeployed, isCorrectChain, isActionLoading, lastTxHash } = wallet;
  const [spender, setSpender] = useState(''), [checkedSpender, setCheckedSpender] = useState('');
  const [rows, setRows] = useState([]), [loading, setLoading] = useState(false), [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState(null), [modal, setModal] = useState({ open: false, status: 'idle' });
  const scope = `${activeChainId}:${smartAccountAddress}`, scopeRef = useRef(scope); scopeRef.current = scope;
  const refreshSequence = useRef(0), busy = modal.status === 'pending';
  const stage = useTxStages(busy, 3, [1500, 3500]);
  const supported = isQwapSupportedChain(activeChainId);
  useEffect(() => { setRows([]); setSpender(''); setCheckedSpender(''); setConfirmation(null); setModal({ open: false, status: 'idle' }); }, [scope]);
  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    if (!supported || !smartAccountAddress || !isAccountDeployed) { setRows([]); return; }
    setLoading(true); setError('');
    const spenders = [...new Set([QWAP.router, checkedSpender].filter(Boolean).map((address) => address.toLowerCase()))];
    const tokens = listWalletTokens(activeChainId, smartAccountAddress), client = getPublicClient(activeChainId);
    const results = await Promise.all(tokens.flatMap((token) => spenders.map(async (spenderAddress) => {
      try {
        const allowance = await client.readContract({ address: token.address, abi: QWAP_APPROVAL_ABI, functionName: 'allowance', args: [smartAccountAddress, getAddress(spenderAddress)] });
        return { token, spender: getAddress(spenderAddress), allowance };
      } catch { return null; }
    })));
    if (sequence !== refreshSequence.current) return;
    setRows(results.filter((row) => row && row.allowance > 0n));
    if (results.some((row) => !row)) setError('Some approvals could not be read. Refresh to try again.');
    setLoading(false);
  }, [activeChainId, smartAccountAddress, isAccountDeployed, supported, checkedSpender]);
  useEffect(() => { refresh(); return () => { ++refreshSequence.current; }; }, [refresh, lastTxHash]);
  const run = async () => {
    const row = confirmation;
    if (!row) return;
    const actionScope = scopeRef.current;
    setConfirmation(null); setModal({ open: true, status: 'pending' });
    try {
      const result = await wallet.revokeTokenApprovalAction({ tokenAddress: row.token.address, spender: row.spender });
      if (scopeRef.current === actionScope) { setModal({ open: true, status: 'success', result }); await refresh(); }
    } catch (cause) { if (scopeRef.current === actionScope) setModal(isCanceledByUser(cause) ? { open: false, status: 'idle' } : { open: true, status: 'error', error: cause }); }
  };
  return <section className="card" id="token-approvals-card">
    <div className="card-title"><h3>Token approvals</h3><Badge>Permissions</Badge></div>
    <p className="text-muted">See which contracts can spend your tokens. Revoke access at any time.</p>
    {!supported ? <Alert tone="info">Available on QMS Testnet.</Alert> : !isAccountDeployed ? <p className="text-muted">Create your smart account first to manage token approvals.</p> : <>
      <form className="stack-sm" onSubmit={(event) => {
        event.preventDefault();
        if (!isAddress(spender.trim(), { strict: false }) || /^0x0{40}$/i.test(spender.trim())) { setError('Enter a valid spender address.'); return; }
        setCheckedSpender(getAddress(spender.trim()));
      }}><label>Check another spender<input className="input mt-8" value={spender} onChange={(event) => setSpender(event.target.value)} placeholder="0x… contract address" /></label><div className="row-wrap"><Button type="submit" size="sm" variant="secondary" disabled={loading || busy}>Check spender</Button><Button size="sm" variant="secondary" disabled={loading || busy} onClick={refresh}>Refresh</Button></div></form>
      {error && <Alert tone="warn">{error}</Alert>}
      {loading ? <p className="text-muted">Checking approvals…</p> : rows.length === 0 && !error ? <p className="text-muted">No active token approvals</p> : null}
      <div className="stack-sm mt-16">{rows.map((row) => <div className="card-soft approval-row" key={`${row.token.address}:${row.spender}`}>
        <div><div className="approval-token-heading"><SwapTokenLogo token={row.token} /><strong>{row.token.symbol}</strong></div><p className="text-muted text-sm">{row.spender.toLowerCase() === QWAP.router.toLowerCase() ? 'QWAP Router' : 'Custom spender'} · <AddressCopy value={row.spender} /></p><span>{row.allowance >= 2n ** 255n ? 'Unlimited' : formatUnits(row.allowance, row.token.decimals)} {row.token.symbol}</span></div>
        <Button size="sm" variant="outline" disabled={busy || isActionLoading || !isCorrectChain || !!wallet.pendingUserOp || (usesWots(wallet.activeValidator) && (wallet.wotsLedgerDamaged || wallet.isLastKeyReserved || wallet.signaturesLeft <= 0))} onClick={() => setConfirmation(row)}>Revoke</Button>
      </div>)}</div>
      <p className="text-muted text-sm">Checks QWAP Router and your chosen spender. Revoking uses your primary validator{usesWots(wallet.activeValidator) ? ' and 1 PQ leaf' : ''}; network fees apply.</p>
    </>}
    <ConfirmDialog id="approval-revoke-confirm" open={!!confirmation} title={`Revoke ${confirmation?.token.symbol || 'token'} approval?`} summary="This contract will no longer be allowed to spend this token from your smart account." confirmLabel="Revoke approval" onConfirm={run} onCancel={() => setConfirmation(null)} />
    <ActionTxModal id="approval-revoke-tx" open={modal.open} status={modal.status} stage={stage} error={modal.error} onClose={() => setModal({ open: false, status: 'idle' })} pendingTitle="Revoking token approval" successTitle="Approval revoked" txHash={modal.result?.txHash} userOpHash={modal.result?.userOpHash} steps={[{ label: 'Primary signature', sub: 'Approve with your active validator' }, { label: 'Submitting', sub: 'Sending revoke to QMS Testnet' }, { label: 'Confirming', sub: 'Waiting for the receipt' }]} />
  </section>;
}
