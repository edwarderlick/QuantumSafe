/**
 * Synchronizes the real wallet state (address, connection status, network)
 * with the rendered Stitch HTML DOM in any page.
 */
export function syncHeaderWalletState(root, walletState, navigate) {
  if (!root) return () => {};

  const {
    address,
    shortAddress,
    isConnected,
    isConnecting,
    disconnect,
    isCorrectChain,
    switchToQms,
    openModal,
  } = walletState;

  // 1. Locate the header
  const header = root.querySelector('header');
  if (!header) return () => {};

  // Find all elements containing '0x7F...C84D' in header
  const allHeaderElements = header.querySelectorAll('*');
  let targetAddressSpan = null;
  let targetStatusSpan = null;
  let targetDot = null;
  let targetPillBox = null;

  allHeaderElements.forEach((el) => {
    const text = el.innerText ? el.innerText.trim() : '';
    if (text === '0x7F...C84D' || text === '[ CONNECT WALLET ]' || (text.startsWith('0x') && text.length <= 15 && el.tagName === 'SPAN')) {
      targetAddressSpan = el;
      targetPillBox = el.closest('.flex.items-center.gap-space-xs')?.parentElement;
    }
    if (text === '[ SYNCED ]' || text === '[ CONNECTED ]' || text === '[ QMS-4 ]' || text === '[ WRONG NET ]') {
      targetStatusSpan = el;
    }
  });

  // If pill box was found
  if (targetPillBox) {
    targetPillBox.style.cursor = 'pointer';
    targetPillBox.title = isConnected
      ? `Connected: ${address}\nClick to view details or disconnect`
      : 'Click to connect wallet';

    // Dot indicator inside pill
    targetDot = targetPillBox.querySelector('.w-2\\.5, .w-2, [class*="w-2"]');

    if (isConnected && shortAddress) {
      if (targetAddressSpan) {
        targetAddressSpan.innerText = shortAddress;
        targetAddressSpan.className = 'font-code-meta text-code-meta tracking-wider text-primary font-bold';
      }
      if (targetStatusSpan) {
        if (!isCorrectChain) {
          targetStatusSpan.innerText = '[ WRONG NET ]';
          targetStatusSpan.className =
            'ml-space-md pl-space-md border-l border-outline-variant font-code-meta text-code-meta text-error font-bold hidden sm:inline';
        } else {
          targetStatusSpan.innerText = '[ CONNECTED ]';
          targetStatusSpan.className =
            'ml-space-md pl-space-md border-l border-outline-variant font-code-meta text-code-meta text-secondary font-bold hidden sm:inline';
        }
      }
      if (targetDot) {
        targetDot.className = 'w-2.5 h-2.5 bg-secondary-container border border-primary';
      }

      // Add a distinct [ DISCONNECT ] button right next to the pill in the header if not already added
      const headerRightSection = targetPillBox.parentElement;
      if (headerRightSection && !header.querySelector('#header-direct-disconnect-btn')) {
        const discBtn = document.createElement('button');
        discBtn.id = 'header-direct-disconnect-btn';
        discBtn.type = 'button';
        discBtn.className =
          'bg-surface-container-high hover:bg-error hover:text-white text-error border-2 border-primary px-space-sm py-1 font-code-meta text-code-meta font-bold uppercase transition-none shadow-sm cursor-pointer text-[12px] flex items-center gap-1';
        discBtn.innerHTML = `<span>[ DISCONNECT ]</span>`;
        discBtn.title = 'Disconnect wallet session';
        discBtn.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          disconnect();
        };
        // Insert right after the pill box (before the avatar)
        headerRightSection.insertBefore(discBtn, targetPillBox.nextSibling);
      }
    } else {
      // Disconnected state
      if (targetAddressSpan) {
        targetAddressSpan.innerText = '[ CONNECT WALLET ]';
        targetAddressSpan.className =
          'font-code-meta text-code-meta tracking-wider text-primary font-bold hover:underline';
      }
      if (targetStatusSpan) {
        targetStatusSpan.innerText = '[ QMS-4 ]';
        targetStatusSpan.className =
          'ml-space-md pl-space-md border-l border-outline-variant font-code-meta text-code-meta text-on-surface-variant hidden sm:inline';
      }
      if (targetDot) {
        targetDot.className = 'w-2.5 h-2.5 bg-secondary-container border border-primary animate-pulse';
      }

      // Remove disconnect button if present
      const existingDisc = header.querySelector('#header-direct-disconnect-btn');
      if (existingDisc) existingDisc.remove();
    }

    const onPillClick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (openModal) {
        openModal();
      } else {
        navigate('/connect-wallet');
      }
    };

    targetPillBox.addEventListener('click', onPillClick);

    // Also attach to avatar
    const avatar = header.querySelector('.w-8.h-8.rounded-full');
    if (avatar) {
      avatar.style.cursor = 'pointer';
      avatar.title = isConnected ? `Connected: ${address}` : 'Connect Wallet';
      avatar.addEventListener('click', onPillClick);
    }
  }

  // 2. Attach openModal to hero connect button on landing page
  const heroBtn = root.querySelector('#heroConnectBtn');
  if (heroBtn) {
    heroBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (openModal) openModal();
    });
  }

  // 3. Clean up
  return () => {
    const existingDisc = header.querySelector('#header-direct-disconnect-btn');
    if (existingDisc) existingDisc.remove();
  };
}
