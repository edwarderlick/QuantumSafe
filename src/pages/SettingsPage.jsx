import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { isAddress } from 'viem';
import { useLocation, useNavigate } from 'react-router-dom';
import { useWallet } from '../context/WalletContext';
import { usesWots, validatorLabel } from '../utils/hybridValidator.js';
import { mustCreateSecurityAccount } from '../utils/securityUi.js';
import { getExplorerAddressUrl } from '../contracts/addresses';
import { addContact, deleteContact, listContacts } from '../utils/addressBook';
import Eip1271Card from '../components/Eip1271Card';
import PasskeyVaultControls from '../components/PasskeyVaultControls';
import SessionKeysCard from '../components/SessionKeysCard';
import TokenApprovalsCard from '../components/TokenApprovalsCard';
import PendingUserOpBanner from '../components/PendingUserOpBanner';
import SeedVaultDialog from '../components/SeedVaultDialog';
import { useReseedFlow } from '../components/ReseedFlow';
import { PremiumLogo } from '../components/PremiumSurface';
import { shortHash } from '../components/ui';

const TABS = [
  { id: 'wallet', label: 'Wallet' },
  { id: 'security', label: 'Security & backup' },
  { id: 'permissions', label: 'Permissions & recovery' },
  { id: 'developer', label: 'Developer' },
];

const short = (v) => (v ? `${v.slice(0, 6)}…${v.slice(-4)}` : 'Not connected');

export default function SettingsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const wallet = useWallet();
  const {
    isConnected,
    address,
    smartAccountAddress,
    isAccountDeployed,
    isV2Account,
    needsMigration,
    isFactoryAccountDeployed,
    activeValidator,
    signaturesLeft,
    keyBatch,
    chainConfig,
    contractAddresses,
    openModal,
    disconnect,
    reseedKeyAction,
    hasLocalEncryptedWots,
    isCorrectChain,
  } = wallet;

  const requestedTab = new URLSearchParams(location.search).get('tab');
  const activeTab = TABS.some((t) => t.id === requestedTab) ? requestedTab : 'wallet';
  const selectTab = (id) => {
    const params = new URLSearchParams(location.search);
    params.set('tab', id);
    navigate({ pathname: location.pathname, search: '?' + params.toString() }, { replace: true });
  };

  const [previewBeforeSign, setPreviewBeforeSign] = useState(() => {
    try { return localStorage.getItem('quantumsafe.pref.preview') !== '0'; } catch { return true; }
  });
  const [hideSmallBalances, setHideSmallBalances] = useState(() => {
    try { return localStorage.getItem('quantumsafe.pref.dust') === '1'; } catch { return false; }
  });
  const [contacts, setContacts] = useState(() => listContacts(smartAccountAddress));
  const [bookOpen, setBookOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newAddr, setNewAddr] = useState('');
  const [bookErr, setBookErr] = useState('');
  const [vaultDialog, setVaultDialog] = useState({ open: false, mode: 'backup' });
  const [copiedAddr, setCopiedAddr] = useState(false);

  useEffect(() => {
    setContacts(listContacts(smartAccountAddress));
  }, [smartAccountAddress]);

  const togglePreview = () => {
    const next = !previewBeforeSign;
    setPreviewBeforeSign(next);
    try { localStorage.setItem('quantumsafe.pref.preview', next ? '1' : '0'); } catch {}
  };

  const toggleDust = () => {
    const next = !hideSmallBalances;
    setHideSmallBalances(next);
    try { localStorage.setItem('quantumsafe.pref.dust', next ? '1' : '0'); } catch {}
  };

  const handleAddContact = (e) => {
    e.preventDefault();
    setBookErr('');
    if (!newName.trim() || !isAddress(newAddr.trim(), { strict: false })) {
      setBookErr('Enter a name and a valid 0x address.');
      return;
    }
    try {
      addContact(smartAccountAddress, { name: newName.trim(), address: newAddr.trim() });
      setContacts(listContacts(smartAccountAddress));
      setNewName('');
      setNewAddr('');
    } catch (err) {
      setBookErr(err?.message || 'Could not add contact.');
    }
  };

  const handleRemoveContact = (addr) => {
    deleteContact(smartAccountAddress, addr);
    setContacts(listContacts(smartAccountAddress));
  };

  const copySmart = async () => {
    if (!smartAccountAddress) return;
    try {
      await navigator.clipboard.writeText(smartAccountAddress);
      setCopiedAddr(true);
      window.setTimeout(() => setCopiedAddr(false), 1600);
    } catch {}
  };

  const reseedFlow = useReseedFlow({
    wallet,
    reseedKeyAction,
    isConnected,
    isAccountDeployed,
    isCorrectChain,
    chainConfig,
  });

  const mustCreate = mustCreateSecurityAccount({ isAccountDeployed, isV2Account, needsMigration, isFactoryAccountDeployed });
  const portalRoot = document.querySelector('.premium-wallet-root') || document.body;

  return (
    <div className="page">
      <PendingUserOpBanner />

      <div className="page-head">
        <div>
          <h1 className="title">Settings</h1>
          <p className="sub">Your wallet, security and preferences.</p>
        </div>
      </div>

      <section className="set-hero">
        <div className="set-av"><PremiumLogo size={24} /></div>
        <div className="set-copy">
          <b>{isConnected ? 'My wallet' : 'Connect wallet'}</b>
          <span className="mono">{short(smartAccountAddress || address)}</span>
          <small>{chainConfig.name} smart account</small>
        </div>
        <div className="set-pills">
          {isConnected ? (
            <span className="tag g">Connected</span>
          ) : (
            <button type="button" className="proto-pill-btn primary" onClick={openModal}>Connect</button>
          )}
        </div>
      </section>

      <div className="mode-seg settings-tabs" role="tablist" aria-label="Settings sections" style={{ marginBottom: 18 }}>
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={activeTab === t.id}
            className={activeTab === t.id ? 'on' : ''}
            onClick={() => selectTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'wallet' && (
        <div className="two" id="settingsContent">
          <section className="sheet pad">
            <div className="h-row"><h3>Wallet</h3></div>
            <div className="sec-row">
              <div className="t">
                <b>Show balance preview before signing</b>
                <small>See what leaves and enters your wallet</small>
              </div>
              <button
                type="button"
                className={'toggle' + (previewBeforeSign ? ' on' : '')}
                aria-pressed={previewBeforeSign}
                aria-label="Show balance preview before signing"
                onClick={togglePreview}
              />
            </div>
            <div className="sec-row">
              <div className="t">
                <b>Hide small balances</b>
                <small>Under $1</small>
              </div>
              <button
                type="button"
                className={'toggle' + (hideSmallBalances ? ' on' : '')}
                aria-pressed={hideSmallBalances}
                aria-label="Hide small balances"
                onClick={toggleDust}
              />
            </div>
            <div className="sec-row">
              <div className="t">
                <b>Address book</b>
                <small>{contacts.length} saved {contacts.length === 1 ? 'contact' : 'contacts'}</small>
              </div>
              <button type="button" className="link" onClick={() => setBookOpen(true)}>Open</button>
            </div>
            {isConnected && (
              <div className="sec-row">
                <div className="t">
                  <b>Owner wallet</b>
                  <small className="mono">{short(address)}</small>
                </div>
                <button type="button" className="link" onClick={disconnect}>Disconnect</button>
              </div>
            )}
          </section>

          <section className="sheet pad">
            <div className="h-row"><h3>Network</h3></div>
            <div className="sec-row">
              <div className="t">
                <b>{chainConfig.name}</b>
                <small>Chain {chainConfig.chainId}</small>
              </div>
              <span className="tag g">{isConnected ? 'Connected' : 'Ready'}</span>
            </div>
            <div className="sec-row">
              <div className="t">
                <b>Currency</b>
                <small>Display values in</small>
              </div>
              <span className="tag n">USD</span>
            </div>
            {smartAccountAddress && (
              <div className="sec-row">
                <div className="t">
                  <b>Smart account</b>
                  <small className="mono">{short(smartAccountAddress)}</small>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="link" onClick={copySmart}>{copiedAddr ? 'Copied' : 'Copy'}</button>
                  <a
                    className="link"
                    href={getExplorerAddressUrl(smartAccountAddress, chainConfig.chainId)}
                    target="_blank"
                    rel="noreferrer"
                    style={{ textDecoration: 'none' }}
                  >
                    Explorer ↗
                  </a>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {activeTab === 'security' && (
        <div className="two" id="settingsContent">
          <section className="sheet pad">
            <div className="h-row">
              <h3>Key health</h3>
              <span className="tag p">{validatorLabel(activeValidator)}</span>
            </div>
            <div className="sec-row">
              <div className="t">
                <b>Active validator</b>
                <small>{usesWots(activeValidator) ? `Batch #${keyBatch} · ${signaturesLeft}/16 keys left` : 'Unlimited classical signatures'}</small>
              </div>
              <button type="button" className="link" onClick={() => navigate('/validator-switch')}>Manage</button>
            </div>
            <div className="sec-row">
              <div className="t">
                <b>One-time signing keys</b>
                <small>Generate a fresh set of 16 W-OTS+ leaves</small>
              </div>
              <button
                type="button"
                className="link"
                onClick={() => (mustCreate ? navigate('/create-account') : reseedFlow.start())}
              >
                {mustCreate ? 'Create account' : 'Refresh'}
              </button>
            </div>
          </section>

          <section className="sheet pad">
            <div className="h-row">
              <h3>Backup &amp; passkey unlock</h3>
              <span className={'tag ' + (hasLocalEncryptedWots ? 'g' : 'n')}>{hasLocalEncryptedWots ? 'Saved' : 'Not saved'}</span>
            </div>
            <div className="sec-row">
              <div className="t">
                <b>Encrypted seed backup</b>
                <small>Export or restore your local W-OTS+ vault</small>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="link" onClick={() => setVaultDialog({ open: true, mode: 'backup' })}>Backup</button>
                <button type="button" className="link" onClick={() => setVaultDialog({ open: true, mode: 'restore' })}>Restore</button>
              </div>
            </div>
            <div style={{ marginTop: 14 }}>
              <PasskeyVaultControls />
            </div>
          </section>
        </div>
      )}

      {activeTab === 'permissions' && (
        <div className="two" id="settingsContent">
          <section className="sheet pad">
            <div className="h-row"><h3>Spending keys</h3></div>
            <SessionKeysCard />
          </section>
          <section className="sheet pad">
            <div className="h-row"><h3>Token approvals</h3></div>
            <TokenApprovalsCard />
          </section>
          <section className="sheet pad" style={{ gridColumn: '1 / -1' }}>
            <div className="h-row"><h3>Message signing (EIP-1271)</h3></div>
            <Eip1271Card />
          </section>
        </div>
      )}

      {activeTab === 'developer' && (
        <div className="two" id="settingsContent">
          <section className="sheet pad">
            <div className="h-row"><h3>Contracts</h3><span className="tag n">Chain {chainConfig.chainId}</span></div>
            <div className="onb-kv">
              <div className="onb-kv-row"><span>Factory</span><b className="mono">{shortHash(contractAddresses.factory, 10, 8)}</b></div>
              <div className="onb-kv-row"><span>EntryPoint</span><b className="mono">{shortHash(contractAddresses.entryPoint, 10, 8)}</b></div>
              <div className="onb-kv-row"><span>ECDSA Validator</span><b className="mono">{shortHash(contractAddresses.ecdsaValidator, 10, 8)}</b></div>
              <div className="onb-kv-row"><span>W-OTS+ Validator</span><b className="mono">{shortHash(contractAddresses.pqValidator, 10, 8)}</b></div>
            </div>
          </section>
          <section className="sheet pad">
            <div className="h-row"><h3>Account diagnostics</h3></div>
            <div className="onb-kv">
              <div className="onb-kv-row"><span>Deployed</span><b>{isAccountDeployed ? 'Yes' : 'No'}</b></div>
              <div className="onb-kv-row"><span>Account version</span><b>{isV2Account ? 'v2 (24h timelock)' : 'v1'}</b></div>
              <div className="onb-kv-row"><span>Smart account</span><b className="mono">{short(smartAccountAddress)}</b></div>
              <div className="onb-kv-row"><span>Owner EOA</span><b className="mono">{short(address)}</b></div>
            </div>
          </section>
        </div>
      )}

      {bookOpen && createPortal(
        <div className="overlay open" onMouseDown={(e) => e.target === e.currentTarget && setBookOpen(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="ab-title">
            <div className="m-head">
              <h2 id="ab-title">Address book</h2>
              <button type="button" className="x" onClick={() => setBookOpen(false)} aria-label="Close">
                <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
            <div className="m-body">
              <p className="m-sub">Saved recipients appear as quick-select chips on the Send screen.</p>
              <form onSubmit={handleAddContact} style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
                <input
                  type="text"
                  placeholder="Contact name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  style={{ height: 40, borderRadius: 12, border: '1px solid var(--pp-line-2)', padding: '0 12px', fontSize: 13 }}
                />
                <input
                  type="text"
                  className="mono"
                  placeholder="0x... wallet address"
                  value={newAddr}
                  onChange={(e) => setNewAddr(e.target.value)}
                  style={{ height: 40, borderRadius: 12, border: '1px solid var(--pp-line-2)', padding: '0 12px', fontSize: 13 }}
                />
                {bookErr && <div className="err show">{bookErr}</div>}
                <button type="submit" className="btn primary block">Add contact</button>
              </form>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {contacts.length === 0 ? (
                  <p className="m-sub" style={{ margin: 0 }}>No saved contacts yet.</p>
                ) : (
                  contacts.map((c) => (
                    <div key={c.address} className="sec-row" style={{ padding: '8px 0' }}>
                      <div className="t">
                        <b>{c.name}</b>
                        <small className="mono">{short(c.address)}</small>
                      </div>
                      <button type="button" className="link" onClick={() => handleRemoveContact(c.address)}>Remove</button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>,
        portalRoot
      )}

      <SeedVaultDialog
        open={vaultDialog.open}
        mode={vaultDialog.mode}
        onClose={() => setVaultDialog((v) => ({ ...v, open: false }))}
      />

      {reseedFlow.modal}
    </div>
  );
}
