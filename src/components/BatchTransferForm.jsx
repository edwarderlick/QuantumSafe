import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import React, { useEffect, useRef, useState } from 'react';
import { useWallet } from '../context/WalletContext';
import { AddressCopy, Alert, Badge, Button, ErrorDetails } from './ui';
import ConfirmDialog from './ConfirmDialog';
import ActionTxModal from './ActionTxModal';
import SwapTokenPicker from './SwapTokenPicker';
import TransactionTokenFlow from './TransactionTokenFlow';
import { useTxStages } from '../motion';
import { usesWots } from '../utils/hybridValidator';
import { normalizeBatchRow, normalizeBatchRows, aggregateBatchTotals, validateBatchBalances, pqBatchSavings, batchMetadata } from '../utils/batchTransfer';
import { gasReserveWei, NATIVE_ASSET_ID } from '../utils/tokens';
import { findContactByAddress, findLookalikeContact } from '../utils/addressBook';
import { isCanceledByUser } from '../utils/userErrors';

const initialRows = () => [1, 2].map((id) => ({ id, recipient: '', amount: '', assetId: NATIVE_ASSET_ID }));

export default function BatchTransferForm({ active, tokens = [], contacts = [], onComplete, onBusyChange }) {
  const wallet = useWallet();
  const reduceMotion = useReducedMotion();
  const { smartAccountAddress, activeChainId, activeValidator, nativeSymbol, smartAccountBalanceWei, isCorrectChain, isConnected, isAccountDeployed, useSponsoredSends: isPaymasterSponsored } = wallet;
  const [rows, setRows] = useState(initialRows);
  const nextId = useRef(3);
  const [confirmation, setConfirmation] = useState(null);
  const [error, setError] = useState(null);
  const [modal, setModal] = useState({ open: false, status: 'idle' });
  const busy = modal.status === 'pending';
  const stage = useTxStages(busy, 3, [1800, 4200]);
  const scope = `${activeChainId}:${smartAccountAddress}`;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  useEffect(() => { setRows(initialRows()); nextId.current = 3; setConfirmation(null); setError(null); setModal({ open: false, status: 'idle' }); }, [scope]);
  useEffect(() => { onBusyChange?.(busy); return () => onBusyChange?.(false); }, [busy, onBusyChange]);

  const options = { tokens, nativeSymbol, accountAddress: smartAccountAddress };
  const parsed = rows.map((row, index) => {
    try { return { leg: normalizeBatchRow(row, options, index), error: '' }; }
    catch (err) { return { leg: null, error: err.message }; }
  });
  const validLegs = parsed.map((p) => p.leg).filter(Boolean);
  let totals = [], fundsError = '';
  try {
    totals = aggregateBatchTotals(validLegs);
    const tokenBalances = Object.fromEntries(tokens.map((t) => [t.address.toLowerCase(), t.balance ?? 0n]));
    validateBatchBalances(validLegs, { nativeBalance: smartAccountBalanceWei ?? 0n, tokenBalances,
      gasReserve: gasReserveWei(usesWots(activeValidator)), sponsored: isPaymasterSponsored });
  } catch (err) { fundsError = err.message; }
  const valid = validLegs.length === rows.length && !fundsError;
  const savings = pqBatchSavings(rows.length, activeValidator);
  const update = (id, patch) => { setRows((previous) => previous.map((row) => row.id === id ? { ...row, ...patch } : row)); setError(null); };
  const review = () => {
    try {
      const legs = normalizeBatchRows(rows, options);
      if (fundsError) throw new Error(fundsError);
      setConfirmation({ scope, rows: rows.map(({ id, ...row }) => row), batch: batchMetadata(legs) });
    } catch (err) { setError(err); }
  };
  const submit = async () => {
    const snapshot = confirmation;
    setConfirmation(null);
    if (!snapshot || snapshot.scope !== scopeRef.current) return;
    setModal({ open: true, status: 'pending', batch: snapshot.batch });
    try {
      const result = await wallet.sendBatchTransferAction({ rows: snapshot.rows, usePaymaster: isPaymasterSponsored });
      if (snapshot.scope !== scopeRef.current) return;
      setModal({ open: true, status: 'success', result, batch: result.batch });
      onComplete?.();
    } catch (err) {
      if (snapshot.scope !== scopeRef.current) return;
      if (isCanceledByUser(err)) setModal({ open: false, status: 'idle' });
      else setModal({ open: true, status: 'error', error: err, batch: snapshot.batch });
    }
  };

  return (
    <div style={{ display: active ? undefined : 'none' }}>
      <div className="grid grid-main">
        <section className="card">
          <div className="row-wrap between"><h3>Batch recipients</h3><Badge>{rows.length} / 10 rows</Badge></div>
          <p className="text-muted">Send to 2–10 wallets in one transaction.</p>
          <div className="stack-sm">
            <AnimatePresence initial={false}>
            {rows.map((row, index) => {
              const saved = findContactByAddress(row.recipient, smartAccountAddress);
              const lookalike = !saved ? findLookalikeContact(row.recipient, contacts, smartAccountAddress) : null;
              return (
                <motion.div key={row.id} layout="position" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: reduceMotion ? 0 : 0.2 }} style={{ overflow: 'hidden', minWidth: 0 }}>
                <div className="card-soft batch-recipient" aria-busy={busy}>
                  <div className="row-wrap between batch-recipient-head">
                    <strong>Recipient {index + 1}</strong>
                    <span title={rows.length <= 2 ? 'Minimum 2 recipients' : 'Remove recipient ' + (index + 1)}>
                      <button type="button" className="batch-remove" aria-label={rows.length <= 2 ? 'Minimum 2 recipients' : 'Remove recipient ' + (index + 1)} disabled={rows.length <= 2 || busy}
                        onClick={() => setRows((previous) => previous.length > 2 ? previous.filter((item) => item.id !== row.id) : previous)}>
                        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
                      </button>
                    </span>
                  </div>
                  {contacts.length > 0 && <div className="chips contact-chips">{contacts.map((contact) => <button type="button" disabled={busy} className={'chip' + (saved?.id === contact.id ? ' is-on' : '')} key={contact.id} onClick={() => update(row.id, { recipient: contact.address })}>{contact.name}</button>)}</div>}
                  <label className="field-label" htmlFor={`batch-recipient-${row.id}`}>Recipient address</label>
                  <input id={`batch-recipient-${row.id}`} className="input mono" disabled={busy} value={row.recipient} placeholder="0x…" autoComplete="off" spellCheck={false} onChange={(event) => update(row.id, { recipient: event.target.value })} />
                  {saved && <Badge tone="green">Saved contact: {saved.name}</Badge>}
                  {lookalike && <Alert tone="warn" title="This address looks like a saved contact">It matches the first and last characters of <strong>{lookalike.name}</strong> (<AddressCopy value={lookalike.address} />) but is a different address. Check the middle characters before sending.</Alert>}
                  <div className="grid grid-2 mt-12">
                    <div className="batch-asset-field"><label htmlFor={`batch-asset-${row.id}`}>Asset</label><SwapTokenPicker id={`batch-asset-${row.id}`} label={`Recipient ${index + 1} asset`} disabled={busy}
                      token={row.assetId === NATIVE_ASSET_ID ? { address: 'native', symbol: nativeSymbol, decimals: 18 } : tokens.find((token) => token.address.toLowerCase() === row.assetId.toLowerCase())}
                      assets={[{ address: 'native', symbol: nativeSymbol, name: 'Native token', decimals: 18, balance: smartAccountBalanceWei ?? 0n }, ...tokens]}
                      onChange={(assetId) => update(row.id, { assetId, amount: '' })} /></div>
                    <label>Amount<input className="input" disabled={busy} value={row.amount} inputMode="decimal" autoComplete="off" placeholder="0.00" onChange={(event) => update(row.id, { amount: event.target.value })} /></label>
                  </div>
                  {(row.recipient || row.amount) && parsed[index].error && <p className="text-red text-sm">{parsed[index].error}</p>}
                </div>
                </motion.div>
              );
            })}
            </AnimatePresence>
          </div>
          <Button variant="outline" className="mt-16" disabled={rows.length >= 10 || busy} onClick={() => setRows((previous) => [...previous, { id: nextId.current++, recipient: '', amount: '', assetId: NATIVE_ASSET_ID }])}>Add recipient</Button>
        </section>
        <section className="card" style={{ alignSelf: 'start' }}>
          <h3>Review batch</h3>
          <div className="kv">{totals.map((total) => <div className="kv-row" key={total.assetId}><span>{total.symbol}{total.tokenAddress && <span className="text-muted"> <AddressCopy value={total.tokenAddress} /></span>}</span><strong>{total.amount}</strong></div>)}</div>
          {!totals.length && <p className="text-muted">Totals appear as you enter valid recipients and amounts.</p>}
          <p className="mt-16"><Badge tone={usesWots(activeValidator) ? 'green' : 'amber'}>{usesWots(activeValidator) ? `Uses 1 PQ leaf (saves ${savings.leavesSaved} leaves)` : 'Standard wallet signing'}</Badge></p>
          <p className="text-muted text-sm">Temporary spending keys work with single sends only.</p>
          {fundsError && <Alert tone="warn">{fundsError}</Alert>}
          {usesWots(activeValidator) && wallet.isLastKeyReserved && <Alert tone="warn">The last PQ leaf is reserved for rotation. Start a new key batch first.</Alert>}
          {error && <Alert tone="error"><ErrorDetails error={error} /></Alert>}
          <Button block className="mt-16" disabled={!valid || !isConnected || !isAccountDeployed || !isCorrectChain || busy || wallet.isActionLoading || (usesWots(activeValidator) && (wallet.isLastKeyReserved || wallet.wotsLedgerDamaged || wallet.signaturesLeft <= 0))} onClick={review}>Review {rows.length} recipients</Button>
          <p className="text-muted text-sm">We check the transfers before you sign.</p>
        </section>
      </div>
      <ConfirmDialog open={!!confirmation} title="Confirm batch send" confirmLabel="Sign and send batch" busy={busy}
        summary={`Totals: ${(confirmation?.batch.totals || []).map((total) => `${total.amount} ${total.symbol}`).join(' + ')}`}
        steps={(confirmation?.batch.rows || []).map((row, i) => <span key={i}><strong>{row.amount} {row.symbol}</strong> to <span className="mono" style={{ overflowWrap: 'anywhere' }}>{row.recipient}</span>{row.tokenAddress && <> · token <AddressCopy value={row.tokenAddress} /></>}</span>)}
        note={usesWots(activeValidator) ? 'This signs one UserOp using one PQ leaf. Review every full address. Clear any earlier pending operation before changing the batch.' : 'All recipients are included in one signed UserOp. Review every full address.'}
        onConfirm={submit} onCancel={() => setConfirmation(null)} />
      <ActionTxModal open={modal.open} status={modal.status} stage={stage} id="batch-send-tx-modal" error={modal.error}
        pendingTitle="Sending batch" pendingNote="Checking the ordered batch and signing one UserOperation." walletCue="Approve any primary-signature prompt, then approve handleOps in your wallet."
        steps={[{ label: 'Checking and signing batch', sub: 'Preflight before a new PQ leaf is revealed' }, { label: 'Submitting one UserOp', sub: 'Approve handleOps in your wallet' }, { label: 'Confirming all transfers', sub: 'Waiting for the receipt' }]}
        successTitle={modal.result?.batchUnconfirmed ? 'Batch token movements unconfirmed' : 'Batch sent'}
        successVisual={<TransactionTokenFlow tokens={(modal.batch?.totals || []).map((total) => ({ address: total.tokenAddress || 'native', symbol: total.symbol }))} />}
        note={modal.result?.batchUnconfirmed ? 'The UserOp mined, but token movements could not be verified. Check the receipt before retrying.' : ''}
        rows={(modal.batch?.rows || []).map((row, i) => ({ label: `Recipient ${i + 1}`, value: `${row.amount} ${row.symbol} to ${row.recipient}` }))}
        txHash={modal.result?.txHash} userOpHash={modal.result?.userOpHash} onClose={() => setModal({ open: false, status: 'idle' })} />
    </div>
  );
}
