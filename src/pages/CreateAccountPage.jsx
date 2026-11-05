import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import createAccountHtml from './raw/create-account_body.html?raw';
import { setupNavigation } from '../utils/navigation';
import { useWallet } from '../context/WalletContext';
import { syncHeaderWalletState } from '../utils/domWalletSync';
import { getExplorerTxUrl } from '../contracts/addresses';

export default function CreateAccountPage() {
  const containerRef = useRef(null);
  const navigate = useNavigate();
  const wallet = useWallet();
  const {
    smartAccountAddress,
    isConnected,
    address,
    openModal,
    isAccountDeployed,
    activeValidator,
  } = wallet;

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    // 1. Setup standard nav clicks
    const cleanupNav = setupNavigation(root, navigate);

    // 2. Setup header wallet sync
    const cleanupHeader = syncHeaderWalletState(root, wallet, navigate);

    let currentScheme = activeValidator === 'ecdsa' ? 'ecdsa' : 'pq';

    const consoleBox = root.querySelector('#status-console');
    const log = (msg, colorClass = 'text-on-primary') => {
      if (!consoleBox) return;
      const p = document.createElement('p');
      p.className = colorClass;
      p.innerHTML = `&gt;&gt; ${msg}`;
      consoleBox.appendChild(p);
      consoleBox.scrollTop = consoleBox.scrollHeight;
    };

    // Update Owner display
    const ownerDisplay = root.querySelector('#owner-address-display');
    const ownerBadge = root.querySelector('#owner-status-badge');
    const ownerDot = root.querySelector('#owner-dot');

    if (ownerDisplay) {
      if (isConnected && address) {
        ownerDisplay.innerText = address;
        if (ownerBadge) {
          ownerBadge.innerText = '[ CONNECTED & READY ]';
          ownerBadge.className = 'font-bold text-primary';
        }
        if (ownerDot) {
          ownerDot.className = 'w-2.5 h-2.5 bg-secondary-container rounded-full animate-pulse';
        }
      } else {
        ownerDisplay.innerHTML =
          '<span class="text-error font-bold">No wallet connected. Click here to connect.</span>';
        ownerDisplay.style.cursor = 'pointer';
        ownerDisplay.onclick = () => openModal();
        if (ownerBadge) {
          ownerBadge.innerText = '[ DISCONNECTED ]';
          ownerBadge.className = 'font-bold text-error';
        }
        if (ownerDot) {
          ownerDot.className = 'w-2.5 h-2.5 bg-error rounded-full';
        }
      }
    }

    // Update predicted smart account address
    const targetAddr = root.querySelector('#target-account-address');
    if (targetAddr) {
      targetAddr.innerText = smartAccountAddress || '0x...';
    }

    // Check if account already deployed on-chain
    const alreadyDeployedBanner = root.querySelector('#already-deployed-banner');
    if (alreadyDeployedBanner) {
      if (isAccountDeployed) {
        alreadyDeployedBanner.classList.remove('hidden');
        log('STATUS: Smart account verified on-chain at ' + smartAccountAddress, 'text-secondary-container font-bold');
      } else {
        alreadyDeployedBanner.classList.add('hidden');
        if (wallet.isLegacyBricked) {
          log('LEGACY NOTICE: Upgraded to clean Smart Account (Salt #1) at ' + smartAccountAddress, 'text-secondary font-bold');
        }
      }
    }

    // Validator selection cards
    const cardPq = root.querySelector('#card-pq');
    const cardEcdsa = root.querySelector('#card-ecdsa');
    const pqCheck = root.querySelector('#pq-check');
    const ecdsaCheck = root.querySelector('#ecdsa-check');

    const updateSchemeUI = (scheme) => {
      currentScheme = scheme;
      if (scheme === 'pq') {
        if (cardPq) {
          cardPq.className =
            'p-space-md border-2 border-primary bg-secondary-container/15 cursor-pointer transition-none relative group ring-2 ring-primary';
        }
        if (cardEcdsa) {
          cardEcdsa.className =
            'p-space-md border-2 border-primary bg-surface-container-low cursor-pointer hover:bg-surface-container transition-none relative group';
        }
        if (pqCheck) {
          pqCheck.className =
            'w-4 h-4 rounded-full border-2 border-primary bg-secondary-container flex items-center justify-center text-[10px] font-bold text-primary';
        }
        if (ecdsaCheck) {
          ecdsaCheck.className =
            'w-4 h-4 rounded-full border-2 border-primary/40 flex items-center justify-center text-[10px] font-bold text-transparent';
        }
        log('Selected Security Engine: <strong class="text-secondary-container">Post-Quantum Guard (W-OTS+)</strong>');
      } else {
        if (cardEcdsa) {
          cardEcdsa.className =
            'p-space-md border-2 border-primary bg-secondary-container/15 cursor-pointer transition-none relative group ring-2 ring-primary';
        }
        if (cardPq) {
          cardPq.className =
            'p-space-md border-2 border-primary bg-surface-container-low cursor-pointer hover:bg-surface-container transition-none relative group';
        }
        if (ecdsaCheck) {
          ecdsaCheck.className =
            'w-4 h-4 rounded-full border-2 border-primary bg-secondary-container flex items-center justify-center text-[10px] font-bold text-primary';
        }
        if (pqCheck) {
          pqCheck.className =
            'w-4 h-4 rounded-full border-2 border-primary/40 flex items-center justify-center text-[10px] font-bold text-transparent';
        }
        log('Selected Security Engine: <strong class="text-secondary-container">Standard EVM (ECDSA secp256k1)</strong>');
      }
    };

    if (cardPq) {
      cardPq.onclick = () => updateSchemeUI('pq');
    }
    if (cardEcdsa) {
      cardEcdsa.onclick = () => updateSchemeUI('ecdsa');
    }

    // Set initial selection
    updateSchemeUI(currentScheme);

    // Copy address button
    const copyBtn = root.querySelector('#copy-addr-btn');
    if (copyBtn) {
      copyBtn.onclick = () => {
        const addrToCopy = smartAccountAddress || targetAddr?.innerText || '';
        if (addrToCopy && !addrToCopy.includes('...')) {
          navigator.clipboard?.writeText(addrToCopy);
          copyBtn.innerText = '[ COPIED! ]';
          setTimeout(() => {
            copyBtn.innerText = '[ COPY ]';
          }, 1500);
        }
      };
    }

    // Primary Deploy button handler
    const deployBtn = root.querySelector('#deploy-btn');
    const deployBtnText = root.querySelector('#deploy-btn-text');
    const postDeployActions = root.querySelector('#post-deploy-actions');

    const handleDeploy = async () => {
      if (!isConnected) {
        log('WALLET NOT CONNECTED: Prompting Web3 connection...', 'text-secondary-container');
        openModal();
        return;
      }

      if (deployBtn) {
        deployBtn.disabled = true;
        deployBtn.classList.add('pointer-events-none', 'opacity-85');
      }
      if (deployBtnText) {
        deployBtnText.innerText = '[ PROMPTING WALLET CONFIRMATION... ]';
      }

      log('CONNECTING TO ACCOUNT FACTORY: 0x95c9666200751695fDa00db6D41e22565464244C...', 'text-on-primary');
      log(`TARGET VALIDATOR: ${currentScheme === 'pq' ? 'HashBasedValidator (0x454a...)' : 'ECDSAValidator (0x932D...)'}`, 'text-on-primary');

      try {
        log('BROADCASTING createAccount TO QMS TESTNET (CHAIN ID: 19480)...', 'text-secondary-container');
        const result = await wallet.deployAccountAction(currentScheme);

        log(`TRANSACTION MINED! <a href="${getExplorerTxUrl(result.txHash)}" target="_blank" class="underline text-secondary-container font-bold">TX: ${result.txHash.slice(0, 14)}...</a>`, 'text-secondary font-bold');
        log(`PAYMASTER STATUS: <strong class="text-secondary font-bold">SPONSORED USEROP (DIRECT RELAY)</strong>`, 'text-secondary-container font-bold');
        log(`SMART ACCOUNT ONLINE: <strong class="text-secondary-container">${result.accountAddress}</strong>`, 'text-secondary-container font-bold');
        log(`EXPLORER LINK: <a href="${getExplorerTxUrl(result.txHash)}" target="_blank" class="underline text-on-primary font-bold">[ VIEW TX ON QMSSCAN ]</a>`, 'text-on-primary font-bold');

        if (deployBtnText) {
          deployBtnText.innerText = '[ SMART ACCOUNT DEPLOYED ON-CHAIN ✓ ]';
        }
        if (deployBtn) {
          deployBtn.classList.remove('bg-secondary-container');
          deployBtn.classList.add('bg-secondary', 'text-on-primary');
        }

        if (postDeployActions) {
          postDeployActions.classList.remove('hidden');
        }

        // Auto-advance after 2 seconds
        setTimeout(() => {
          navigate('/validator-switch');
        }, 2000);
      } catch (err) {
        console.error('Deployment error:', err);
        const errMsg = err?.shortMessage || err?.message || 'Deployment rejected or failed';
        log(`ERROR: ${errMsg}`, 'text-error font-bold');
        if (deployBtnText) {
          deployBtnText.innerText = '[ FAILED: CLICK TO RETRY DEPLOYMENT ]';
        }
        if (deployBtn) {
          deployBtn.disabled = false;
          deployBtn.classList.remove('pointer-events-none', 'opacity-85');
        }
      }
    };

    if (deployBtn) {
      deployBtn.onclick = handleDeploy;
    }

    return () => {
      cleanupNav();
      cleanupHeader();
      if (deployBtn) deployBtn.onclick = null;
      if (cardPq) cardPq.onclick = null;
      if (cardEcdsa) cardEcdsa.onclick = null;
      if (copyBtn) copyBtn.onclick = null;
    };
  }, [navigate, wallet, smartAccountAddress, isConnected, address, openModal, isAccountDeployed, activeValidator]);

  return <div ref={containerRef} dangerouslySetInnerHTML={{ __html: createAccountHtml }} />;
}
