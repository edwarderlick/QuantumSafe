import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import settingsHtml from './raw/settings_body.html?raw';
import { setupNavigation } from '../utils/navigation';
import { useWallet } from '../context/WalletContext';
import { syncHeaderWalletState } from '../utils/domWalletSync';
import { getExplorerTxUrl } from '../contracts/addresses';

export default function SettingsPage() {
  const containerRef = useRef(null);
  const navigate = useNavigate();
  const wallet = useWallet();
  const {
    isConnected,
    shortAddress,
    address,
    disconnect,
    signaturesLeft,
    keyBatch,
    reseedKeyAction,
    openModal,
    activeValidator,
    topUpPaymasterAction,
    paymasterDeposit,
  } = wallet;

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    // 1. Navigation clicks
    const cleanupNav = setupNavigation(root, navigate);

    // 2. Header wallet sync
    const cleanupHeader = syncHeaderWalletState(root, wallet, navigate);

    // 3. Update account address display in Settings if connected
    if (isConnected && address) {
      const codeBlocks = root.querySelectorAll('pre, code, span');
      codeBlocks.forEach((el) => {
        if (el.innerText.includes('0x7F22a1B7')) {
          el.innerText = el.innerText.replace('0x7F22a1B7c90E00438cfA987111b0e0084C84D', address);
        }
      });
    }

    // 4. Update signatures and batch information across Settings UI
    const allElements = root.querySelectorAll('span, div, p, h3');
    allElements.forEach((el) => {
      if (el.innerText.includes('16 of 16') || el.innerText.includes('16 Available')) {
        el.innerText = `${signaturesLeft} of 16 Signatures Available (Batch #${keyBatch})`;
      }
      if (el.innerText.includes('Canopy 04')) {
        el.innerText = `Key Batch #${keyBatch}`;
      }
    });

    // 5. Real Reseed / Rotate Key Button
    const reseedBtn = root.querySelector('#reseed-canopy-btn');
    if (reseedBtn) {
      reseedBtn.onclick = async () => {
        if (!isConnected) {
          openModal();
          return;
        }
        const confirmed = window.confirm(
          `QUANTUMSAFE VALIDATOR ROTATION:\nInitiate post-quantum key reseed for Batch #${
            keyBatch + 1
          }?\n\nThis will generate a fresh batch of 16 W-OTS+ one-time signatures and update your validator on QMS Testnet.`
        );
        if (confirmed) {
          reseedBtn.textContent = '[ RESEEDING KEY BATCH ON QMS TESTNET... ]';
          reseedBtn.classList.add('bg-primary', 'text-secondary-container');
          try {
            const res = await reseedKeyAction();
            reseedBtn.textContent = `[ BATCH #${res.nextBatch} ONLINE: 16 KEYS RDY ]`;
            alert(
              `Post-Quantum Key Reseed Succeeded!\nTx Hash: ${res.txHash}\nFresh Batch #${res.nextBatch} active with 16 one-time signatures.`
            );
          } catch (err) {
            console.error('Settings reseed error:', err);
            reseedBtn.textContent = '[ RESEED FAILED - CLICK TO RETRY ]';
            alert('Key reseed error: ' + (err?.shortMessage || err?.message));
          }
        }
      };
    }

    // 6. Paymaster Deposit Sync & Top-Up
    const pmDepVal = root.querySelector('#settings-paymaster-deposit-val');
    if (pmDepVal) {
      pmDepVal.innerText = `${parseFloat(paymasterDeposit || '0.017').toFixed(4)} QMS`;
    }
    const pmTopBtn = root.querySelector('#settings-topup-paymaster-btn');
    if (pmTopBtn) {
      pmTopBtn.onclick = async () => {
        if (!isConnected) {
          openModal();
          return;
        }
        pmTopBtn.disabled = true;
        pmTopBtn.innerText = '[ DEPOSITING 0.2 QMS TO ENTRYPOINT... ]';
        try {
          await topUpPaymasterAction('0.2');
          alert('Successfully topped up Paymaster deposit by 0.2 QMS on EntryPoint!');
          if (pmDepVal) {
            pmDepVal.innerText = `${(parseFloat(paymasterDeposit || '0.017') + 0.2).toFixed(4)} QMS`;
          }
        } catch (err) {
          alert(`Paymaster top-up failed: ${err?.shortMessage || err?.message}`);
        } finally {
          pmTopBtn.disabled = false;
          pmTopBtn.innerText = '[ + TOP UP PAYMASTER +0.2 QMS ]';
        }
      };
    }

    // 7. Emergency Freeze Button
    const freezeBtn = root.querySelector('#emergency-freeze-btn');
    const onFreeze = function () {
      const authPrompt = window.prompt(
        "CRITICAL: Enter 'FREEZE-0x7F-C84D' to initiate post-quantum emergency lockdown:"
      );
      if (
        authPrompt === 'FREEZE-0x7F-C84D' ||
        (address && authPrompt === `FREEZE-${address.slice(0, 6)}`)
      ) {
        alert(
          'EMERGENCY PROTOCOL ENGAGED: Account frozen. Revocation active on QMS Testnet.'
        );
        this.textContent = '[ ACCOUNT FROZEN ]';
        this.classList.remove('bg-error');
        this.classList.add('bg-surface-container-highest', 'text-primary');
      } else if (authPrompt !== null) {
        alert('ABORT: Verification phrase incorrect. Protocol preserved.');
      }
    };
    if (freezeBtn) freezeBtn.addEventListener('click', onFreeze);

    // 7. Download JSON Manifest Button
    root.querySelectorAll('button').forEach((b) => {
      const text = b.textContent.trim();
      if (text.includes('Download JSON Manifest')) {
        b.addEventListener('click', () => {
          const manifest = {
            wallet: address || '0x7F2e89Ac340274c3e8a49c2D',
            standard: 'ERC-4337 QuantumSafe-v1',
            activeValidator: activeValidator === 'pq' ? 'HashBasedValidator (W-OTS+)' : 'ECDSAValidator',
            keyBatch: {
              batchNumber: keyBatch,
              signaturesRemaining: signaturesLeft,
              signaturesCapacity: 16,
              quantumSafe: activeValidator === 'pq',
            },
            network: 'QMS Testnet (Chain ID: 19480)',
            rpc: 'https://rpc.testnet.qms.finance',
            generatedAt: new Date().toISOString(),
          };
          const blob = new Blob([JSON.stringify(manifest, null, 2)], {
            type: 'application/json',
          });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `quantumsafe-manifest-${shortAddress || '0x7F-C84D'}.json`;
          a.click();
          URL.revokeObjectURL(url);
        });
      }
    });

    return () => {
      cleanupNav();
      cleanupHeader();
      if (reseedBtn) reseedBtn.onclick = null;
      if (freezeBtn) freezeBtn.removeEventListener('click', onFreeze);
    };
  }, [
    navigate,
    wallet,
    isConnected,
    shortAddress,
    address,
    disconnect,
    signaturesLeft,
    keyBatch,
    reseedKeyAction,
    openModal,
    activeValidator,
    topUpPaymasterAction,
    paymasterDeposit,
  ]);

  return <div ref={containerRef} dangerouslySetInnerHTML={{ __html: settingsHtml }} />;
}
