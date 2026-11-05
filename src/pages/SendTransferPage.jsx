import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import sendTransferHtml from './raw/send-transfer_body.html?raw';
import { setupNavigation } from '../utils/navigation';
import { useWallet } from '../context/WalletContext';
import { syncHeaderWalletState } from '../utils/domWalletSync';
import { isAddress, getAddress } from 'viem';
import { getExplorerTxUrl } from '../contracts/addresses';

export default function SendTransferPage() {
  const containerRef = useRef(null);
  const navigate = useNavigate();
  const wallet = useWallet();
  const {
    isConnected,
    shortAddress,
    address,
    openModal,
    balance,
    smartAccountAddress,
    shortSmartAddress,
    activeValidator,
    gasEstimates,
    signaturesLeft,
    keyBatch,
    isKeyLowWarning,
    smartAccountBalance,
    rawSmartAccountBalance,
    depositAction,
  } = wallet;

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    // 1. Navigation clicks
    const cleanupNav = setupNavigation(root, navigate);

    // 2. Header wallet sync
    const cleanupHeader = syncHeaderWalletState(root, wallet, navigate);

    let currentBalance = rawSmartAccountBalance || 0;
    let selectedAssetTicker = 'QMS';
    let isPaymasterActive = true;
    let latestTxHash = '';
    let latestUserOpHash = '';

    const isPq = activeValidator === 'pq';
    const currentGasInfo = isPq ? gasEstimates.pq : gasEstimates.ecdsa;

    // 3. Update top mode badges and summary review card
    const summaryVal = root.querySelector('#summary-validator');
    const summaryGas = root.querySelector('#summary-gas-cost');
    const summaryOverhead = root.querySelector('#summary-gas-overhead');
    const summarySigs = root.querySelector('#summary-signatures-remaining');
    const topSigsCard = root.querySelector('.xl\\:justify-end .font-headline-md');

    if (summaryVal) {
      summaryVal.innerText = isPq ? 'W-OTS+ (Post-Quantum Ready)' : 'ECDSA (Classical EVM)';
      summaryVal.className = isPq ? 'text-secondary-container font-bold' : 'text-primary font-bold';
    }

    if (summaryGas) {
      summaryGas.innerText = `${currentGasInfo.gasUnits} gas (~${currentGasInfo.costQms} QMS)`;
    }

    if (summaryOverhead) {
      summaryOverhead.innerText = currentGasInfo.overhead;
    }

    if (summarySigs) {
      summarySigs.innerHTML = isPq
        ? `${signaturesLeft} / 16 (Batch #${keyBatch}) ${
            isKeyLowWarning ? '<span class="text-error font-bold">[ LOW ]</span>' : ''
          }`
        : 'Unlimited (Classical EVM)';
    }

    if (topSigsCard) {
      topSigsCard.innerText = isPq
        ? `${signaturesLeft} Signatures Left`
        : 'Unlimited Signatures';
    }

    // Update real on-chain smart account balance displays
    const availContainer = root.querySelector('#smart-account-available-amt');
    if (availContainer) {
      availContainer.innerText = smartAccountBalance || '0.0000 QMS';
    }

    const cardSmartBal = root.querySelector('#card-smart-balance-val');
    if (cardSmartBal) {
      cardSmartBal.innerText = smartAccountBalance || '0.0000 QMS';
    }

    const cardEoaBal = root.querySelector('#card-eoa-balance-val');
    if (cardEoaBal) {
      cardEoaBal.innerText = balance || '0.0000 QMS';
    }

    const cardSmartAddr = root.querySelector('#card-smart-addr-short');
    if (cardSmartAddr) {
      cardSmartAddr.innerText = shortSmartAddress || '0x...';
    }

    const depBtn = root.querySelector('#card-deposit-smart-btn');
    if (depBtn) {
      depBtn.onclick = async () => {
        depBtn.disabled = true;
        depBtn.innerText = '[ DEPOSITING 0.5 QMS... ]';
        try {
          await depositAction('0.5');
          alert('Successfully funded Smart Account with 0.5 QMS!');
        } catch (err) {
          alert(`Deposit failed: ${err?.shortMessage || err?.message}`);
        } finally {
          depBtn.disabled = false;
          depBtn.innerText = '[ + DEPOSIT 0.5 QMS ]';
        }
      };
    }

    window.selectAsset = function (ticker, balanceStr, subtitle) {
      selectedAssetTicker = ticker;
      currentBalance = ticker === 'QMS' ? rawSmartAccountBalance : parseFloat(balanceStr.replace(',', ''));

      const activeTickerEl = root.querySelector('#active-asset-ticker');
      if (activeTickerEl) activeTickerEl.innerText = ticker;

      const summaryTickerEl = root.querySelector('#summary-ticker');
      if (summaryTickerEl) summaryTickerEl.innerText = ticker;

      const indicatorLabel = root.querySelector('#asset-indicator-label');
      if (indicatorLabel) indicatorLabel.innerText = 'Asset: ' + ticker + ' (' + subtitle + ')';

      // Reset asset buttons
      ['btn-asset-qms', 'btn-asset-usdc', 'btn-asset-wbtc'].forEach((id) => {
        const btn = root.querySelector('#' + id);
        if (btn) {
          btn.classList.remove('bg-primary', 'text-on-primary');
          btn.classList.add('bg-surface-container-low', 'text-primary');
        }
      });

      const activeBtn = root.querySelector('#btn-asset-' + ticker.toLowerCase());
      if (activeBtn) {
        activeBtn.classList.remove('bg-surface-container-low');
        activeBtn.classList.add('bg-primary', 'text-on-primary');
      }
    };

    window.setQuickAmount = function (fraction) {
      const computed = (currentBalance * fraction).toFixed(3);
      const input = root.querySelector('#transfer-amount-input');
      if (input) input.value = computed;
      const summaryAmt = root.querySelector('#summary-amount');
      if (summaryAmt) summaryAmt.innerText = computed;
    };

    window.togglePaymaster = function (isActive) {
      isPaymasterActive = isActive;
    };

    window.openReceiptModal = function (txHash, amt, rec, userOpHash, actualGasUsed) {
      const tickerEl = root.querySelector('#active-asset-ticker');
      const ticker = tickerEl?.innerText || 'QMS';

      const modalAmt = root.querySelector('#modal-receipt-amount');
      if (modalAmt) modalAmt.innerText = amt + ' ' + ticker;

      let estUsd = (parseFloat(amt) * 0.15).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      const modalFiat = root.querySelector('#modal-receipt-fiat');
      if (modalFiat) modalFiat.innerText = '(~$' + estUsd + ' USD)';

      const modalRec = root.querySelector('#modal-receipt-recipient');
      if (modalRec) modalRec.innerText = rec;

      latestTxHash = txHash || '';
      latestUserOpHash = userOpHash || '';

      const modalTxHashEl = root.querySelector('#modal-tx-hash');
      if (modalTxHashEl && txHash) {
        modalTxHashEl.innerText = `${txHash.slice(0, 14)}...${txHash.slice(-8)}`;
      }

      const modalTxLink = root.querySelector('#modal-view-tx-link');
      if (modalTxLink && txHash) {
        modalTxLink.href = getExplorerTxUrl(txHash);
      }

      const modalUserOpEl = root.querySelector('#modal-userop-hash');
      if (modalUserOpEl && userOpHash) {
        modalUserOpEl.innerText = `${userOpHash.slice(0, 14)}...${userOpHash.slice(-8)}`;
      }

      const modalExpendedOts = root.querySelector('#modal-expended-ots');
      if (modalExpendedOts) {
        modalExpendedOts.innerText = isPq
          ? `Leaf consumed — ${Math.max(0, signaturesLeft - 1)} signatures remaining in Batch #${keyBatch}`
          : 'Classical secp256k1 signature — unlimited remaining';
      }

      const modalMeasuredGas = root.querySelector('#modal-measured-gas');
      if (modalMeasuredGas) {
        modalMeasuredGas.innerText = actualGasUsed
          ? `${Number(actualGasUsed).toLocaleString()} gas (Mined on-chain)`
          : (isPq ? '185,000 gas (~8.8x)' : '21,000 gas');
      }

      // Also connect modal bottom action button
      const explorerBtn = Array.from(root.querySelectorAll('#tx-receipt-modal button')).find((b) =>
        b.textContent.includes('VIEW ON EXPLORER')
      );
      if (explorerBtn && txHash) {
        explorerBtn.onclick = () => window.open(getExplorerTxUrl(txHash), '_blank');
      }

      const copyUserOpBtn = root.querySelector('#modal-copy-userop-btn');
      if (copyUserOpBtn && userOpHash) {
        copyUserOpBtn.onclick = () => {
          navigator.clipboard?.writeText(userOpHash);
          copyUserOpBtn.innerText = '[ COPIED! ]';
          setTimeout(() => {
            copyUserOpBtn.innerText = '[ COPY ]';
          }, 1500);
        };
      }

      const modal = root.querySelector('#tx-receipt-modal');
      if (modal) modal.classList.remove('hidden');
    };

    window.closeReceiptModal = function () {
      const modal = root.querySelector('#tx-receipt-modal');
      if (modal) modal.classList.add('hidden');
      navigate('/dashboard');
    };

    window.copyProofDigest = function (btn) {
      const digestToCopy = latestTxHash || '0x238fcCE01e9dC3279C0b0868fCfb2cA3e1Ed2152';
      navigator.clipboard?.writeText(digestToCopy);
      if (btn) {
        const prev = btn.innerText;
        btn.innerText = '[ COPIED! ]';
        setTimeout(() => {
          btn.innerText = prev;
        }, 1500);
      }
    };

    window.printDispatchTicket = function () {
      window.print();
    };

    // REAL ERC-4337 USEROP SIGNING & DISPATCH
    window.triggerTransactionSigning = async function () {
      const btn = root.querySelector('#broadcast-cta-button');
      if (!btn) return;

      const errBanner = root.querySelector('#userop-error-banner');
      if (errBanner) {
        errBanner.classList.add('hidden');
        errBanner.innerHTML = '';
      }

      if (!isConnected) {
        openModal();
        return;
      }

      const amtInput = root.querySelector('#transfer-amount-input');
      const amount = amtInput?.value || '0.001';

      if (parseFloat(amount) > rawSmartAccountBalance) {
        if (errBanner) {
          errBanner.classList.remove('hidden');
          errBanner.innerHTML = `
            <div class="text-error font-bold uppercase">[ INSUFFICIENT SMART ACCOUNT BALANCE ]</div>
            <div class="text-[11px] text-primary mt-1">Your Smart Account currently holds <strong>${smartAccountBalance}</strong>, but you requested to transfer <strong>${amount} QMS</strong>. In Account Abstraction, funds are sent directly from your Smart Account contract. Please fund it first.</div>
          `;
        }
        alert(
          `Insufficient Smart Account Balance!\n\nYour Smart Account has: ${smartAccountBalance}\nRequested transfer: ${amount} QMS\n\nIn ERC-4337 Account Abstraction, transfers are executed directly by your Smart Account contract, not your MetaMask wallet.\n\nPlease click "[ + DEPOSIT 0.5 QMS ]" above to fund your Smart Account before sending.`
        );
        return;
      }

      if (isPq && signaturesLeft <= 0) {
        alert(
          `Post-Quantum One-Time Signatures Depleted!\n\nAll 16 signatures in the current W-OTS+ key batch have been consumed.\n\nPlease click "Reseed Key Batch" on the Validator Switch or Settings page to activate a fresh tree.`
        );
        return;
      }

      const recInput = root.querySelector('#recipient-input');
      const recipient = recInput?.value?.trim();

      if (!recipient) {
        alert('Missing Recipient:\n\nPlease enter a recipient 20-byte EVM address starting with "0x" (e.g. 0x1234...5678).');
        return;
      }

      if (!isAddress(recipient, { strict: false })) {
        alert(
          `Invalid Recipient Address: "${recipient}"\n\nRecipient must be a valid 42-character hexadecimal EVM address starting with "0x".`
        );
        return;
      }

      const normalizedRecipient = getAddress(recipient.toLowerCase());

      btn.disabled = true;
      btn.classList.add('pointer-events-none');
      btn.innerHTML = isPq
        ? '<span class="animate-pulse">[ GENERATING W-OTS+ LOCAL SIGNATURE (2,304 BYTES)... ]</span>'
        : '<span class="animate-pulse">[ PROMPTING METAMASK: SIGN USEROP... ]</span>';

      try {
        const result = await wallet.sendTransferAction({
          recipient: normalizedRecipient,
          amount,
          usePaymaster: isPaymasterActive,
        });

        btn.innerHTML =
          '<span class="text-secondary font-bold">[ USEROP MINED ON QMS TESTNET! ]</span>';

        window.openReceiptModal(
          result.txHash,
          amount,
          normalizedRecipient,
          result.userOpHash,
          result.actualGasUsed
        );
      } catch (err) {
        console.error('Transfer execution error:', err);
        const errMsg = err?.shortMessage || err?.message || 'Transfer failed';
        
        if (errBanner) {
          errBanner.classList.remove('hidden');
          const isRevert = err?.isUserOpReverted || errMsg.includes('reverted');
          errBanner.innerHTML = `
            <div class="space-y-1">
              <div class="text-error font-bold tracking-wide flex items-center gap-1">
                <span>[ ✕ ${isRevert ? 'USEROP REVERTED ON-CHAIN (INNER CALL FAILED)' : 'TRANSACTION FAILED'} ]</span>
              </div>
              <div class="text-[11px] text-primary font-mono leading-relaxed">${errMsg}</div>
              ${err?.txHash ? `<div class="pt-1"><a href="${getExplorerTxUrl(err.txHash)}" target="_blank" class="underline text-error font-bold">[ VIEW REVERTED TRANSACTION ON QMSSCAN ↗ ]</a></div>` : ''}
            </div>
          `;
        }

        btn.innerHTML =
          '<span class="text-error font-bold">[ ✕ USEROP FAILED / REVERTED ]</span>';
        alert(`UserOp Execution Error:\n\n${errMsg}`);
      } finally {
        btn.disabled = false;
        btn.classList.remove('pointer-events-none');
      }
    };

    // Dynamic input sync
    const amtInput = root.querySelector('#transfer-amount-input');
    const onAmtInput = (e) => {
      const val = e.target.value || '0.00';
      const summaryAmt = root.querySelector('#summary-amount');
      if (summaryAmt) summaryAmt.innerText = val;

      const errBanner = root.querySelector('#userop-error-banner');
      if (parseFloat(val) > (rawSmartAccountBalance || 0)) {
        if (errBanner) {
          errBanner.classList.remove('hidden');
          errBanner.innerHTML = `
            <div class="text-error font-bold tracking-wide">[ ⚠ AMOUNT EXCEEDS SMART ACCOUNT BALANCE ]</div>
            <div class="text-[11px] text-primary mt-0.5">Smart Account holds <strong>${smartAccountBalance}</strong>, requested <strong>${val} QMS</strong>. The inner call will revert if submitted.</div>
          `;
        }
      } else if (errBanner && !errBanner.innerHTML.includes('REVERTED')) {
        errBanner.classList.add('hidden');
      }
    };
    if (amtInput) amtInput.addEventListener('input', onAmtInput);

    const recInput = root.querySelector('#recipient-input');
    const onRecInput = (e) => {
      const val = e.target.value?.trim() || '';
      const summaryRec = root.querySelector('#summary-recipient');
      if (summaryRec) {
        summaryRec.innerText = val
          ? (val.length > 18 ? `${val.slice(0, 10)}...${val.slice(-6)}` : val)
          : 'Not set (0x...)';
      }

      const resolvedText = root.querySelector('#resolved-target-text');
      const resolvedBadge = root.querySelector('#resolved-badge');
      if (resolvedText && resolvedBadge) {
        if (!val) {
          resolvedText.innerText = 'Awaiting 0x address...';
          resolvedBadge.innerText = '20-BYTE EVM';
          resolvedBadge.className = 'bg-surface-container-high text-primary px-space-xs font-bold border border-primary';
        } else if (isAddress(val, { strict: false })) {
          resolvedText.innerText = val;
          resolvedBadge.innerText = '✓ VALID 20-BYTE';
          resolvedBadge.className = 'bg-secondary-container text-on-secondary-fixed px-space-xs font-bold border border-primary';
        } else {
          resolvedText.innerText = val;
          resolvedBadge.innerText = 'INVALID FORMAT';
          resolvedBadge.className = 'bg-error text-white px-space-xs font-bold border border-primary';
        }
      }
    };
    if (recInput) {
      recInput.addEventListener('input', onRecInput);
      if (recInput.value) {
        onRecInput({ target: recInput });
      }
    }

    return () => {
      cleanupNav();
      cleanupHeader();
      window.selectAsset = undefined;
      window.setQuickAmount = undefined;
      window.togglePaymaster = undefined;
      window.openReceiptModal = undefined;
      window.closeReceiptModal = undefined;
      window.copyProofDigest = undefined;
      window.printDispatchTicket = undefined;
      window.triggerTransactionSigning = undefined;
      if (amtInput) amtInput.removeEventListener('input', onAmtInput);
      if (recInput) recInput.removeEventListener('input', onRecInput);
    };
  }, [
    navigate,
    wallet,
    isConnected,
    shortAddress,
    address,
    openModal,
    balance,
    smartAccountAddress,
    shortSmartAddress,
    activeValidator,
    gasEstimates,
    signaturesLeft,
    keyBatch,
    isKeyLowWarning,
    smartAccountBalance,
    rawSmartAccountBalance,
    depositAction,
  ]);

  return <div ref={containerRef} dangerouslySetInnerHTML={{ __html: sendTransferHtml }} />;
}
