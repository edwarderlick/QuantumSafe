import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWallet } from '../context/WalletContext';
import { usesWots, validatorLabel, hybridAvailable } from '../utils/hybridValidator.js';
import { mustCreateSecurityAccount } from '../utils/securityUi.js';
import { getTimelockStatus } from '../utils/v2Account';
import { humanizeUserError, isCanceledByUser } from '../utils/userErrors';
import ConfirmDialog from '../components/ConfirmDialog';
import ActionTxModal from '../components/ActionTxModal';
import PendingUserOpBanner from '../components/PendingUserOpBanner';
import TokenApprovalsCard from '../components/TokenApprovalsCard';
import SeedVaultDialog from '../components/SeedVaultDialog';
import { useReseedFlow } from '../components/ReseedFlow';
import { ErrorDetails } from '../components/ui';
import { PremiumIcon } from '../components/PremiumSurface';
import { useTxStages } from '../motion';

export default function ValidatorSwitchPage() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const {
    isConnected,
    openModal,
    activeValidator,
    signaturesLeft,
    keyBatch,
    isLastKeyReserved,
    reseedKeyAction,
    isAccountDeployed,
    isCorrectChain,
    chainConfig,
    needsMigration,
    isFactoryAccountDeployed,
    isPaymasterSponsored,
    rawSmartAccountBalance,
    nativeSymbol,
    isV2Account,
    pendingValidatorSwitch,
    executeValidatorSwitchAction,
    cancelValidatorSwitchAction,
    hasLocalEncryptedWots,
  } = wallet;

  const symbol = nativeSymbol || chainConfig.symbol || 'QMS';
  const hybridEnabled = hybridAvailable(wallet.contractAddresses);
  const isCurrentPq = usesWots(activeValidator);
  const mustCreate = mustCreateSecurityAccount({ isAccountDeployed, isV2Account, needsMigration, isFactoryAccountDeployed });

  const [confirmTarget, setConfirmTarget] = useState(null); // 'pq' | 'hybrid' | 'ecdsa' | null
  const [switchState, setSwitchState] = useState({ status: 'idle' });
  const [switchModalOpen, setSwitchModalOpen] = useState(false);
  const [pendingActionState, setPendingActionState] = useState({ status: 'idle', kind: '' });
  const [pendingModalOpen, setPendingModalOpen] = useState(false);
  const [vaultDialog, setVaultDialog] = useState({ open: false, mode: 'backup' });
  const [reseedMsg, setReseedMsg] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const timelock = getTimelockStatus(pendingValidatorSwitch, nowMs);
  const hasPendingSwitch = isV2Account && timelock.active;

  useEffect(() => {
    if (!pendingValidatorSwitch) return undefined;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [pendingValidatorSwitch]);

  const needsAccountGas = !isPaymasterSponsored;
  const accountGasBal = Number.isFinite(rawSmartAccountBalance) ? rawSmartAccountBalance : 0;
  const accountNeedsDeposit = needsAccountGas && accountGasBal < 0.001;
  const switchStage = useTxStages(switchState.status === 'pending', 3, [1400, 3200]);
  const pendingActionStage = useTxStages(pendingActionState.status === 'pending', 3, [1400, 3200]);

  const reseedFlow = useReseedFlow({
    wallet,
    reseedKeyAction,
    isConnected,
    isAccountDeployed,
    isCorrectChain,
    chainConfig,
    onBlocked: () => {
      if (accountNeedsDeposit) {
        setReseedMsg({
          tone: 'err',
          text: `Deposit a small amount of ${symbol} to your smart account first to pay UserOp gas.`,
        });
        return true;
      }
      return false;
    },
    onSuccess: (res) => {
      setReseedMsg({ tone: 'ok', text: `Key batch #${res.nextBatch} is now active with 16 fresh one-time keys.` });
    },
    onError: (err) => {
      setReseedMsg({ tone: 'err', text: humanizeUserError(err).message });
    },
  });

  const runSwitch = async (targetScheme) => {
    setConfirmTarget(null);
    if (!isConnected) return openModal();
    if (!isCorrectChain) return wallet.switchToChain(wallet.activeChainId);
    if (mustCreate) return navigate('/create-account');
    if (targetScheme === activeValidator) return;
    if (isCurrentPq && targetScheme === 'ecdsa' && isLastKeyReserved) {
      setSwitchState({
        status: 'info',
        msg: 'The last one-time key is saved to start a new batch. Refresh signing keys first, then switch.',
      });
      return;
    }
    if (accountNeedsDeposit) {
      setSwitchState({
        status: 'error',
        error: new Error(`Smart account needs about 0.05 ${symbol} for UserOp gas before switching validators.`),
      });
      return;
    }
    setSwitchState({ status: 'pending' });
    setSwitchModalOpen(true);
    try {
      const result = await wallet.switchValidatorAction(targetScheme, isPaymasterSponsored);
      setSwitchState({
        status: 'success',
        proposed: !!result?.proposed,
        executeAfter: result?.pending?.executeAfter || null,
        txHash: result?.txHash,
        userOpHash: result?.userOpHash,
      });
    } catch (err) {
      if (isCanceledByUser(err)) {
        setSwitchState({ status: 'idle' });
        setSwitchModalOpen(false);
        return;
      }
      setSwitchState({ status: 'error', error: err, txHash: err?.txHash });
    }
  };

  const handleExecutePending = async () => {
    if (!isConnected) return openModal();
    setPendingActionState({ status: 'pending', kind: 'execute' });
    setPendingModalOpen(true);
    try {
      const res = await executeValidatorSwitchAction(isPaymasterSponsored);
      setPendingActionState({ status: 'success', kind: 'execute', txHash: res?.txHash, userOpHash: res?.userOpHash });
    } catch (err) {
      if (isCanceledByUser(err)) {
        setPendingActionState({ status: 'idle', kind: '' });
        setPendingModalOpen(false);
        return;
      }
      setPendingActionState({ status: 'error', kind: 'execute', error: err });
    }
  };

  const handleCancelPending = async () => {
    if (!isConnected) return openModal();
    setPendingActionState({ status: 'pending', kind: 'cancel' });
    setPendingModalOpen(true);
    try {
      const res = await cancelValidatorSwitchAction(isPaymasterSponsored);
      setPendingActionState({ status: 'success', kind: 'cancel', txHash: res?.txHash, userOpHash: res?.userOpHash });
    } catch (err) {
      if (isCanceledByUser(err)) {
        setPendingActionState({ status: 'idle', kind: '' });
        setPendingModalOpen(false);
        return;
      }
      setPendingActionState({ status: 'error', kind: 'cancel', error: err });
    }
  };

  const leavesCount = isCurrentPq && isAccountDeployed ? Math.max(0, Math.min(16, signaturesLeft ?? 0)) : 0;

  return (
    <div className="page">
      <PendingUserOpBanner />

      <div className="page-head">
        <div>
          <h1 className="title">Security</h1>
          <p className="sub">Manage the keys that protect your wallet.</p>
        </div>
      </div>

      <section className="sec-hero">
        <div className="sh-copy">
          <div className="fk">YOUR SECURITY</div>
          <div className="fv">
            {!isConnected || mustCreate
              ? 'Quantum-safe signing'
              : isCurrentPq
                ? 'Quantum-safe signing'
                : 'Classic ECDSA signing'}
          </div>
          <div className="fs">
            {!isConnected || mustCreate
              ? 'A fresh one-time key protects every signed action. Connect and deploy your smart account to activate W-OTS+.'
              : isCurrentPq
                ? `A fresh one-time key protects every signed action (Batch #${keyBatch}). Refresh your keys before they run out.`
                : 'Your smart account currently uses classic ECDSA. Turn on W-OTS+ or Hybrid for post-quantum protection.'}
          </div>
        </div>
        <div className="sh-meter">
          <div className="sh-num">
            <b>{isCurrentPq && isAccountDeployed ? leavesCount : 16}</b>
            <span>{isCurrentPq && isAccountDeployed ? 'of 16 left' : 'keys per set'}</span>
          </div>
          <div className="leaves">
            {Array.from({ length: 16 }, (_, i) => (
              <i key={i} className={isCurrentPq && isAccountDeployed ? (i < leavesCount ? 'on' : '') : ''} />
            ))}
          </div>
          <button
            type="button"
            className="fbtn"
            id="reseedBtn"
            onClick={() => {
              if (!isConnected) return openModal();
              if (mustCreate) return navigate('/create-account');
              if (!isCurrentPq) return setConfirmTarget('pq');
              return reseedFlow.start();
            }}
          >
            {!isConnected
              ? 'Connect wallet'
              : mustCreate
                ? 'Create smart account'
                : isCurrentPq
                  ? 'Refresh signing keys'
                  : 'Turn on W-OTS+'}
          </button>
        </div>
      </section>

      {hasPendingSwitch && (
        <div className="proto-notice warn">
          <div className="proto-notice-copy">
            <b>Validator switch scheduled ({timelock.ready ? 'Ready to execute' : timelock.remainingText + ' left'})</b>
            <span>Target: {validatorLabel(timelock.targetScheme)}. You can execute once the 24h timelock ends, or cancel anytime.</span>
          </div>
          <div className="proto-notice-actions">
            {timelock.ready && (
              <button type="button" className="proto-pill-btn primary" onClick={handleExecutePending}>Execute switch</button>
            )}
            <button type="button" className="proto-pill-btn" onClick={handleCancelPending}>Cancel</button>
          </div>
        </div>
      )}

      {switchState.status === 'info' && (
        <div className="proto-notice"><div className="proto-notice-copy"><b>Note</b><span>{switchState.msg}</span></div></div>
      )}
      {switchState.status === 'error' && (
        <div className="proto-notice err">
          <div className="proto-notice-copy">
            <b>Could not switch validator</b>
            <span>{humanizeUserError(switchState.error).message}</span>
            <ErrorDetails error={switchState.error} />
          </div>
        </div>
      )}
      {reseedMsg && (
        <div className={'proto-notice ' + reseedMsg.tone}>
          <div className="proto-notice-copy"><span>{reseedMsg.text}</span></div>
        </div>
      )}

      <div className="two">
        <section className="sheet pad">
          <div className="h-row">
            <h3>Validator</h3>
            <span className="tag g">{isAccountDeployed ? 'Active' : 'Not deployed'}</span>
          </div>
          <div className="sec-row">
            <div className="sec-ic"><PremiumIcon name="shield" size={16} /></div>
            <div className="t">
              <b>W-OTS+</b>
              <small>Hash-based, post-quantum signatures</small>
            </div>
            {activeValidator === 'pq' && isAccountDeployed ? (
              <span className="tag p">Current</span>
            ) : (
              <button type="button" className="link" onClick={() => setConfirmTarget('pq')}>Switch</button>
            )}
          </div>
          {hybridEnabled && (
            <div className="sec-row">
              <div className="sec-ic"><PremiumIcon name="key" size={16} /></div>
              <div className="t">
                <b>Hybrid</b>
                <small>ECDSA plus W-OTS+</small>
              </div>
              {activeValidator === 'hybrid' && isAccountDeployed ? (
                <span className="tag p">Current</span>
              ) : (
                <button type="button" className="link" onClick={() => setConfirmTarget('hybrid')}>Switch</button>
              )}
            </div>
          )}
          <div className="sec-row">
            <div className="sec-ic"><PremiumIcon name="key" size={16} /></div>
            <div className="t">
              <b>Standard ECDSA</b>
              <small>Classic Ethereum-style signature</small>
            </div>
            {activeValidator === 'ecdsa' && isAccountDeployed ? (
              <span className="tag p">Current</span>
            ) : (
              <button type="button" className="link" onClick={() => setConfirmTarget('ecdsa')}>Switch</button>
            )}
          </div>
          <div className="sec-row">
            <div className="sec-ic"><PremiumIcon name="clock" size={16} /></div>
            <div className="t">
              <b>Switch timelock</b>
              <small>A switch waits 24 hours before it applies</small>
            </div>
            <span className="tag n">24h</span>
          </div>
        </section>

        <section className="sheet pad">
          <div className="h-row">
            <h3>How your keys work</h3>
            <span className="tag n">{isAccountDeployed ? validatorLabel(activeValidator) : 'W-OTS+'}</span>
          </div>
          <div className="sec-how">
            <p>Each send, swap or batch uses one signing key. Your remaining keys stay ready for the next transaction.</p>
            <div className="mini-facts">
              <span>One key per action</span>
              <span>16 keys per set</span>
              <span>Refresh anytime</span>
            </div>
          </div>
        </section>

        <section className="sheet pad">
          <div className="h-row">
            <h3>Backup</h3>
            <span className={'tag ' + (hasLocalEncryptedWots ? 'g' : 'n')}>
              {hasLocalEncryptedWots ? 'Saved' : 'Not saved'}
            </span>
          </div>
          <div className="sec-row">
            <div className="t">
              <b>Encrypted backup</b>
              <small>Includes the used key record</small>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="link" onClick={() => setVaultDialog({ open: true, mode: 'backup' })}>
                Download
              </button>
              <button type="button" className="link" onClick={() => setVaultDialog({ open: true, mode: 'restore' })}>
                Restore
              </button>
            </div>
          </div>
        </section>

        <section className="sheet pad">
          <TokenApprovalsCard embedded />
        </section>
      </div>

      <ConfirmDialog
        open={!!confirmTarget}
        title={`Switch validator to ${confirmTarget ? validatorLabel(confirmTarget) : ''}?`}
        body={
          isV2Account
            ? 'On v2 accounts, validator changes enter a 24-hour timelock before taking effect. You can cancel anytime during the window.'
            : 'This updates the active signature validator on your smart account.'
        }
        confirmLabel="Confirm switch"
        onCancel={() => setConfirmTarget(null)}
        onConfirm={() => runSwitch(confirmTarget)}
      />

      <ActionTxModal
        open={switchModalOpen}
        status={switchState.status}
        stage={switchStage}
        title="Validator switch"
        result={switchState}
        error={switchState.error}
        onClose={() => setSwitchModalOpen(false)}
      />

      <ActionTxModal
        open={pendingModalOpen}
        status={pendingActionState.status}
        stage={pendingActionStage}
        title={pendingActionState.kind === 'cancel' ? 'Cancel scheduled switch' : 'Execute scheduled switch'}
        result={pendingActionState}
        error={pendingActionState.error}
        onClose={() => setPendingModalOpen(false)}
      />

      <SeedVaultDialog
        open={vaultDialog.open}
        mode={vaultDialog.mode}
        onClose={() => setVaultDialog((v) => ({ ...v, open: false }))}
      />

      {reseedFlow.modal}
    </div>
  );
}
