import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { getAddress, isAddress } from 'viem';
import { Alert, AddressCopy, Badge, Button, Icon } from './ui';
import { EASE } from '../motion';

export default function ReceiveModal({ open, onClose, address, chainConfig }) {
  const [qrUrl, setQrUrl] = useState('');
  const [qrError, setQrError] = useState('');
  const network = chainConfig?.name || 'this network';
  const addressOk = !!(address && isAddress(address, { strict: false }));

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setQrUrl('');
      setQrError('');
      return undefined;
    }
    if (!addressOk) {
      setQrUrl('');
      setQrError(address ? 'This account address is not valid, so a QR code was not created.' : '');
      return undefined;
    }
    let alive = true;
    setQrError('');
    const payload = getAddress(address);
    import('qrcode')
      .then((mod) => {
        const QR = mod?.default && typeof mod.default.toDataURL === 'function' ? mod.default : mod;
        if (typeof QR?.toDataURL !== 'function') {
          throw new Error('qrcode missing');
        }
        return QR.toDataURL(payload, {
          margin: 1,
          width: 240,
          errorCorrectionLevel: 'M',
          color: { dark: '#0b101b', light: '#ffffff' },
        });
      })
      .then((url) => {
        if (alive) setQrUrl(url);
      })
      .catch(() => {
        if (alive) {
          setQrUrl('');
          setQrError('Could not draw the QR code. Copy the address instead.');
        }
      });
    return () => {
      alive = false;
    };
  }, [open, address, addressOk]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop"
          onMouseDown={(e) => e.target === e.currentTarget && onClose && onClose()}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.2 } }}
          transition={{ duration: 0.22 }}
        >
          <motion.div
            className="modal receive-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="receive-title"
            initial={{ opacity: 0, y: 26, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.98, transition: { duration: 0.16 } }}
            transition={{ type: 'spring', stiffness: 400, damping: 30, mass: 0.8 }}
          >
            <div className="modal-head">
              <h2 id="receive-title">Receive</h2>
              <button type="button" className="close-btn" onClick={onClose} aria-label="Close">
                <Icon name="close" size={16} />
              </button>
            </div>
            <p className="text-muted mt-0">Scan or copy your smart account address.</p>
            <div className="receive-qr">
              {qrUrl ? (
                <img
                  className="receive-qr-img"
                  src={qrUrl}
                  width={220}
                  height={220}
                  alt={`QR code for smart account ${address}`}
                />
              ) : (
                <div className="receive-qr-placeholder" aria-hidden="true">
                  <Icon name="qr" size={36} />
                </div>
              )}
            </div>
            {qrError ? (
              <div className="mt-12">
                <Alert tone="warn">{qrError}</Alert>
              </div>
            ) : null}
            <div className="mt-16 stack-sm">
              <div className="row between" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <span className="label">Smart account</span>
                <Badge>{network}</Badge>
              </div>
              {address ? <AddressCopy value={address} /> : <span className="text-muted">No account yet</span>}
              <Alert tone="warn" title={`Only on ${network}`}>
                Only send native or ERC-20 tokens on {network} to this address.
              </Alert>
              <Button variant="secondary" block onClick={onClose}>
                Done
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
