import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import dashboardHtml from './raw/dashboard_body.html?raw';
import { setupNavigation } from '../utils/navigation';
import { useWallet } from '../context/WalletContext';
import { syncHeaderWalletState } from '../utils/domWalletSync';

export default function DashboardPage() {
  const containerRef = useRef(null);
  const navigate = useNavigate();
  const wallet = useWallet();
  const {
    isConnected,
    shortAddress,
    address,
    balance,
    disconnect,
    smartAccountAddress,
    shortSmartAddress,
    activeValidator,
    signaturesLeft,
    keyBatch,
    isKeyLowWarning,
    reseedKeyAction,
    openModal,
  } = wallet;

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    // 1. Setup standard nav clicks
    const cleanupNav = setupNavigation(root, navigate);

    // 2. Setup header wallet sync
    const cleanupHeader = syncHeaderWalletState(root, wallet, navigate);

    // 3. Update Security Dashboard Card
    const valIcon = root.querySelector('#dash-validator-icon');
    const valName = root.querySelector('#dash-validator-name');
    const qBadge = root.querySelector('#dash-quantum-badge');
    const qDot = root.querySelector('#dash-quantum-dot');
    const sigCount = root.querySelector('#dash-signatures-count');
    const keyBatchEl = root.querySelector('#dash-key-batch');
    const quickSwitchBtn = root.querySelector('#dash-quick-switch-btn');
    const quickReseedBtn = root.querySelector('#dash-quick-reseed-btn');

    const isPq = activeValidator === 'pq';

    if (valIcon) valIcon.innerText = isPq ? 'W' : 'E';
    if (valName) {
      valName.innerText = isPq
        ? 'Post-Quantum Guard (W-OTS+)'
        : 'Standard EVM (ECDSA secp256k1)';
    }

    if (qBadge) {
      if (isPq) {
        qBadge.innerText = 'POST-QUANTUM W-OTS+ ACTIVE';
        qBadge.className =
          'font-code-meta text-xs sm:text-sm font-bold text-primary bg-secondary-container px-2 py-0.5 border border-primary';
      } else {
        qBadge.innerText = 'POST-QUANTUM READY (ECDSA ACTIVE)';
        qBadge.className =
          'font-code-meta text-xs sm:text-sm font-bold text-primary bg-surface-container-high px-2 py-0.5 border border-primary';
      }
    }

    if (qDot) {
      qDot.className = isPq
        ? 'w-2.5 h-2.5 bg-secondary-container inline-block border border-primary animate-pulse'
        : 'w-2.5 h-2.5 bg-error inline-block border border-error';
    }

    if (sigCount) {
      if (isPq) {
        sigCount.innerHTML = `${signaturesLeft} / 16 Remaining ${
          isKeyLowWarning
            ? '<span class="text-error font-bold text-xs">[ ⚠ LOW ]</span>'
            : '<span class="text-secondary font-bold text-xs">[ HEALTHY ]</span>'
        }`;
      } else {
        sigCount.innerText = 'Unlimited (Classical EVM)';
      }
    }

    if (keyBatchEl) {
      keyBatchEl.innerText = isPq ? `Batch #${keyBatch}` : 'N/A';
    }

    if (quickSwitchBtn) {
      quickSwitchBtn.onclick = () => navigate('/validator-switch');
    }

    const handleReseed = async (btn) => {
      if (!isConnected) {
        openModal();
        return;
      }
      const prevText = btn ? btn.innerText : '';
      if (btn) {
        btn.innerText = '[ RESEEDING... ]';
        btn.disabled = true;
      }
      try {
        const res = await reseedKeyAction();
        alert(
          `Post-Quantum Key Batch #${res.nextBatch} Successfully Reseeded on QMS Testnet!\nTx: ${res.txHash.slice(
            0,
            16
          )}...\nRemaining signatures reset to 16.`
        );
      } catch (err) {
        alert('Reseed failed: ' + (err?.shortMessage || err?.message));
      } finally {
        if (btn) {
          btn.innerText = prevText;
          btn.disabled = false;
        }
      }
    };

    if (quickReseedBtn) {
      quickReseedBtn.onclick = () => handleReseed(quickReseedBtn);
    }

    // Connect re-key early button in Section 58
    const rekeyEarlyBtn = Array.from(root.querySelectorAll('button')).find((b) =>
      b.textContent.includes('RE-KEY EARLY')
    );
    if (rekeyEarlyBtn) {
      rekeyEarlyBtn.onclick = () => handleReseed(rekeyEarlyBtn);
    }

    // 4. Update dashboard specific wallet address badge
    if (isConnected && shortAddress) {
      // Find elements containing '0x71C8' or 'WALLET:' or placeholder accounts
      const allSpans = root.querySelectorAll('span');
      allSpans.forEach((s) => {
        if (s.innerText.includes('0x71C8') || s.innerText.includes('0x7F')) {
          s.innerText = shortSmartAddress || shortAddress;
          s.title = `Smart Account: ${smartAccountAddress}\nEOA Signer: ${address}`;
        }
        if (s.innerText.includes('ECDSA') && activeValidator === 'pq') {
          s.innerText = 'W-OTS+ [ PQ ENCLAVE ]';
        }
      });

      // Update QMS balance with real smart account balance
      const balanceDisplay = root.querySelector('.font-display');
      if (balanceDisplay) {
        const amt = wallet.smartAccountBalance ? wallet.smartAccountBalance.split(' ')[0] : '0.0000';
        balanceDisplay.innerHTML = `${amt}<span class="text-headline-xl text-secondary"> QMS</span>`;
      }
    }

    // 4. Setup dashboard quick action buttons
    const deployBtn = root.querySelector('#btn-deploy');
    const switchBtn = root.querySelector('#btn-switch');
    const sendBtn = root.querySelector('#btn-send');
    const settingsBtn = root.querySelector('#btn-settings');

    const onDeploy = () => navigate('/create-account');
    const onSwitch = () => navigate('/validator-switch');
    const onSend = () => navigate('/send-transfer');
    const onSettings = () => navigate('/settings');

    if (deployBtn) deployBtn.addEventListener('click', onDeploy);
    if (switchBtn) switchBtn.addEventListener('click', onSwitch);
    if (sendBtn) sendBtn.addEventListener('click', onSend);
    if (settingsBtn) settingsBtn.addEventListener('click', onSettings);

    // Catch other contextual buttons in Dashboard
    const allButtons = root.querySelectorAll('button');
    allButtons.forEach((btn) => {
      const text = btn.textContent.trim();
      if (text.includes('DEPLOY SMART ACCOUNT')) {
        btn.addEventListener('click', onDeploy);
      } else if (text.includes('SWITCH VALIDATOR')) {
        btn.addEventListener('click', onSwitch);
      } else if (text.includes('SEND TRANSACTION') || text === '[ + SEND ]') {
        btn.addEventListener('click', onSend);
      } else if (text.includes('SYSTEM SETTINGS') || text.includes('RE-KEY EARLY')) {
        btn.addEventListener('click', onSettings);
      } else if (text.includes('RECEIVE')) {
        btn.addEventListener('click', () => {
          const copyAddr = address || '0x7F2e89Ac340274c3e8a49c2D';
          navigator.clipboard?.writeText(copyAddr);
          alert(`Deposit Address Copied: ${copyAddr} (QMS Testnet)`);
        });
      }
    });

    // 5. Add disconnect option in the top action banner if connected
    let disconnectBtnContainer = null;
    if (isConnected) {
      const statusPill = root.querySelector('.bg-surface-container-high .flex.items-center.gap-space-md');
      if (statusPill && !root.querySelector('#dashboard-disconnect-btn')) {
        const discBtn = document.createElement('button');
        discBtn.id = 'dashboard-disconnect-btn';
        discBtn.className = 'text-error font-code-meta text-[11px] font-bold uppercase hover:underline ml-2';
        discBtn.innerText = '[ DISCONNECT ]';
        discBtn.onclick = () => {
          if (window.confirm(`Disconnect active session (${shortAddress})?`)) {
            disconnect();
          }
        };
        statusPill.appendChild(discBtn);
        disconnectBtnContainer = discBtn;
      }
    }

    return () => {
      cleanupNav();
      cleanupHeader();
      if (deployBtn) deployBtn.removeEventListener('click', onDeploy);
      if (switchBtn) switchBtn.removeEventListener('click', onSwitch);
      if (sendBtn) sendBtn.removeEventListener('click', onSend);
      if (settingsBtn) settingsBtn.removeEventListener('click', onSettings);
      if (disconnectBtnContainer && disconnectBtnContainer.parentNode) {
        disconnectBtnContainer.parentNode.removeChild(disconnectBtnContainer);
      }
    };
  }, [navigate, wallet, isConnected, shortAddress, address, balance, disconnect]);

  return <div ref={containerRef} dangerouslySetInnerHTML={{ __html: dashboardHtml }} />;
}
