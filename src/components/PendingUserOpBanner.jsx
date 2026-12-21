import React, { useState } from 'react';
import { useWallet } from '../context/WalletContext';
import { Alert, AddressCopy, Badge, Button, ErrorDetails } from './ui';
import ActionTxModal from './ActionTxModal';
import { useTxStages } from '../motion';
import { describePendingUserOp } from '../utils/pendingUserOp';
import { findContactByAddress } from '../utils/addressBook';
import { humanizeUserError, isCanceledByUser } from '../utils/userErrors';
import { relativeTime } from '../utils/activityLog';

export default function PendingUserOpBanner() {
  const wallet = useWallet();
  const {
    pendingUserOp,
    resendPendingUserOpAction,
    abandonPendingUserOpAction,
    nativeSymbol,
    isActionLoading,
    chainConfig,
    smartAccountAddress,
  } = wallet;
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);
  const [confirmAbandon, setConfirmAbandon] = useState(false);
  const [resendModal, setResendModal] = useState({ open: false, status: 'pending', info: null, result: null, error: null });
  const resendStage = useTxStages(resendModal.open && resendModal.status === 'pending', 3, [1200, 3000]);

  const info = pendingUserOp ? describePendingUserOp(pendingUserOp, nativeSymbol || 'ETH') : null;
  const modalInfo = resendModal.info || info;

  // Keep ActionTxModal mounted after pendingUserOp clears on success/error.
  if (!pendingUserOp && !resendModal.open) return null;
  if (!info && !resendModal.open) return null;

  const activeInfo = info || modalInfo;
  const contact = activeInfo?.recipient
    ? findContactByAddress(activeInfo.recipient, activeInfo.account || smartAccountAddress)
    : null;
  const actionLabel =
    activeInfo?.action === 'batch send' ? 'Batch send' : activeInfo?.action === 'reseed'
      ? 'Reseed'
      : activeInfo?.action === 'switch' || activeInfo?.action === 'switch validator'
      ? 'Validator switch'
      : activeInfo?.action === 'propose validator switch'
      ? 'Propose switch (24h)'
      : activeInfo?.action === 'execute validator switch'
      ? 'Execute switch'
      : activeInfo?.action === 'cancel validator switch'
      ? 'Cancel switch'
      : activeInfo?.action === 'set recovery root'
      ? 'Set recovery root'
      : activeInfo?.action === 'move funds'
      ? 'Move funds'
      : 'Send';

  const onResend = async () => {
    setError(null);
    setBusy('resend');
    const snap = info;
    setResendModal({ open: true, status: 'pending', info: snap, result: null, error: null });
    try {
      const res = await resendPendingUserOpAction();
      setResendModal({ open: true, status: 'success', info: snap, result: res, error: null });
    } catch (err) {
      if (isCanceledByUser(err)) {
        setResendModal({ open: false, status: 'pending', info: null, result: null, error: null });
        return;
      }
      setError(err);
      setResendModal({ open: true, status: 'error', info: snap, result: null, error: err });
    } finally {
      setBusy('');
    }
  };

  const onAbandon = async () => {
    setError(null);
    setBusy('abandon');
    try {
      await abandonPendingUserOpAction();
      setConfirmAbandon(false);
    } catch (err) {
      if (!isCanceledByUser(err)) setError(err);
    } finally {
      setBusy('');
    }
  };

  const resendModalEl = (
    <ActionTxModal
      id="resend-pending-userop-tx-modal"
      open={resendModal.open}
      status={resendModal.status}
      steps={[
        {
          label: 'Loading exact signed UserOp',
          sub: modalInfo?.leafIndex == null
            ? 'Reusing the already-signed Winternitz OTS leaf'
            : `Reusing WOTS leaf #${modalInfo.leafIndex} (no new key spent)`,
        },
        {
          label: 'Confirm transaction in your wallet',
          sub: 'Approve handleOps in your wallet popup',
        },
        {
          label: `Confirming on ${chainConfig?.shortName || 'network'}`,
          sub: 'Waiting for the signed UserOp to settle',
        },
      ]}
      stage={resendStage}
      pendingTitle={
        resendStage === 0
          ? 'Loading exact signed op…'
          : resendStage === 1
          ? 'Check your wallet to approve'
          : `Confirming on ${chainConfig?.shortName || 'network'}…`
      }
      pendingNote="Broadcasting the exact signed bytes without consuming a new one-time key."
      walletCue="Check your wallet popup to approve broadcasting the exact signed UserOp."
      error={resendModal.error}
      onClose={() => setResendModal({ open: false, status: 'pending', info: null, result: null, error: null })}
      successTitle={resendModal.result?.batchUnconfirmed ? 'Batch token movements unconfirmed' : 'Pending op confirmed'}
      note={resendModal.result?.batchUnconfirmed ? 'The UserOp mined, but token movements could not be verified. Check the receipt before retrying.' : ''}
      successSubtitle={`The saved ${actionLabel.toLowerCase()} UserOp landed on ${chainConfig?.name || 'the network'}.`}
      rows={[
        { label: 'Action', value: actionLabel },
        ...(modalInfo?.amount ? [{ label: 'Amount', value: `${modalInfo.amount} ${modalInfo.symbol}` }] : []),
        ...(modalInfo?.batch?.rows || []).map((row, i) => ({ label: `Recipient ${i + 1}`, value: `${row.amount} ${row.symbol} to ${row.recipient}` })),
        ...(modalInfo?.recipient ? [{ label: 'To', address: modalInfo.recipient }] : []),
        ...(modalInfo?.leafIndex != null ? [{ label: 'WOTS leaf reused', value: `#${modalInfo.leafIndex}` }] : []),
      ]}
      txHash={resendModal.result?.txHash || ''}
      userOpHash={resendModal.result?.userOpHash || modalInfo?.userOpHash || ''}
    />
  );

  if (!pendingUserOp || !info) return resendModalEl;

  return (
    <div className="mb-16 pending-userop-banner">
      <Alert tone="warn" title="A signed one-time key is waiting">
        <p className="mt-0 mb-8">
          This browser already signed a Winternitz OTS UserOp. Resend those exact bytes — do not sign a new leaf for
          the same send.
        </p>
        <div className="kv">
          <div className="kv-row">
            <span>Action</span>
            <span>
              <Badge tone="amber">{actionLabel}</Badge>
            </span>
          </div>
          {info.amount ? (
            <div className="kv-row">
              <span>Amount</span>
              <span>
                {info.amount} {info.symbol}
              </span>
            </div>
          ) : null}
          {info.batch?.rows?.length > 0 && <details className="mt-8 mb-8"><summary>{info.batch.rows.length} batch recipients</summary><div className="stack-sm mt-8">{info.batch.rows.map((row, i) => <div className="row-wrap" key={i}><span>{row.amount} {row.symbol}</span><AddressCopy value={row.recipient} /></div>)}</div></details>}
          {info.recipient ? (
            <div className="kv-row">
              <span>To</span>
              <span>
                {contact ? <Badge tone="green">Saved contact: {contact.name}</Badge> : null}{' '}
                <AddressCopy value={info.recipient} />
              </span>
            </div>
          ) : null}
          <div className="kv-row">
            <span>Nonce</span>
            <span className="mono">{info.nonce}</span>
          </div>
          <div className="kv-row">
            <span>WOTS leaf</span>
            <span>{info.leafIndex == null ? '—' : `#${info.leafIndex}`}</span>
          </div>
          <div className="kv-row">
            <span>Signed</span>
            <span>{info.signedAt ? relativeTime(info.signedAt) : 'This session'}</span>
          </div>
        </div>
        <div className="row-wrap mt-16">
          <Button
            size="sm"
            variant="primary"
            loading={busy === 'resend' || isActionLoading}
            disabled={!!busy || isActionLoading}
            onClick={onResend}
          >
            Resend exact signed op
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!!busy || isActionLoading}
            onClick={() => setConfirmAbandon(true)}
          >
            Abandon pending op
          </Button>
        </div>
        {confirmAbandon ? (
          <div className="mt-12">
            <Alert tone="warn" title="The signed leaf stays spent">
              Abandoning only removes the saved UserOp from this browser. Leaf{' '}
              {info.leafIndex == null ? 'that was signed' : `#${info.leafIndex}`} stays marked used and will not sign a
              different operation.
              <div className="row-wrap mt-12">
                <Button size="sm" variant="primary" loading={busy === 'abandon'} onClick={onAbandon}>
                  Abandon and keep the leaf spent
                </Button>
                <Button size="sm" variant="outline" onClick={() => setConfirmAbandon(false)}>
                  Keep pending
                </Button>
              </div>
            </Alert>
          </div>
        ) : null}
        {error ? (
          <div className="mt-12">
            <Alert tone="error" title={humanizeUserError(error).title} onClose={() => setError(null)}>
              <ErrorDetails error={error} />
            </Alert>
          </div>
        ) : null}
      </Alert>
      {resendModalEl}
    </div>
  );
}
