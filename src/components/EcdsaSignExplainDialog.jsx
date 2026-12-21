import React, { useEffect, useState } from 'react';
import { rememberSigningExplanation } from '../utils/signingPreferences.js';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Button, Icon } from './ui';

export default function EcdsaSignExplainDialog({ open, actionName = 'action', onContinue, onCancel }) {
  const [skipNextTime, setSkipNextTime] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop sign-explain-backdrop modal-top"
          onMouseDown={(e) => e.target === e.currentTarget && onCancel()}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.2 } }}
          transition={{ duration: 0.22 }}
        >
          <motion.div
            className="modal sign-explain"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ecdsa-sign-explain-title"
            initial={{ opacity: 0, y: 26, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.98, transition: { duration: 0.16 } }}
            transition={{ type: 'spring', stiffness: 400, damping: 30, mass: 0.8 }}
          >
            <div className="modal-head">
              <h2 id="ecdsa-sign-explain-title">Approve this action</h2>
              <button type="button" className="close-btn" onClick={onCancel} aria-label="Close">
                <Icon name="close" size={16} />
              </button>
            </div>
            <p className="text-muted mt-0">
              Your wallet will now ask you to sign a message. The message shows as a code because it is the unique
              fingerprint of this exact action.
            </p>
            <ul className="sign-explain-list">
              <li>This signature is not a transaction. It does not send funds and costs no gas.</li>
              <li>It only approves this one {actionName} on your smart account.</li>
              <li>
                After you sign, your wallet will ask you to confirm the transaction that submits the action. That step
                is the one that uses gas.
              </li>
            </ul>
            <label className="row-wrap mt-16"><input type="checkbox" checked={skipNextTime} onChange={(event) => setSkipNextTime(event.target.checked)} /> Don't show this again</label>
            <div className="row-wrap mt-16">
              <Button type="button" variant="primary" onClick={() => { rememberSigningExplanation(skipNextTime); onContinue(); }}>
                Continue to wallet
              </Button>
              <Button type="button" variant="secondary" onClick={onCancel}>
                Cancel
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
