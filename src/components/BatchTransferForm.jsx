import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatUnits } from 'viem';
import { useNavigate } from 'react-router-dom';
import { useWallet } from '../context/WalletContext';
import { ErrorDetails } from './ui';
import ActionTxModal from './ActionTxModal';
import { PremiumIcon, PremiumPicker, PremiumTokenMark } from './PremiumSurface';
import { useTxStages } from '../motion';
import { usesWots, validatorLabel } from '../utils/hybridValidator';
import {
  normalizeBatchRow,
  normalizeBatchRows,
  aggregateBatchTotals,
  validateBatchBalances,
  pqBatchSavings,
  batchMetadata,
} from '../utils/batchTransfer';
import { gasReserveWei, NATIVE_ASSET_ID } from '../utils/tokens';
import { findContactByAddress, findLookalikeContact } from '../utils/addressBook';
import { isCanceledByUser } from '../utils/userErrors';

const initialRows = () => [1, 2].map((id) => ({ id, recipient: '', amount: '', assetId: NATIVE_ASSET_ID }));
const short = (v) => (v ? `${v.slice(0, 6)}…${v.slice(-4)}` : '');
const fmtNum = (val, dec = 18) => {
  const n = Number(formatUnits(val ?? 0n, dec));
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('en-US', { maximumFractionDigits: dec > 6 ? 4 : dec });
};

export default function BatchTransferForm({ active, tokens = [], contacts = [], onComplete, onBusyChange }) {
  const wallet = useWallet();
  const navigate = useNavigate();
  const {
    smartAccountAddress,
    activeChainId,
    activeValidator,
    nativeSymbol,
    smartAccountBalanceWei,
    isCorrectChain,
    isConnected,
    isAccountDeployed,
    useSponsoredSends: isPaymasterSponsored,
    openModal,
    chainConfig,
  } = wallet;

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

  useEffect(() => {
    setRows(initialRows());
    nextId.current = 3;
    setConfirmation(null);
    setError(null);
    setModal({ open: false, status: 'idle' });
  }, [scope]);

  useEffect(() => {
    onBusyChange?.(busy);
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);

  const allAssets = [
    {
      address: NATIVE_ASSET_ID,
      symbol: nativeSymbol || chainConfig.symbol || 'QMS',
      name: chainConfig.name || 'QMS',
      decimals: 18,
      balance: smartAccountBalanceWei ?? 0n,
    },
    ...tokens,
  ];

  const options = { tokens, nativeSymbol, accountAddress: smartAccountAddress };
  const parsed = rows.map((row, index) => {
    try {
      return { leg: normalizeBatchRow(row, options, index), error: '' };
    } catch (err) {
      return { leg: null, error: err.message };
    }
  });
  const validLegs = parsed.map((p) => p.leg).filter(Boolean);

  let totals = [];
  let fundsError = '';
  try {
    totals = aggregateBatchTotals(validLegs);
    const tokenBalances = Object.fromEntries(tokens.map((t) => [t.address.toLowerCase(), t.balance ?? 0n]));
    validateBatchBalances(validLegs, {
      nativeBalance: smartAccountBalanceWei ?? 0n,
      tokenBalances,
      gasReserve: gasReserveWei(usesWots(activeValidator)),
      sponsored: isPaymasterSponsored,
    });
  } catch (err) {
    fundsError = err.message;
  }

  const valid = validLegs.length === rows.length && !fundsError;
  const savings = pqBatchSavings(rows.length, activeValidator);

  const update = (id, patch) => {
    setRows((previous) => previous.map((row) => (row.id === id ? { ...row, ...patch } : row)));
    setError(null);
  };

  const addRow = () => {
    if (rows.length >= 10) return;
    setRows((prev) => [...prev, { id: nextId.current++, recipient: '', amount: '', assetId: NATIVE_ASSET_ID }]);
  };

  const removeRow = (id) => {
    if (rows.length <= 2) return;
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  const review = () => {
    if (!isConnected) return openModal();
    if (!isAccountDeployed) return navigate('/create-account');
    if (!isCorrectChain) return wallet.switchToChain(activeChainId);
    try {
      const legs = normalizeBatchRows(rows, options);
      if (fundsError) throw new Error(fundsError);
      setConfirmation({ scope, rows: rows.map(({ id, ...row }) => row), batch: batchMetadata(legs), totals });
    } catch (err) {
      setError(err);
    }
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

  if (!active) return null;

  const portalRoot = document.querySelector('.premium-wallet-root') || document.body;

  return (
    <>
      <div className="form-wrap">
        <section className="sheet pad">
          <div className="h-row" style={{ marginBottom: 4 }}>
            <h3>Recipients</h3>
            <span className="tag n">{rows.length} / 10</span>
          </div>

          <div id="rows">
            {rows.map((row, idx) => {
              const token = allAssets.find((a) => a.address.toLowerCase() === row.assetId.toLowerCase()) || allAssets[0];
              const contact = row.recipient ? findContactByAddress(contacts, row.recipient) : null;
              const lookalike = row.recipient ? findLookalikeContact(contacts, row.recipient) : null;
              return (
                <div className="recip" key={row.id} style={{ animationDelay: `${idx * 35}ms` }}>
                  <div className="rh">
                    <span>Recipient {idx + 1}{contact ? ` · ${contact.name}` : ''}</span>
                    {rows.length > 2 ? (
                      <button type="button" className="rm" onClick={() => removeRow(row.id)}>Remove</button>
                    ) : (
                      <span className="rm" />
                    )}
                  </div>
                  <div className="inp">
                    <input
                      className="mono"
                      placeholder="0x... address"
                      value={row.recipient}
                      spellCheck={false}
                      onChange={(e) => update(row.id, { recipient: e.target.value })}
                    />
                  </div>
                  {lookalike && (
                    <div className="err show" style={{ marginTop: 4 }}>
                      Looks similar to saved contact "{lookalike.name}" ({short(lookalike.address)}). Double-check every character.
                    </div>
                  )}
                  <div className="grid2">
                    <div>
                      <PremiumPicker
                        token={token}
                        assets={allAssets}
                        label={`Recipient ${idx + 1} token`}
                        onChange={(picked) => update(row.id, { assetId: picked.address })}
                      />
                    </div>
                    <div className="inp">
                      <input
                        inputMode="decimal"
                        placeholder="0.00"
                        value={row.amount}
                        onChange={(e) => update(row.id, { amount: e.target.value.replace(/[^0-9.]/g, '') })}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <button type="button" className="add-row" onClick={addRow} disabled={rows.length >= 10}>
            + Add recipient
          </button>

          {((validLegs.length > 0 && fundsError) || error) && (
            <div className="err show" style={{ marginBottom: 12 }}>
              {(validLegs.length > 0 && fundsError) || error?.message || 'Check every recipient and amount.'}
              {error && <ErrorDetails error={error} />}
            </div>
          )}

          <button
            type="button"
            className="btn primary block"
            disabled={busy || (isConnected && isAccountDeployed && isCorrectChain && !valid)}
            onClick={review}
          >
            {!isConnected
              ? 'Connect wallet'
              : !isAccountDeployed
                ? 'Create smart account'
                : !isCorrectChain
                  ? `Switch to ${chainConfig.name}`
                  : 'Review batch'}
          </button>
        </section>

        <aside className="col">
          <section className="sheet pad aside-card">
            <h3>Batch summary</h3>
            <p className="note">All recipients. One transaction. One key.</p>
            <div className="details" style={{ borderTop: 0, marginTop: 8, paddingTop: 0 }}>
              <div className="d"><span>Recipients</span><b>{rows.length}</b></div>
              {totals.map((t) => (
                <div className="d" key={t.assetId}>
                  <span>Total {t.symbol}</span>
                  <b>{fmtNum(t.amountWei, t.decimals)} {t.symbol}</b>
                </div>
              ))}
              <div className="d"><span>Signatures needed</span><b>1</b></div>
            </div>
            {savings?.saved > 0 && (
              <p className="note" style={{ marginTop: 8 }}>
                One signature. {savings.saved} extra {savings.saved === 1 ? 'key' : 'keys'} kept for later.
              </p>
            )}
            <div className="preview-mini">
              <div className="h">Balance preview</div>
              {totals.length > 0 ? (
                <div>
                  {totals.map((t) => {
                    const asset = allAssets.find((a) => a.address.toLowerCase() === t.assetId.toLowerCase()) || allAssets[0];
                    const before = asset?.balance ?? 0n;
                    const after = before > t.amountWei ? before - t.amountWei : 0n;
                    return (
                      <div className="m-row" key={t.assetId}>
                        <div className="m-tk"><PremiumTokenMark token={asset} /><b>{t.symbol}</b></div>
                        <div className="m-val">
                          <b className="out">−{fmtNum(t.amountWei, t.decimals)} {t.symbol}</b>
                          <small>After: {fmtNum(after, t.decimals)} {t.symbol}</small>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="empty">Add amounts to see the changes.</div>
              )}
            </div>
          </section>
        </aside>
      </div>

      {confirmation && createPortal(
        <div className="overlay open" onMouseDown={(e) => e.target === e.currentTarget && setConfirmation(null)}>
          <div className="modal wide" data-review="batch" role="dialog" aria-modal="true" aria-labelledby="batch-review-title">
            <div className="m-head">
              <h2 id="batch-review-title">Review batch send</h2>
              <button type="button" className="x" onClick={() => setConfirmation(null)} aria-label="Close">
                <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
            <div className="m-body">
              <p className="m-sub">Check every recipient and balance change below. Nothing is signed yet.</p>
              <div className="bc">
                <div className="bc-h"><b>Balance changes</b><span>{confirmation.rows.length} recipients · 1 signature</span></div>
                <div className="bc-cols"><span>Asset</span><span>Change</span><span>After</span></div>
                {confirmation.totals.map((t) => {
                  const asset = allAssets.find((a) => a.address.toLowerCase() === t.assetId.toLowerCase()) || allAssets[0];
                  const before = asset?.balance ?? 0n;
                  const after = before > t.amountWei ? before - t.amountWei : 0n;
                  return (
                    <div className="bc-row" key={t.assetId}>
                      <div className="tk">
                        <PremiumTokenMark token={asset} />
                        <div><b>{asset?.name || t.symbol}</b><small>Now {fmtNum(before, t.decimals)} {t.symbol}</small></div>
                      </div>
                      <div className="dlt out">−{fmtNum(t.amountWei, t.decimals)} {t.symbol}</div>
                      <div className="after">{fmtNum(after, t.decimals)} {t.symbol}</div>
                    </div>
                  );
                })}
              </div>
              <div className="fee-grid">
                <div><small>Network</small><b>{chainConfig.name}</b></div>
                <div><small>Gas</small><b>{isPaymasterSponsored ? 'Sponsored' : `Paid in ${nativeSymbol}`}</b></div>
              </div>
              <div className="sign-note">
                <PremiumIcon name="shield" size={16} />
                <span>Signed with {validatorLabel(activeValidator)}.{usesWots(activeValidator) ? ' Uses 1 one-time signature for the entire batch.' : ''}</span>
              </div>
              <div className="m-actions">
                <button type="button" className="btn ghost" onClick={() => setConfirmation(null)}>Cancel</button>
                <button type="button" className="btn primary" id="signBtn" onClick={submit}>Confirm &amp; sign batch</button>
              </div>
            </div>
          </div>
        </div>,
        portalRoot
      )}

      <ActionTxModal
        open={modal.open}
        status={modal.status}
        stage={stage}
        title="Batch send"
        result={modal.result}
        error={modal.error}
        onClose={() => setModal({ open: false, status: 'idle' })}
      />
    </>
  );
}
