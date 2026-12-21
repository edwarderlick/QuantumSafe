import React, { useEffect, useRef, useState } from 'react';
import { useWallet } from '../context/WalletContext';
import { Alert, Badge, Button } from './ui';
import ConfirmDialog from './ConfirmDialog';
import { passkeySupport, readPasskeyEntry, removePasskey } from '../crypto/passkeyVault';

export default function PasskeyVaultControls({ revision }) {
  const wallet = useWallet();
  const scope = { account: wallet.smartAccountAddress, chainId: wallet.activeChainId };
  const scopeId = `${scope.chainId}:${scope.account}`;
  const current = useRef(scopeId);
  current.current = scopeId;
  const [, refresh] = useState(0);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const support = passkeySupport();
  const enrolled = !!readPasskeyEntry(scope);
  useEffect(() => { setConfirm(null); setMessage(''); setBusy(false); }, [scopeId, revision]);
  useEffect(() => {
    const update = () => refresh((n) => n + 1);
    window.addEventListener('storage', update);
    return () => window.removeEventListener('storage', update);
  }, []);
  const run = async () => {
    const action = confirm;
    setConfirm(null); setBusy(true); setMessage('');
    try {
      if (action === 'remove') removePasskey(scope);
      else {
        const result = await wallet.enablePasskeyUnlockAction();
        if (current.current !== scopeId) return;
        if (!result.supported) { setMessage('This device cannot use passkey unlock. Your passphrase still works.'); return; }
      }
      if (current.current === scopeId) { refresh((n) => n + 1); setMessage(action === 'remove' ? 'Passkey wrapper removed from this browser. Your passphrase still works.' : 'Passkey unlock enabled for this browser and vault.'); }
    } catch (err) {
      if (current.current === scopeId) setMessage(err.name === 'NotAllowedError' ? 'Passkey setup was canceled or unavailable. Your passphrase is still available.' : err.message);
    } finally { if (current.current === scopeId) setBusy(false); }
  };
  return <div className="card-soft mt-16" style={{ padding: 16 }}>
    <div className="row-wrap between"><h4>Windows Hello / passkey unlock</h4><Badge>{enrolled ? 'Enabled in this browser' : 'Optional'}</Badge></div>
    <p className="text-muted">Unlock your local signing vault with Windows Hello / biometrics instead of typing your passphrase.</p>
    <details className="disclosure"><summary>Passphrase &amp; backup details</summary><p className="text-muted text-sm">Keep your master passphrase for backups and other devices. Changing it removes passkey unlock in this browser.</p></details>
    {!support.supported && <p className="text-muted text-sm">Passkeys are unavailable here. You can always use your passphrase.</p>}
    <div className="row-wrap">
      <Button variant="secondary" disabled={!support.supported || !wallet.hasLocalEncryptedWots || !wallet.isCorrectChain || busy || wallet.isActionLoading} onClick={() => setConfirm('enable')}>Enable Passkey Unlock</Button>
      <Button variant="outline" disabled={!enrolled || busy} onClick={() => setConfirm('remove')}>Remove Passkey</Button>
    </div>
    {busy && <p className="text-muted">Complete the passkey prompt. Some authenticators require a second touch to test unlock.</p>}
    {message && <Alert tone="info">{message}</Alert>}
    <ConfirmDialog open={!!confirm} title={confirm === 'remove' ? 'Remove passkey unlock?' : 'Enable passkey unlock?'} confirmLabel={confirm === 'remove' ? 'Remove local wrapper' : 'Enable Passkey Unlock'}
      summary={confirm === 'remove' ? 'Remove the encrypted local wrapper. This does not delete the credential from your authenticator.' : 'Unlock your vault first, then create and test a passkey. A PRF-derived key wraps your passphrase in this browser.'}
      note="Keep your master passphrase and encrypted backup. Passkeys do not replace either and are not exported in backups."
      onConfirm={run} onCancel={() => setConfirm(null)} />
  </div>;
}
