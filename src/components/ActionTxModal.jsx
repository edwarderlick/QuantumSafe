import React from 'react';
import TxModal from './TxModal';
import { AddressCopy, Alert, Button, CopyButton, shortHash } from './ui';
import { getExplorerTxUrl } from '../contracts/addresses';
import { useWallet } from '../context/WalletContext';

/**
 * Reusable animated transaction modal with live step progress, wallet-popup cue,
 * standardized success receipt with explorer link, and humanized error view.
 */
export default function ActionTxModal({
  open,
  status = 'pending',
  steps = [],
  stage = 0,
  pendingTitle = 'Working on it',
  pendingNote = '',
  walletCue = '',
  error = null,
  onClose,
  id,
  successTitle = 'Confirmed!',
  successSubtitle = '',
  successVisual = null,
  rows = [],
  txHash = '',
  userOpHash = '',
  note = '',
  primaryAction = null,
  doneLabel = 'Done',
}) {
  const { chainConfig } = useWallet();
  const explorerName = chainConfig?.explorerName || 'explorer';
  const explorerUrl = txHash ? getExplorerTxUrl(txHash, chainConfig?.chainId) : '';
  const titleId = id ? `${id}-title` : undefined;

  return (
    <TxModal
      id={id}
      labelledBy={titleId}
      open={open}
      status={status}
      steps={steps}
      stage={stage}
      pendingTitle={pendingTitle}
      pendingNote={pendingNote}
      walletCue={walletCue}
      error={error}
      onClose={onClose}
    >
      {status === 'success' ? (
        <>
          <div className="center">
            {successVisual}
            <h2 id={titleId} style={{ fontSize: 26, margin: '4px 0 6px' }}>
              {successTitle}
            </h2>
            {successSubtitle ? (
              <p className="text-muted mt-0 mb-0">{successSubtitle}</p>
            ) : null}
          </div>

          {note ? (
            <div className="mt-12">
              <Alert tone="warn">{note}</Alert>
            </div>
          ) : null}

          {rows.length > 0 || txHash || userOpHash ? (
            <div className="card-soft kv mt-16" style={{ padding: '6px 18px' }}>
              {rows.map((row, idx) => (
                <div className="kv-row" key={row.label || idx}>
                  <span>{row.label}</span>
                  <span className={row.mono ? 'mono text-sm' : ''}>
                    {row.address ? (
                      <AddressCopy value={row.address} />
                    ) : row.href ? (
                      <a href={row.href} target="_blank" rel="noreferrer" className="text-pink">
                        {row.value} ↗
                      </a>
                    ) : (
                      row.value
                    )}
                    {row.copyValue ? <CopyButton value={row.copyValue} /> : null}
                  </span>
                </div>
              ))}
              {txHash ? (
                <div className="kv-row">
                  <span>Tx hash</span>
                  <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                    <a
                      className="mono text-sm text-pink"
                      href={explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {shortHash(txHash, 12, 8)} ↗
                    </a>
                    <CopyButton value={txHash} />
                  </span>
                </div>
              ) : null}
              {userOpHash ? (
                <div className="kv-row">
                  <span>UserOp hash</span>
                  <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                    <span className="mono text-sm">{shortHash(userOpHash, 12, 8)}</span>
                    <CopyButton value={userOpHash} />
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="stack-sm mt-16">
            {explorerUrl ? (
              <Button
                block
                arrow
                onClick={() => window.open(explorerUrl, '_blank', 'noopener,noreferrer')}
              >
                View on {explorerName}
              </Button>
            ) : null}
            {primaryAction ? (
              <Button block variant="dark" onClick={primaryAction.onClick}>
                {primaryAction.label}
              </Button>
            ) : null}
            <Button block variant="secondary" onClick={onClose}>
              {doneLabel}
            </Button>
          </div>
        </>
      ) : null}
    </TxModal>
  );
}

