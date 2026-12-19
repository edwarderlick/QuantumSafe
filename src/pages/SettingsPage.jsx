import React, { useState } from 'react';
import { isAddress } from 'viem';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useWallet } from '../context/WalletContext';
import { getExplorerTxUrl, getExplorerAddressUrl } from '../contracts/addresses';
import { Alert, Badge, Button, PageHead, WalletLogo, LiveNet, FaucetLink, detectInjectedWallet, ActionReadyBanner, MigrateAccountBanner, WotsBurnNote, WotsRotationPrompt, AddressCopy, ErrorDetails, actionBusyLabel } from '../components/ui';
import { humanizeUserError, isCanceledByUser } from '../utils/userErrors';
import { motion } from 'framer-motion';
import { AnimatedNumber, Stagger, StaggerItem, EASE } from '../motion';
import { PageAura } from '../components/Atmosphere';
import { addContact, deleteContact, listContacts, renameContact } from '../utils/addressBook';

export default function SettingsPage() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const {
    isConnected,
    shortAddress,
    address,
    signaturesLeft,
    keyBatch,
    reseedKeyAction,
    backupWotsKeyAction,
    restoreWotsKeyAction,
    startOverLocalAccountAction,
    showSkippedLegacyAccountsAction,
    hasHiddenLegacyAccounts,
    legacyAccountAddress,
    legacyAccounts,
    wotsUnlocked,
    openModal,
    activeValidator,
    topUpPaymasterAction,
    paymasterDeposit,
    smartAccountAddress,
    isAccountDeployed,
    chainConfig,
    nativeSymbol,
    contractAddresses,
    needsMigration,
    isFactoryAccountDeployed,
    isPaymasterSponsored,
  } = wallet;
  const mustCreate = !isAccountDeployed || (needsMigration && !isFactoryAccountDeployed);
  const symbol = nativeSymbol || chainConfig.symbol;

  const [reseed, setReseed] = useState({ status: 'idle' });
  const [topUp, setTopUp] = useState({ status: 'idle' });
  const [customTopUp, setCustomTopUp] = useState('');
  const [vaultMsg, setVaultMsg] = useState({ status: 'idle' });
  const [contacts, setContacts] = useState(() => listContacts());
  const [newContact, setNewContact] = useState({ name: '', address: '' });
  const [bookMsg, setBookMsg] = useState(null);
  const [editingId, setEditingId] = useState('');
  const [editingName, setEditingName] = useState('');

  const isPq = activeValidator === 'pq';
  const sigPct = Math.max(0, Math.min(100, (Number(signaturesLeft) / 16) * 100));
  const low = Number(signaturesLeft) <= 2;

  const handleReseed = async () => {
    if (!isConnected) {
      openModal();
      return;
    }
    if (mustCreate) {
      navigate('/create-account');
      return;
    }
    if (!isPq) {
      navigate('/validator-switch');
      return;
    }
    const confirmed = window.confirm(
      'Reseed Winternitz OTS batch #' +
        (keyBatch + 1) +
        `?\n\nThis generates 16 new one-time keys and updates HashBasedValidator on ${chainConfig.name}. Your smart-account address stays the same.`
    );
    if (!confirmed) return;
    setReseed({ status: 'pending' });
    try {
      const res = await reseedKeyAction();
      setReseed({
        status: 'success',
        nextBatch: res.nextBatch,
        txHash: res.txHash,
        note: res.previousKeyUsed ? 'The earlier attempt already used a one-time key.' : '',
      });
    } catch (err) {
      console.error('Settings reseed error:', err);
      if (isCanceledByUser(err)) {
        setReseed({ status: 'idle' });
        return;
      }
      setReseed({ status: 'error', error: err });
    }
  };

  const handleTopUp = async (amt) => {
    if (!isConnected) {
      openModal();
      return;
    }
    const value = String(amt ?? '').trim();
    const n = parseFloat(value);
    if (!value || !Number.isFinite(n) || n <= 0) {
      setTopUp({ status: 'error', error: new Error(`Enter how much ${symbol} to add to the paymaster deposit.`) });
      return;
    }
    setTopUp({ status: 'pending', amount: value });
    try {
      const res = await topUpPaymasterAction(value);
      setTopUp({ status: 'success', amount: value, txHash: res?.txHash });
      setCustomTopUp('');
    } catch (err) {
      setTopUp({ status: 'error', amount: value, error: err });
    }
  };

  const submitCustomTopUp = (e) => {
    e.preventDefault();
    handleTopUp(customTopUp);
  };

  const buildManifest = () => ({
    owner: address || null,
    smartAccount: isConnected ? smartAccountAddress || null : null,
    standard: 'ERC-4337 Quantum Safe account',
    activeValidator: activeValidator === 'pq' ? 'HashBasedValidator (Winternitz OTS)' : 'ECDSAValidator',
    contracts: {
      entryPoint: contractAddresses.entryPoint,
      hashBasedValidator: contractAddresses.hashBasedValidator,
      ecdsaValidator: contractAddresses.ecdsaValidator,
      accountFactory: contractAddresses.accountFactory,
      basicPaymaster: contractAddresses.basicPaymaster,
    },
    keyBatch: isPq
      ? {
          batchNumber: keyBatch,
          signaturesRemaining: signaturesLeft,
          signaturesCapacity: 16,
          quantumSafe: true,
        }
      : { quantumSafe: false, note: 'ECDSA has unlimited signatures; Winternitz OTS batches apply after you switch validator.' },
    network: `${chainConfig.name} (Chain ID: ${chainConfig.chainId})`,
    rpc: chainConfig.rpcUrl,
    notice: 'Testnet prototype. Winternitz OTS seeds are encrypted in this browser. Back up the encrypted file. No on-chain freeze exists in this release.',
    generatedAt: new Date().toISOString(),
  });

  const downloadManifest = () => {
    const manifest = buildManifest();
    const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'quantumsafe-manifest-' + (shortAddress || 'disconnected') + '.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const pmValue = paymasterDeposit != null ? parseFloat(paymasterDeposit) : null;

  return (
    <Layout>
      <div className="page">
        <PageAura />
        <div className="container">
          <PageHead eyebrow="Settings" title="Keys & settings">
            Check your quantum-safe key health, refresh keys, and manage the gas paymaster.
          </PageHead>
          <MigrateAccountBanner hideIfNothingToMove />
          <ActionReadyBanner needAccount={false} />
          <WotsBurnNote />
          <WotsRotationPrompt loading={reseed.status === 'pending'} onReseed={handleReseed} />

          <Stagger onMount className="grid grid-2" stagger={0.1}>
            {/* Key health */}
            <StaggerItem className="card dash-security">
              <div className="card-title">
                <h3>Key health</h3>
                {isPq ? (
                  <Badge tone={low ? 'red' : 'green'} dot={low ? 'red' : ''}>{low ? 'Low' : 'Healthy'}</Badge>
                ) : (
                  <Badge tone="amber" dot="amber">ECDSA</Badge>
                )}
              </div>
              {isPq ? (
                <>
                  <div className="stat-value" style={{ fontSize: 44 }}>
                    <AnimatedNumber value={Number(signaturesLeft) || 0} decimals={0} startOnView={false} /><span className="stat-unit">of 16 left</span>
                  </div>
                  <div className={'progress mt-16 ' + (low ? 'low' : '')}><motion.span initial={{ scaleX: 0 }} animate={{ scaleX: sigPct / 100 }} transition={{ duration: 1.2, ease: EASE, delay: 0.3 }} /></div>
                  <p className="text-muted">
                    {signaturesLeft} of 16 Winternitz OTS signatures left in batch #{keyBatch}. Each key signs once. The last key is saved to start a new batch.
                  </p>
                </>
              ) : (
                <>
                  <div className="stat-value" style={{ fontSize: 32 }}>Unlimited</div>
                  <p className="text-muted">Classic ECDSA can sign as often as you like. Switch to Winternitz OTS when you want one-time hash-based keys.</p>
                </>
              )}
              <div className="kv">
                <div className="kv-row"><span>Active validator</span><span>{isPq ? 'Winternitz OTS (quantum-safe)' : 'ECDSA (classic)'}</span></div>
                <div className="kv-row"><span>Key batch</span><span>{isPq ? 'Batch #' + keyBatch : 'N/A until Winternitz OTS is on'}</span></div>
              </div>
              {!isPaymasterSponsored && isPq && (
                <div className="mt-16">
                  <Alert tone="warn" title="This account pays UserOp gas">
                    The paymaster is allowlist-only. Reseed needs native token on the smart account. Deposit on Send first if a rotation fails.
                  </Alert>
                </div>
              )}
              <div className="mt-24">
                <Button
                  block
                  variant="primary"
                  arrow={reseed.status !== 'pending'}
                  id="reseed-canopy-btn"
                  loading={reseed.status === 'pending'}
                  disabled={reseed.status === 'pending'}
                  onClick={
                    mustCreate
                      ? () => navigate('/create-account')
                      : isPq
                      ? handleReseed
                      : () => navigate('/validator-switch')
                  }
                >
                  {mustCreate
                    ? 'Create your smart account first'
                    : !isPq
                    ? 'Switch to Winternitz OTS to use batches'
                    : reseed.status === 'pending'
                    ? 'Signing…'
                    : reseed.status === 'success'
                    ? 'Batch #' + reseed.nextBatch + ' online · 16 keys ready'
                    : reseed.status === 'error'
                    ? 'Reseed failed · try again'
                    : 'Refresh & rotate keys now'}
                </Button>
              </div>
              {reseed.status === 'success' && (
                <div className="mt-16">
                  <Alert tone="success" title="Post-quantum key reseed succeeded">
                    Fresh batch #{reseed.nextBatch} active with 16 one-time signatures.{' '}
                    {reseed.note ? <>{reseed.note} </> : null}
                    <a href={getExplorerTxUrl(reseed.txHash, chainConfig.chainId)} target="_blank" rel="noreferrer">View transaction ↗</a>
                  </Alert>
                </div>
              )}
              {reseed.status === 'error' && (
                <div className="mt-16">
                  <Alert tone="error" title={humanizeUserError(reseed.error).title} onClose={() => setReseed({ status: 'idle' })}>
                  <ErrorDetails error={reseed.error} />
                </Alert>
                </div>
              )}
            </StaggerItem>

            {/* Paymaster */}
            <StaggerItem className="card dash-pay">
              <div className="card-title">
                <h3>Paymaster deposit</h3>
                <Badge tone="pink">EntryPoint deposit</Badge>
              </div>
              <p className="text-muted mt-0">The on-chain fee pool deposited in the EntryPoint for the BasicPaymaster. It pays inner UserOp gas only for allowlisted accounts. Other accounts pay from their smart account balance.</p>
              <div className="stat-value" style={{ fontSize: 44 }} id="settings-paymaster-deposit-val">
                {pmValue != null
                  ? <><AnimatedNumber value={pmValue} decimals={4} startOnView={false} /><span className="stat-unit">{symbol}</span></>
                  : <span className="stat-unit">Reading EntryPoint…</span>}
              </div>
              <div className="deposit-bar mt-24">
                <span className="label" style={{ width: '100%' }}>Top up from wallet</span>
                <button
                  type="button"
                  className="chip"
                  id="settings-topup-02-btn"
                  disabled={topUp.status === 'pending'}
                  onClick={() => handleTopUp('0.2')}
                >
                  +0.2 {symbol}
                </button>
                <button
                  type="button"
                  className="chip"
                  id="settings-topup-01-btn"
                  disabled={topUp.status === 'pending'}
                  onClick={() => handleTopUp('0.1')}
                >
                  +0.1 {symbol}
                </button>
                <button
                  type="button"
                  className="chip"
                  id="settings-topup-005-btn"
                  disabled={topUp.status === 'pending'}
                  onClick={() => handleTopUp('0.05')}
                >
                  +0.05 {symbol}
                </button>
                <form className="deposit-custom" onSubmit={submitCustomTopUp}>
                  <div className="input-wrap">
                    <input
                      id="settings-topup-custom-input"
                      className="input"
                      type="number"
                      min="0"
                      step="any"
                      placeholder="Custom"
                      autoComplete="off"
                      value={customTopUp}
                      disabled={topUp.status === 'pending'}
                      onChange={(e) => setCustomTopUp(e.target.value)}
                    />
                    <span className="input-suffix">{symbol}</span>
                  </div>
                  <Button
                    type="submit"
                    variant="outline"
                    icon="plus"
                    id="settings-topup-paymaster-btn"
                    loading={topUp.status === 'pending'}
                    disabled={topUp.status === 'pending'}
                  >
                    {topUp.status === 'pending' ? actionBusyLabel(1) : 'Top up'}
                  </Button>
                </form>
              </div>
              {topUp.status === 'success' && (
                <div className="mt-16">
                  <Alert tone="success" onClose={() => setTopUp({ status: 'idle' })}>
                    Topped up the paymaster deposit by {topUp.amount} {symbol} on the EntryPoint.
                    {topUp.txHash && (
                      <>
                        {' '}
                        <a href={getExplorerTxUrl(topUp.txHash, chainConfig.chainId)} target="_blank" rel="noreferrer">View transaction ↗</a>
                      </>
                    )}
                  </Alert>
                </div>
              )}
              {topUp.status === 'error' && (
                <div className="mt-16">
                  <Alert tone="error" title={humanizeUserError(topUp.error).title} onClose={() => setTopUp({ status: 'idle' })}>
                    <ErrorDetails error={topUp.error} />
                  </Alert>
                </div>
              )}
            </StaggerItem>
          </Stagger>

          <div className="card mt-24">
            <div className="card-title">
              <h3>Quantum key backup</h3>
              {wotsUnlocked ? <Badge tone="green" dot="">Unlocked</Badge> : <Badge tone="amber" dot="amber">Locked</Badge>}
            </div>
            <p className="text-muted mt-0">
              The Winternitz OTS seed is encrypted with your passphrase. Download a backup before you clear this site or switch browsers. The encrypted backup file includes the used-key record. Keys already used on-chain still cannot sign.
            </p>
            <div className="row-wrap mt-16">
              <Button
                variant="primary"
                icon="download"
                id="settings-backup-wots-btn"
                loading={vaultMsg.status === 'backup'}
                onClick={async () => {
                  if (!isConnected) {
                    openModal();
                    return;
                  }
                  setVaultMsg({ status: 'backup' });
                  try {
                    await backupWotsKeyAction();
                    setVaultMsg({ status: 'backup-ok' });
                  } catch (err) {
                    setVaultMsg({ status: 'error', error: err });
                  }
                }}
              >
                Back up your quantum key
              </Button>
              <Button
                variant="secondary"
                icon="key"
                id="settings-restore-wots-btn"
                loading={vaultMsg.status === 'restore'}
                onClick={async () => {
                  if (!isConnected) {
                    openModal();
                    return;
                  }
                  setVaultMsg({ status: 'restore' });
                  try {
                    const restore = await restoreWotsKeyAction();
                    setVaultMsg({
                      status: 'restore-ok',
                      spentLedgerMissing: !!restore?.spentLedgerMissing,
                    });
                  } catch (err) {
                    if (isCanceledByUser(err)) {
                      setVaultMsg({ status: 'idle' });
                      return;
                    }
                    setVaultMsg({ status: 'error', error: err });
                  }
                }}
              >
                Restore from backup
              </Button>
            </div>
            {vaultMsg.status === 'backup-ok' && (
              <div className="mt-16">
                <Alert tone="success" title="Backup downloaded" onClose={() => setVaultMsg({ status: 'idle' })}>
                  Keep the JSON file and your passphrase together. The used-key record is included in this encrypted backup.
                </Alert>
              </div>
            )}
            {vaultMsg.status === 'restore-ok' && (
              <div className="mt-16">
                <Alert
                  tone={vaultMsg.spentLedgerMissing ? 'warn' : 'success'}
                  title={vaultMsg.spentLedgerMissing ? 'Backup restored — used-key record missing' : 'Backup restored'}
                  onClose={() => setVaultMsg({ status: 'idle' })}
                >
                  {vaultMsg.spentLedgerMissing
                    ? 'This older backup had no used-key record. Rotate or reseed before sending. Keys already used on-chain still cannot sign.'
                    : 'Your encrypted quantum key is in this browser. The used-key record from the backup was merged. Keys already used on-chain still cannot sign.'}
                </Alert>
              </div>
            )}
            {vaultMsg.status === 'error' && (
              <div className="mt-16">
                <Alert tone="error" title={humanizeUserError(vaultMsg.error).title} onClose={() => setVaultMsg({ status: 'idle' })}>
                  <ErrorDetails error={vaultMsg.error} />
                </Alert>
              </div>
            )}
          </div>

          <div className="card mt-24">
            <div className="card-title">
              <h3>Address book</h3>
              <Badge>{contacts.length} saved</Badge>
            </div>
            <p className="text-muted mt-0">Names stay on this device. Pick them on Send instead of pasting an address every time.</p>
            <form
              className="contact-add"
              onSubmit={(e) => {
                e.preventDefault();
                setBookMsg(null);
                try {
                  addContact(newContact);
                  setContacts(listContacts());
                  setNewContact({ name: '', address: '' });
                  setBookMsg({ tone: 'success', text: 'Contact saved.' });
                } catch (err) {
                  setBookMsg({ tone: 'error', text: err.message });
                }
              }}
            >
              <div className="field">
                <label className="field-label" htmlFor="book-name">Name</label>
                <input
                  id="book-name"
                  className="input"
                  placeholder="Alice"
                  value={newContact.name}
                  onChange={(e) => setNewContact((c) => ({ ...c, name: e.target.value }))}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="book-address">Address</label>
                <input
                  id="book-address"
                  className={'input mono ' + (newContact.address && !isAddress(newContact.address, { strict: false }) ? 'bad' : '')}
                  placeholder="0x…"
                  autoComplete="off"
                  spellCheck={false}
                  value={newContact.address}
                  onChange={(e) => setNewContact((c) => ({ ...c, address: e.target.value }))}
                />
              </div>
              <Button type="submit" icon="plus">Add contact</Button>
            </form>
            {bookMsg ? (
              <div className="mt-16">
                <Alert tone={bookMsg.tone === 'error' ? 'error' : 'success'} onClose={() => setBookMsg(null)}>
                  {bookMsg.text}
                </Alert>
              </div>
            ) : null}
            {contacts.length === 0 ? (
              <p className="text-muted mb-0 mt-16">No contacts yet.</p>
            ) : (
              <ul className="contact-list">
                {contacts.map((c) => (
                  <li key={c.id} className="contact-row">
                    <div className="contact-row-copy">
                      {editingId === c.id ? (
                        <form
                          className="contact-rename"
                          onSubmit={(e) => {
                            e.preventDefault();
                            try {
                              renameContact(c.id, editingName);
                              setContacts(listContacts());
                              setEditingId('');
                              setBookMsg({ tone: 'success', text: 'Renamed.' });
                            } catch (err) {
                              setBookMsg({ tone: 'error', text: err.message });
                            }
                          }}
                        >
                          <input
                            className="input"
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            aria-label="New contact name"
                          />
                          <Button type="submit" size="sm">Save</Button>
                          <button type="button" className="link-btn text-sm" onClick={() => setEditingId('')}>
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <>
                          <strong>{c.name}</strong>
                          <AddressCopy value={c.address} />
                        </>
                      )}
                    </div>
                    {editingId === c.id ? null : (
                      <div className="contact-row-actions">
                        <button
                          type="button"
                          className="link-btn text-sm"
                          onClick={() => {
                            setEditingId(c.id);
                            setEditingName(c.name);
                          }}
                        >
                          Rename
                        </button>
                        <button
                          type="button"
                          className="link-btn text-sm"
                          onClick={() => {
                            deleteContact(c.id);
                            setContacts(listContacts());
                            if (editingId === c.id) setEditingId('');
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Account */}
          <div className="card mt-24">
            <div className="card-title">
              <h3>Account details</h3>
              <button type="button" className="link-btn text-sm" onClick={() => navigate(mustCreate ? '/create-account' : '/validator-switch')}>Change security →</button>
            </div>
            <div className="kv">
              <div className="kv-row">
                <span>Owner wallet</span>
                <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                  <span className={'wallet-chip' + (address ? ' mono text-sm break' : '')}>
                    {address ? <WalletLogo id={detectInjectedWallet().id} size={16} /> : null}
                    {address ? <AddressCopy value={address} /> : 'Not connected'}
                  </span>
                </span>
              </div>
              <div className="kv-row">
                <span>Smart account</span>
                <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                  {isConnected && smartAccountAddress ? <AddressCopy value={smartAccountAddress} /> : '—'}
                </span>
              </div>
              <div className="kv-row"><span>Network</span><LiveNet extra={null} /></div>
            </div>

            {needsMigration && (legacyAccountAddress || (Array.isArray(legacyAccounts) && legacyAccounts.length > 0)) ? (
              <div className="mt-16">
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    if (!isConnected) {
                      openModal();
                      return;
                    }
                    const ok = window.confirm(
                      'Start over in this browser for this wallet?\n\nThis hides leftover old Quantum Safe accounts here so you can use a new account. It does not delete MetaMask, and it does not delete on-chain contracts or leftover funds.'
                    );
                    if (!ok) return;
                    startOverLocalAccountAction();
                    navigate(isAccountDeployed ? '/dashboard' : '/create-account');
                  }}
                >
                  Start over in this browser
                </Button>
              </div>
            ) : null}
            {hasHiddenLegacyAccounts ? (
              <div className="mt-16">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    if (!isConnected) {
                      openModal();
                      return;
                    }
                    showSkippedLegacyAccountsAction();
                    navigate('/dashboard');
                  }}
                >
                  Show hidden old accounts
                </Button>
              </div>
            ) : null}

            <details className="disclosure mt-16">
              <summary>Advanced: key manifest (JSON)</summary>
              <div className="disclosure-body">
                <p className="text-muted mt-0">A summary of your account's validator and key batch. No private keys are included.</p>
                <pre className="code">{JSON.stringify(buildManifest(), null, 2)}</pre>
                <Button variant="secondary" icon="download" className="mt-16" onClick={downloadManifest}>Download JSON Manifest</Button>
              </div>
            </details>
          </div>

          <div className="card mt-24">
            <div className="card-title">
              <h3>Testnet prototype</h3>
              <Badge>Honest limits</Badge>
            </div>
            <p className="text-muted mt-0">
              This release has no on-chain freeze. Winternitz OTS seeds are encrypted in this browser. Disconnect or idle locks the decrypted key. For test {symbol}, use the faucet.
            </p>
            <div className="row-wrap mt-16">
              <FaucetLink className="btn btn-secondary" />
              {smartAccountAddress ? (
                <a className="btn btn-outline no-arrow" href={getExplorerAddressUrl(smartAccountAddress, chainConfig.chainId)} target="_blank" rel="noreferrer">
                  View smart account ↗
                </a>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
