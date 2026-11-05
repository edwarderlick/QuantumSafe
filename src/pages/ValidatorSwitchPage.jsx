import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import validatorSwitchHtml from './raw/validator-switch_body.html?raw';
import { setupNavigation } from '../utils/navigation';
import { useWallet } from '../context/WalletContext';
import { syncHeaderWalletState } from '../utils/domWalletSync';
import { getExplorerTxUrl } from '../contracts/addresses';

export default function ValidatorSwitchPage() {
  const containerRef = useRef(null);
  const navigate = useNavigate();
  const wallet = useWallet();
  const {
    isConnected,
    openModal,
    activeValidator,
    signaturesLeft,
    keyBatch,
    isKeyLowWarning,
    reseedKeyAction,
  } = wallet;

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    // 1. Navigation clicks
    const cleanupNav = setupNavigation(root, navigate);

    // 2. Header wallet sync
    const cleanupHeader = syncHeaderWalletState(root, wallet, navigate);

    let currentScheme = activeValidator || 'pq';
    let isPaymasterSponsored = true;

    // Update Current Protection card
    const protTitle = root.querySelector('#current-protection-title');
    const protStatus = root.querySelector('#current-protection-status');
    if (protTitle && protStatus) {
      if (activeValidator === 'ecdsa') {
        protTitle.innerText = 'ECDSA (secp256k1)';
        protStatus.innerText = 'Classical EVM';
        protStatus.className = 'text-error font-semibold uppercase tracking-wider';
      } else {
        protTitle.innerText = 'W-OTS+ (Winternitz OTS)';
        protStatus.innerText = 'Quantum Resistant';
        protStatus.className = 'text-secondary font-semibold uppercase tracking-wider';
      }
    }

    // 3. Update signatures badge and warning
    const pqBadge = root.querySelector('#card-pq-signatures-badge');
    if (pqBadge) {
      pqBadge.innerText = `${signaturesLeft} / 16 (Batch #${keyBatch})`;
      if (isKeyLowWarning) {
        pqBadge.className = 'text-error font-bold';
      }
    }

    const lowWarningBanner = root.querySelector('#pq-low-signatures-alert');
    const warningSigCount = root.querySelector('#warning-sig-count');
    const warningBatchCount = root.querySelector('#warning-batch-count');

    if (lowWarningBanner) {
      if (isKeyLowWarning && currentScheme === 'pq') {
        lowWarningBanner.classList.remove('hidden');
        if (warningSigCount) warningSigCount.innerText = signaturesLeft.toString();
        if (warningBatchCount) warningBatchCount.innerText = keyBatch.toString();
      } else {
        lowWarningBanner.classList.add('hidden');
      }
    }

    // 4. Handle Reseed Action
    const handleReseed = async (btn) => {
      if (!isConnected) {
        openModal();
        return;
      }
      const prevText = btn ? btn.innerText : '';
      if (btn) {
        btn.innerText = '[ RESEEDING KEY BATCH ON QMS TESTNET... ]';
        btn.disabled = true;
      }
      try {
        const res = await reseedKeyAction();
        alert(
          `Success: Post-Quantum W-OTS+ Key Batch #${res.nextBatch} Generated & Broadcasted!\nTx: ${res.txHash.slice(
            0,
            16
          )}...\nSignatures Reset: 16 / 16 available.`
        );
        if (pqBadge) pqBadge.innerText = `16 / 16 (Batch #${res.nextBatch})`;
        if (lowWarningBanner) lowWarningBanner.classList.add('hidden');
      } catch (err) {
        console.error('Reseed error:', err);
        alert('Reseed failed: ' + (err?.shortMessage || err?.message));
      } finally {
        if (btn) {
          btn.innerText = prevText;
          btn.disabled = false;
        }
      }
    };

    const cardReseedBtn = root.querySelector('#btn-card-reseed');
    const switchReseedBtn = root.querySelector('#btn-reseed-switch');
    const warningReseedBtn = root.querySelector('#warning-reseed-btn');

    if (cardReseedBtn) cardReseedBtn.onclick = () => handleReseed(cardReseedBtn);
    if (switchReseedBtn) switchReseedBtn.onclick = () => handleReseed(switchReseedBtn);
    if (warningReseedBtn) warningReseedBtn.onclick = () => handleReseed(warningReseedBtn);

    window.selectEngine = function (engine) {
      const cardMldsa = root.querySelector('#card-mldsa');
      const cardSphincs = root.querySelector('#card-sphincs');
      const cardEcdsa = root.querySelector('#card-ecdsa');

      [cardMldsa, cardSphincs, cardEcdsa].forEach((c) => {
        if (c) {
          c.classList.remove('ring-2', 'ring-primary', 'bg-surface-container');
          c.classList.add('bg-surface-container-low');
        }
      });

      const activeCard =
        engine === 'mldsa' ? cardMldsa : engine === 'sphincs' ? cardSphincs : cardEcdsa;
      if (activeCard) {
        activeCard.classList.remove('bg-surface-container-low');
        activeCard.classList.add('ring-2', 'ring-primary', 'bg-surface-container');
      }

      currentScheme = engine === 'ecdsa' ? 'ecdsa' : 'pq';
      window.selectScheme(currentScheme);
    };

    window.selectScheme = function (scheme) {
      currentScheme = scheme;
      const cardEcdsa = root.querySelector('#card-ecdsa');
      const cardPq = root.querySelector('#card-mldsa');

      if (lowWarningBanner) {
        if (isKeyLowWarning && scheme === 'pq') {
          lowWarningBanner.classList.remove('hidden');
        } else {
          lowWarningBanner.classList.add('hidden');
        }
      }

      window.updateGasCalculations();
    };

    window.togglePaymaster = function () {
      const checkbox = root.querySelector('#paymaster-toggle');
      if (checkbox) isPaymasterSponsored = checkbox.checked;
      window.updateGasCalculations();
    };

    window.updateGasCalculations = function () {
      const metricBase = root.querySelector('#metric-base');
      const metricSubsidy = root.querySelector('#metric-subsidy');
      const metricNet = root.querySelector('#metric-net');

      if (currentScheme === 'pq') {
        if (metricBase) metricBase.innerText = '185,000';
        if (isPaymasterSponsored) {
          if (metricSubsidy) metricSubsidy.innerText = '-185,000';
          if (metricNet) metricNet.innerText = '0.0000 QMS (SPONSORED)';
        } else {
          if (metricSubsidy) metricSubsidy.innerText = '0';
          if (metricNet) metricNet.innerText = '0.000185 QMS';
        }
      } else {
        if (metricBase) metricBase.innerText = '21,000';
        if (metricSubsidy) metricSubsidy.innerText = '0';
        if (metricNet) metricNet.innerText = '0.000021 QMS';
      }
    };

    // REAL ON-CHAIN VALIDATOR SWITCHING
    const activateButton = Array.from(root.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Activate Selected Security Module')
    );

    const onActivateClick = async (e) => {
      e?.preventDefault();
      e?.stopPropagation();

      if (!isConnected) {
        openModal();
        return;
      }

      if (activateButton) {
        activateButton.innerText = '[ PROMPTING WALLET SIGNATURE... ]';
        activateButton.disabled = true;
      }

      const feedbackBox = root.querySelector('#switch-feedback-box');
      const statusMsg = root.querySelector('#switch-status-msg');
      const txLink = root.querySelector('#switch-tx-link');
      const userOpHashEl = root.querySelector('#switch-userop-hash');

      try {
        if (feedbackBox) {
          feedbackBox.classList.remove('hidden');
          if (statusMsg) statusMsg.innerText = '>> BROADCASTING setValidator USEROPERATION...';
        }

        const result = await wallet.switchValidatorAction(currentScheme, isPaymasterSponsored);

        if (feedbackBox) {
          if (statusMsg) {
            statusMsg.innerText = '>> VALIDATOR SWITCH MINED ON QMS TESTNET ✓';
            statusMsg.className = 'text-secondary-container font-bold uppercase';
          }
          if (txLink && result?.txHash) {
            txLink.href = getExplorerTxUrl(result.txHash);
            txLink.innerText = `${result.txHash.slice(0, 14)}...${result.txHash.slice(-8)}`;
          }
          if (userOpHashEl && result?.userOpHash) {
            userOpHashEl.innerText = `${result.userOpHash.slice(0, 14)}...${result.userOpHash.slice(-8)}`;
          }
        }

        if (activateButton) {
          activateButton.innerText = '[ VALIDATOR SWITCH CONFIRMED ✓ ]';
          activateButton.classList.add('bg-secondary-container', 'text-primary');
        }

        setTimeout(() => {
          navigate('/send-transfer');
        }, 2500);
      } catch (err) {
        console.error('Validator switch error:', err);
        const errMsg = err?.shortMessage || err?.message || 'Validator switch failed';
        if (feedbackBox && statusMsg) {
          statusMsg.innerText = `>> ERROR: ${errMsg}`;
          statusMsg.className = 'text-error font-bold uppercase';
        }
        if (activateButton) {
          activateButton.innerText = '[ RETRY VALIDATOR SWITCH ]';
          activateButton.disabled = false;
        }
      }
    };

    if (activateButton) {
      activateButton.onclick = onActivateClick;
    }

    // Initialize initial state
    window.selectScheme(currentScheme);

    return () => {
      cleanupNav();
      cleanupHeader();
      window.selectEngine = undefined;
      window.selectScheme = undefined;
      window.togglePaymaster = undefined;
      window.updateGasCalculations = undefined;
      if (activateButton) activateButton.onclick = null;
      if (cardReseedBtn) cardReseedBtn.onclick = null;
      if (switchReseedBtn) switchReseedBtn.onclick = null;
      if (warningReseedBtn) warningReseedBtn.onclick = null;
    };
  }, [
    navigate,
    wallet,
    isConnected,
    openModal,
    activeValidator,
    signaturesLeft,
    keyBatch,
    isKeyLowWarning,
    reseedKeyAction,
  ]);

  return <div ref={containerRef} dangerouslySetInnerHTML={{ __html: validatorSwitchHtml }} />;
}
