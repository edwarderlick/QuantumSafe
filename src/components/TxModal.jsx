import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Icon, ErrorDetails } from './ui';
import { humanizeUserError } from '../utils/userErrors';
import { useWallet } from '../context/WalletContext';
import { QuantumLoader, SuccessBurst, ErrorMark, TxSteps, EASE } from '../motion';

/*
 * Animated transaction modal: pending (quantum loader + step status) -> success (drawn check + burst) or error (shake + X).
 * Pure presentation. The caller still runs the exact same wallet action and decides the status.
 */
export default function TxModal({ open, status = 'pending', steps = [], stage = 0, pendingTitle = 'Working on it', pendingNote, walletCue, error, onClose, id, labelledBy, children }) {
  const { chainConfig } = useWallet();
  const explorerName = chainConfig?.explorerName || 'explorer';
  useEffect(() => {
    if (!open || status === 'pending') return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, status, onClose]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop"
          id={id}
          onMouseDown={(e) => e.target === e.currentTarget && status !== 'pending' && onClose && onClose()}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.2 } }}
          transition={{ duration: 0.25 }}
        >
          <motion.div
            className="modal modal-lg tx-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={labelledBy}
            initial={{ opacity: 0, y: 28, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98, transition: { duration: 0.18 } }}
            transition={{ type: 'spring', stiffness: 380, damping: 30, mass: 0.8 }}
            layout
          >
            <div className="modal-head">
              <span />
              {status !== 'pending' && (
                <button type="button" className="close-btn" onClick={onClose} aria-label="Close">
                  <Icon name="close" size={16} />
                </button>
              )}
            </div>
            <AnimatePresence mode="wait" initial={false}>
              {status === 'pending' && (
                <motion.div key="pending" className="center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, scale: 0.96 }} transition={{ duration: 0.25, ease: EASE }}>
                  <div className="loader-stage"><QuantumLoader size={88} label={pendingTitle} /></div>
                  <h2 style={{ fontSize: 24, margin: '6px 0 4px' }}>{pendingTitle}</h2>
                  {pendingNote && <p className="text-muted mt-0">{pendingNote}</p>}
                  {walletCue ? <div className="tx-wallet-cue">{walletCue}</div> : null}
                  <div className="mt-16" style={{ textAlign: 'left' }}>
                    <TxSteps steps={steps} stage={stage} status="pending" />
                  </div>
                </motion.div>
              )}
              {status === 'success' && (
                <motion.div key="success" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.35, ease: EASE }}>
                  <div className="center"><SuccessBurst size={92} /></div>
                  {children}
                </motion.div>
              )}
              {status === 'error' && (
                <motion.div key="error" className="center" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.35, ease: EASE }}>
                  <ErrorMark size={92} />
                  <h2 style={{ fontSize: 24, margin: '6px 0 4px' }}>{humanizeUserError(error).title}</h2>
                  <div className="text-muted text-sm break mt-8" style={{ textAlign: 'left' }}>
                    <ErrorDetails error={error} />
                  </div>
                  {error?.txHash && error?.href && (
                    <p className="mt-8"><a href={error.href} target="_blank" rel="noreferrer">View transaction on {explorerName} ↗</a></p>
                  )}
                  <div className="mt-16"><button type="button" className="btn btn-secondary btn-block" onClick={onClose}>Close</button></div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
