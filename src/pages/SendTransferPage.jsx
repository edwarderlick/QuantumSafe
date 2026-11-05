import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import sendTransferHtml from './raw/send-transfer_body.html?raw';
import { setupNavigation } from '../utils/navigation';
import { useWallet } from '../context/WalletContext';
import { syncHeaderWalletState } from '../utils/domWalletSync';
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
    activeValidator,
    gasEstimates,
    signaturesLeft,
    keyBatch,
    isKeyLowWarning,
  } = wallet;

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    // 1. Navigation clicks
    const cleanupNav = setupNavigation(root, navigate);

    // 2. Header wallet sync
    const cleanupHeader = syncHeaderWalletState(root, wallet, navigate);

    let currentBalance = balance ? parseFloat(balance) : 10.0;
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
      summaryVal.innerText = isPq ? 'W-OTS+ (Quantum-Safe)' : 'ECDSA (Classical EVM)';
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

    window.selectAsset = function (ticker, balanceStr, subtitle) {
      selectedAssetTicker = ticker;
      currentBalance = parseFloat(balanceStr.replace(',', ''));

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

    window.openReceiptModal = function (txHash, amt, rec, userOpHash) {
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

      if (!isConnected) {
        openModal();
        return;
      }

      const amtInput = root.querySelector('#transfer-amount-input');
      const amount = amtInput?.value || '0.001';

      const recInput = root.querySelector('#recipient-input');
      let recipient = recInput?.value?.trim();
      if (!recipient || recipient.includes('vitalik') || !recipient.startsWith('0x')) {
        recipient = address;
      }

      btn.disabled = true;
      btn.classList.add('pointer-events-none');
      btn.innerHTML =
        '<span class="animate-pulse">[ PROMPTING WALLET: SIGN USEROP... ]</span>';

      try {
        const result = await wallet.sendTransferAction({
          recipient,
          amount,
          usePaymaster: isPaymasterActive,
        });

        btn.innerHTML =
          '<span class="text-secondary font-bold">[ USEROP MINED ON QMS TESTNET! ]</span>';

        window.openReceiptModal(result.txHash, amount, recipient, result.userOpHash);
      } catch (err) {
        console.error('Transfer execution error:', err);
        const errMsg = err?.shortMessage || err?.message || 'Transfer failed';
        alert(`UserOp Execution Error: ${errMsg}`);
        btn.innerHTML =
          '<span>[ CONFIRM &amp; SIGN TRANSFER ]</span><span class="material-symbols-outlined text-[24px]">arrow_forward</span>';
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
    };
    if (amtInput) amtInput.addEventListener('input', onAmtInput);

    const recInput = root.querySelector('#recipient-input');
    const onRecInput = (e) => {
      const val = e.target.value || '0x...';
      const summaryRec = root.querySelector('#summary-recipient');
      if (summaryRec)
        summaryRec.innerText =
          val.length > 18 ? `${val.slice(0, 10)}...${val.slice(-6)}` : val;
    };
    if (recInput) recInput.addEventListener('input', onRecInput);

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
    activeValidator,
    gasEstimates,
    signaturesLeft,
    keyBatch,
    isKeyLowWarning,
  ]);

  return <div ref={containerRef} dangerouslySetInnerHTML={{ __html: sendTransferHtml }} />;
}
