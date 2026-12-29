import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { getAddress, isAddress } from 'viem';

export default function ReceiveModal({ open, onClose, address, chainConfig }) {
  const [qrUrl, setQrUrl] = useState('');
  const [qrError, setQrError] = useState('');
  const [copied, setCopied] = useState(false);
  const network = chainConfig?.name || 'QMS Testnet';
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
      setCopied(false);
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
        if (typeof QR?.toDataURL !== 'function') throw new Error('qrcode missing');
        return QR.toDataURL(payload, {
          margin: 1,
          width: 240,
          errorCorrectionLevel: 'M',
          color: { dark: '#1b1620', light: '#ffffff' },
        });
      })
      .then((url) => { if (alive) setQrUrl(url); })
      .catch(() => {
        if (alive) {
          setQrUrl('');
          setQrError('Could not draw the QR code. Copy the address instead.');
        }
      });
    return () => { alive = false; };
  }, [open, address, addressOk]);

  if (!open) return null;

  const target = document.querySelector('.premium-wallet-root') || document.body;
  const copyAddr = async () => {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return createPortal(
    <div
      className="overlay open"
      onMouseDown={(e) => e.target === e.currentTarget && onClose && onClose()}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="receive-title">
        <div className="m-head">
          <h2 id="receive-title">Receive</h2>
          <button type="button" className="x" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <div className="m-body">
          <div className="center" style={{ paddingTop: 0 }}>
            <div className="qr">
              {qrUrl ? (
                <img
                  src={qrUrl}
                  width={180}
                  height={180}
                  alt={`QR code for smart account ${address}`}
                  style={{ width: '100%', height: '100%', display: 'block', borderRadius: 8 }}
                />
              ) : (
                <div style={{ display: 'grid', placeItems: 'center', width: '100%', height: '100%', color: 'var(--pp-muted)', fontSize: 12 }}>
                  {qrError || 'Generating QR…'}
                </div>
              )}
            </div>
            <p>Send {chainConfig?.symbol || 'QMS'} or tokens on {network} to this address.</p>
            <div className="hash" style={{ width: '100%' }}>
              <b title={address || ''}>{address || 'No smart account created yet'}</b>
              {address && (
                <button type="button" className="link" onClick={copyAddr}>
                  {copied ? 'Copied' : 'Copy'}
                </button>
              )}
            </div>
            <button type="button" className="btn primary block" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>,
    target
  );
}
