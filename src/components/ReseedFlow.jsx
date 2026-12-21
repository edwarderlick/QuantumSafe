import { mustCreateFirst } from '../utils/walletGates.js';
import { usesWots } from '../utils/hybridValidator.js';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWallet } from '../context/WalletContext';
import ConfirmDialog from './ConfirmDialog';
import ActionTxModal from './ActionTxModal';
import { isCanceledByUser } from '../utils/userErrors';

/**
 * Shared Reseed confirmation + animated live ActionTxModal flow used across
 * Settings, Dashboard, Validator Switch, and Send.
 */
export function useReseedFlow({ onSuccess, onError, onBlocked } = {}) {
  const navigate = useNavigate();
  const {
    isConnected,
    openModal,
    isAccountDeployed,
    isV2Account,
    needsMigration,
    isFactoryAccountDeployed,
    activeValidator,
    keyBatch,
    reseedKeyAction,
    chainConfig,
  } = useWallet();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [modal, setModal] = useState({ open: false, status: 'pending', stage: 0, result: null, error: null });
  const timerRef = useRef(null);

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => () => clearTimer(), []);

  const mustCreate = mustCreateFirst({ isAccountDeployed, isV2Account, needsMigration, isFactoryAccountDeployed });
  const nextBatchGuess = Number(keyBatch || 1) + 1;

  const startReseed = () => {
    if (!isConnected) {
      openModal();
      return;
    }
    if (mustCreate) {
      navigate('/create-account');
      return;
    }
    if (!usesWots(activeValidator)) {
      navigate('/validator-switch');
      return;
    }
    if (typeof onBlocked === 'function') {
      const blocked = onBlocked();
      if (blocked) return;
    }
    setConfirmOpen(true);
  };

  const runReseed = async () => {
    setConfirmOpen(false);
    clearTimer();
    setModal({ open: true, status: 'pending', stage: 0, result: null, error: null });
    try {
      const res = await reseedKeyAction({
        onStage: (s) => {
          setModal((prev) => ({ ...prev, stage: Math.max(prev.stage, s) }));
          if (s === 1) {
            clearTimer();
            timerRef.current = setTimeout(() => {
              setModal((prev) =>
                prev.open && prev.status === 'pending' ? { ...prev, stage: Math.max(prev.stage, 2) } : prev
              );
            }, 3500);
          }
        },
      });
      clearTimer();
      setModal({ open: true, status: 'success', stage: 3, result: res, error: null });
      onSuccess?.(res);
    } catch (err) {
      clearTimer();
      if (isCanceledByUser(err)) {
        setModal({ open: false, status: 'pending', stage: 0, result: null, error: null });
        return;
      }
      setModal({ open: true, status: 'error', stage: 1, result: null, error: err });
      onError?.(err);
    }
  };

  const closeModal = () => {
    clearTimer();
    setModal({ open: false, status: 'pending', stage: 0, result: null, error: null });
  };

  const activeNextBatch = modal.result?.nextBatch ?? nextBatchGuess;
  const steps = [
    {
      label: 'Generating 16 keys & saving backup JSON',
      sub: 'Creating a fresh batch and downloading your updated encrypted backup',
    },
    {
      label: 'Confirm transaction in your wallet',
      sub: 'Approve the on-chain rotation popup (may take a few seconds to appear)',
    },
    {
      label: `Confirming on ${chainConfig.shortName}`,
      sub: `Waiting for the network to activate batch #${activeNextBatch}`,
    },
    {
      label: `Batch #${activeNextBatch} active`,
      sub: '16 fresh post-quantum one-time keys ready',
    },
  ];

  const walletCue =
    modal.stage === 0
      ? 'Save the encrypted backup JSON that downloads — a wallet transaction popup will follow right after.'
      : 'Check your wallet popup to approve the on-chain rotation transaction (it may take a few seconds to appear).';

  const pendingTitle =
    modal.stage === 0
      ? 'Generating 16 fresh keys…'
      : modal.stage === 1
      ? 'Check your wallet to approve'
      : `Confirming on ${chainConfig.shortName}…`;

  const ReseedModals = (
    <>
      <ConfirmDialog
        id="reseed-confirm-dialog"
        open={confirmOpen}
        title={`Start key batch #${nextBatchGuess}?`}
        summary={`Reseeding creates 16 fresh post-quantum one-time keys and updates HashBasedValidator on ${chainConfig.name}.`}
        steps={[
          'Generate 16 fresh post-quantum one-time keys and download your updated encrypted backup JSON.',
          'Confirm the on-chain rotation transaction in your wallet popup (this may take a few seconds to appear).',
          'Wait for confirmation on the network. Your smart-account address stays the same.',
        ]}
        confirmLabel="Generate & rotate keys"
        cancelLabel="Not now"
        onConfirm={runReseed}
        onCancel={() => setConfirmOpen(false)}
      />
      <ActionTxModal
        id="reseed-tx-modal"
        open={modal.open}
        status={modal.status}
        steps={steps}
        stage={modal.stage}
        pendingTitle={pendingTitle}
        pendingNote={`Rotating Winternitz OTS keys to batch #${activeNextBatch} on ${chainConfig.name}.`}
        walletCue={walletCue}
        error={modal.error}
        onClose={closeModal}
        successTitle={`Batch #${activeNextBatch} is active`}
        successSubtitle={`16 fresh post-quantum one-time keys are ready on ${chainConfig.name}. Your address stayed the same.`}
        rows={[
          { label: 'Active batch', value: `Batch #${activeNextBatch}` },
          { label: 'Signatures left', value: '16 / 16' },
          { label: 'Network', value: chainConfig.name },
        ]}
        note={
          modal.result?.previousKeyUsed
            ? 'The earlier attempt already used a one-time key.'
            : ''
        }
        txHash={modal.result?.txHash || ''}
        userOpHash={modal.result?.userOpHash || ''}
      />
    </>
  );

  return {
    startReseed,
    reseedBusy: modal.open && modal.status === 'pending',
    ReseedModals,
  };
}

