import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Alert, Button, Icon } from './ui';

/**
 * Reusable centered in-app confirmation dialog (replaces browser-native window.confirm / window.alert).
 */
export default function ConfirmDialog({
  open,
  title = 'Please confirm',
  summary = '',
  children,
  steps = null,
  tone = 'info',
  note = '',
  confirmLabel = 'Continue',
  cancelLabel = 'Cancel',
  confirmVariant = 'primary',
  busy = false,
  onConfirm,
  onCancel,
  id,
}) {
  useEffect(() => {
    if (!open || busy) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onCancel?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  const titleId = id ? `${id}-title` : 'confirm-dialog-title';
  const resolvedVariant =
    confirmVariant || (tone === 'danger' ? 'danger' : 'primary');

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          id={id}
          className="modal-backdrop modal-confirm"
          onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel?.()}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.18 } }}
          transition={{ duration: 0.2 }}
        >
          <motion.div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98, transition: { duration: 0.15 } }}
            transition={{ type: 'spring', stiffness: 400, damping: 30, mass: 0.8 }}
          >
            <div className="modal-head">
              <h2 id={titleId} style={{ fontSize: 22 }}>{title}</h2>
              <button
                type="button"
                className="close-btn"
                onClick={onCancel}
                aria-label="Close"
                disabled={busy}
              >
                <Icon name="close" size={16} />
              </button>
            </div>

            {summary ? (
              <p className="text-muted mt-0">{summary}</p>
            ) : null}

            {children}
            {Array.isArray(steps) && steps.length > 0 ? (
              <div className="confirm-steps-wrap">
                <div className="confirm-steps-title">What happens next</div>
                <ol className="confirm-steps">
                  {steps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>
            ) : null}

            {note ? (
              <div className="mt-12">
                <Alert tone={tone === 'danger' ? 'error' : tone === 'warn' ? 'warn' : 'info'}>
                  {note}
                </Alert>
              </div>
            ) : null}

            <div className="row-wrap mt-16">
              <Button
                type="button"
                variant={resolvedVariant}
                loading={busy}
                disabled={busy}
                onClick={onConfirm}
              >
                {busy ? 'Working…' : confirmLabel}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={onCancel}
              >
                {cancelLabel}
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}

