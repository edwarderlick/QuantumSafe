
/* ---------------- LIVE WALLET BRIDGE ---------------- */
(function initLiveWalletBridge(){
  const {readWalletRoute,walletRouteUrl}=window.__QS_ROUTES__;
  let previewMode = false;
  let liveState = window.__QS_BRIDGE__?.state || null;
  renderLeaves=function(){
    const s=liveState;if(getBridge()?.helpers?.accountLookupIdentity?.(s)?.missing){const leaves=$('#leaves');if(leaves)leaves.hidden=true;const text=$('#leafText');if(text)text.textContent='No account yet';const chip=$('#leafChip');if(chip)chip.textContent='No account yet';return;}const countReady=Number.isFinite(Number(s?.signaturesLeft))&&s.signaturesLeft!=null,loading=!!(s?.keyDataLoading||s?.accountGenerationLoading||s?.validatorLoading||(s?.isPq&&!countReady)),count=Number(s?.keysPerBatch)||8,left=countReady?Number(s.signaturesLeft):0;
    const leaves=$('#leaves'),text=$('#leafText'),chip=$('#leafChip');
    if(leaves){leaves.hidden=!loading&&!s?.isPq;leaves.innerHTML=Array.from({length:count},(_,i)=>'<i class="'+(!loading&&s?.isPq&&i<left?'on':'')+'"></i>').join('');}
    if(text)text.textContent=loading?'Syncing keys':s?.isPq?left+' of '+count:['mldsa','hybrid-mldsa'].includes(s?.activeValidator)?'Reusable ML-DSA signing key':'Owner wallet signing';
    if(chip)chip.textContent=loading?'Syncing protection':s?.isPq?left+'/'+count:s?.validatorLabel||'Signing protection';
  };

  let lastRenderKey = '';
  let lastStructureKey = '';
  let lastQuietKey = '';
  let lastSecurityKey = '';
  let pendingLiveKind = '';
  let lastWalletStage = '';
  window.__QS_VIEW_MOUNTS = window.__QS_VIEW_MOUNTS || 0;

  function viewStructureKey(st) {
    const fn = getBridge()?.helpers?.liveViewStructureKey;
    if (typeof fn === 'function') return fn(st, previewMode ? 'demo' : 'live');
    const tokens = st?.tokens || {};
    const keys = Object.keys(tokens).sort().map((k) => k + ':' + String(tokens[k]?.address || '').toLowerCase()).join(',');
    return [previewMode ? 'demo' : 'live', Number(st?.activeChainId || 0), String(st?.address || '').toLowerCase(), String(st?.smartAccountAddress || '').toLowerCase(), !!st?.isConnected, !!st?.ready, !!st?.isAccountStateLoading, keys, !!st?.isAccountDeployed, !!st?.mustCreate].join('|');
  }

  function quietDisplayKey(st) {
    const fn = getBridge()?.helpers?.liveQuietDisplayKey;
    if (typeof fn === 'function') return fn(st);
    const tokens = st?.tokens || {};
    const tokenPart = Object.keys(tokens).sort().map((k) => {
      const t = tokens[k] || {};
      return [k, String(t.balanceWei ?? t.bal ?? ''), Number(t.price) || 0].join('=');
    }).join('|');
    return [tokenPart, (st?.activity || []).map((a) => a.id || a.txHash || '').join(','), st?.signaturesLeft, st?.tokenBalancesLoading, st?.tokenError || ''].join('::');
  }

  function securityDisplayKey(st) {
    const fn = getBridge()?.helpers?.liveSecurityDisplayKey;
    if (typeof fn === 'function') return fn(st);
    const pending = st?.pendingValidatorSwitch;
    return [String(st?.activeValidator || ''), String(st?.validatorLabel || ''), String(pending?.targetScheme || pending?.target || ''), String(pending?.executeAfter || ''), !!st?.isPq,JSON.stringify([st?.tokenApprovalsStatus,st?.tokenApprovalsError,st?.tokenApprovals,st?.sessionKeysSupported,st?.sessionKeys,st?.recoveryState],(_key,value)=>typeof value==='bigint'?String(value):value)].join('|');
  }

  function tradeEl(id) {
    const host = typeof document !== 'undefined' ? document.querySelector('#exact-trade-root') : null;
    const root = host && host.shadowRoot;
    if (root) {
      const found = (typeof root.getElementById === 'function' ? root.getElementById(id) : null) || root.querySelector('#' + id);
      if (found) return found;
    }
    return typeof $ === 'function' ? $('#' + id) : (typeof document !== 'undefined' ? document.getElementById(id) : null);
  }

  function compactTokAmt(n, dec) {
    const cap = Math.min(6, Number(dec) > 0 && Number.isFinite(Number(dec)) ? Number(dec) : 6);
    const input = String(n ?? '').trim();
    if (!input) return '0';
    const parsed = (function parseCompactDecimal(raw) {
      let s = String(raw).trim(), neg = false;
      if (s.startsWith('-')) { neg = true; s = s.slice(1); }
      else if (s.startsWith('+')) s = s.slice(1);
      const toDec = (negFlag, whole, frac, exp) => {
        if (!Number.isFinite(exp)) return null;
        const digits = whole + frac, point = whole.length + exp;
        if (point <= 0) return { neg: negFlag, intPart: '0', frac: '0'.repeat(-point) + digits };
        if (point >= digits.length) return { neg: negFlag, intPart: (digits + '0'.repeat(point - digits.length)).replace(/^0+(?=\d)/, '') || '0', frac: '' };
        return { neg: negFlag, intPart: digits.slice(0, point).replace(/^0+(?=\d)/, '') || '0', frac: digits.slice(point) };
      };
      if (/^\d+(\.\d+)?$/.test(s)) {
        const [i, f = ''] = s.split('.');
        return { neg, intPart: i.replace(/^0+(?=\d)/, '') || '0', frac: f };
      }
      const sci = /^(\d+)(?:\.(\d+))?e([+-]?\d+)$/i.exec(s);
      if (sci) return toDec(neg, sci[1], sci[2] || '', Number(sci[3]));
      const num = Number(raw);
      if (!Number.isFinite(num)) return null;
      if (num === 0) return { neg: false, intPart: '0', frac: '' };
      const m = /^([+-])?(\d+)(?:\.(\d+))?e([+-]?\d+)$/i.exec(num.toExponential());
      if (!m) return null;
      return toDec(m[1] === '-', m[2], m[3] || '', Number(m[4]));
    })(input);
    if (!parsed) return input;
    const { neg, intPart, frac } = parsed;
    if (intPart === '0' && !/[1-9]/.test(frac)) return '0';
    const kept = frac.slice(0, cap);
    if (intPart === '0' && !/[1-9]/.test(kept)) return (neg ? '-' : '') + '<0.' + '0'.repeat(Math.max(0, cap - 1)) + '1';
    const trimmed = kept.replace(/0+$/, '');
    return (neg ? '-' : '') + (trimmed ? intPart + '.' + trimmed : intPart);
  }

  function isLiveEditing() {
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const nested = active?.shadowRoot?.activeElement;
    return !!(active?.matches?.('input,textarea,select') || nested?.matches?.('input,textarea,select'));
  }

  function captureLiveInputs() {
    const read = (id) => {
      const el = tradeEl(id);
      return el && 'value' in el ? String(el.value) : null;
    };
    try {
      const sendAmt = read('sendAmt');
      const sendTo = read('sendTo');
      if (sendAmt != null && typeof sendState !== 'undefined') sendState.amt = sendAmt;
      if (sendTo != null && typeof sendState !== 'undefined') sendState.to = sendTo;
      const swapAmt = read('swapAmt');
      if (swapAmt != null && typeof swapState !== 'undefined') swapState.amt = swapAmt;
      const brAmt = read('brAmt');
      if (brAmt != null && typeof bridgeState !== 'undefined') bridgeState.amt = brAmt;
    } catch {}
  }

  function patchSecurityIfNeeded() {
    const sec = securityDisplayKey(liveState);
    if (sec === lastSecurityKey) return;
    lastSecurityKey = sec;
    if (route === 'security' && typeof enhancedLiveView === 'function') enhancedLiveView();
  }

  function applyPendingLiveView() {
    if (!pendingLiveKind) return;
    if (isLiveEditing() || flowBusy) return;
    const kind = pendingLiveKind;
    pendingLiveKind = '';
    if (kind === 'structure') {
      captureLiveInputs();
      go(route || 'home');
      return;
    }
    patchLiveNumbers();
    patchSecurityIfNeeded();
  }

  function getBridge() {
    return window.__QS_BRIDGE__ || null;
  }

  function consumeSetupQuery() {
    const q = new URLSearchParams(location.search);
    if (!q.has('setup')) return;
    q.delete('setup');
    const next = q.toString();
    history.replaceState(null, '', location.pathname + (next ? '?' + next : '') + (location.hash || ''));
  }

  function consumePreviewQuery() {
    const q = new URLSearchParams(location.search);
    if (!q.has('preview')) return;
    q.delete('preview');
    const next = q.toString();
    history.replaceState(null, '', location.pathname + (next ? '?' + next : '') + (location.hash || ''));
  }

  function resolveInitialRoute() {
    consumePreviewQuery();
    const q = new URLSearchParams(location.search);
    const setup = q.get('setup');
    if (setup) consumeSetupQuery();
    const hashRoute = location.hash && location.hash.length > 1 ? location.hash.slice(1) : '';
    const connected = !!liveState?.isConnected;
    const needsAccount = !liveState?.isAccountDeployed || !!liveState?.mustCreate;
    if (setup === 'create') {
      if (!connected) return { route: hashRoute || 'home', openOnboarding: true, onboardingStep: 'connect' };
      if (needsAccount) return { route: hashRoute || 'home', openOnboarding: true, onboardingStep: 'create' };
      return { route: hashRoute || 'home', openOnboarding: false };
    }
    if (setup === 'connect') {
      if (!connected) return { route: hashRoute || 'home', openOnboarding: true, onboardingStep: 'connect' };
      if (needsAccount) return { route: hashRoute || 'home', openOnboarding: true, onboardingStep: 'create' };
      return { route: hashRoute || 'home', openOnboarding: false };
    }
    if (hashRoute) {
      return { route: hashRoute, openOnboarding: false };
    }
    const p = location.pathname.toLowerCase();
    if (p === '/swap') return { route: 'swap', openOnboarding: false };
    if (p === '/bridge') return { route: 'bridge', openOnboarding: false };
    if (p === '/send-transfer' || p === '/send') return { route: q.get('mode') === 'batch' ? 'batch' : 'send', openOnboarding: false };
    if (p === '/history' || p === '/activity') return { route: 'activity', openOnboarding: false };
    if (p === '/validator-switch' || p === '/switch-validator' || p === '/security') return { route: 'security', openOnboarding: false };
    if (p === '/settings') return { route: 'settings', openOnboarding: false };
    if (p === '/welcome' || p === '/app' || p === '/connect-wallet' || p === '/connect' || p === '/create-account') {
      return { route: 'home', openOnboarding: true, onboardingStep: p.includes('create') ? 'create' : 'connect' };
    }
    return { route: 'home', openOnboarding: false };
  }

  function applyDataFromMode() {
    const st = liveState;
    const liveTokens = st?.tokens || {};
    for (const k of Object.keys(TOKENS)) {
      if (!(k in liveTokens)) delete TOKENS[k];
    }
    for (const [k, liveTok] of Object.entries(liveTokens)) {
      const prev = TOKENS[k] || {};
      TOKENS[k] = {
        ...prev,
        ...liveTok,
        sym: liveTok.sym || k,
        name: liveTok.name || prev.name || k,
        dec: liveTok.dec ?? prev.dec ?? 4,
        cls: liveTok.cls || prev.cls || 'custom',
        custom: !!liveTok.custom,
        logo: liveTok.logo || prev.logo,
        address: liveTok.address || prev.address,
        decimals: liveTok.decimals ?? prev.decimals ?? 18,
        bal: liveTok.bal ?? 0,
        price: liveTok.price > 0 ? liveTok.price : 0,
        chg: 0,
      };
      if (typeof GLYPH !== 'undefined' && !GLYPH[k]) {
        GLYPH[k] = String(liveTok.sym || k).slice(0, 2);
      }
    }
    const fallback = TOKENS.QMS ? 'QMS' : Object.keys(TOKENS)[0];
    if(fallback && typeof sendState!=='undefined' && !TOKENS[sendState.sym])sendState.sym=fallback;
    CONTACTS.length = 0;
    if (st?.contacts?.length) {
      st.contacts.forEach(c => CONTACTS.push({ ...c }));
    }
    activity = st?.activity ? st.activity.map(a => ({ ...a })) : [];
    leavesLeft = st?.isAccountDeployed && st?.isPq ? st.signaturesLeft : 0;
  }

  function updateChrome() {
    const st = liveState;
    const identity=getBridge()?.helpers?.accountLookupIdentity?.(st);
    const acctBtn = $('#acctBtn');
    const leafChip = $('#leafChip');
    const leafChipBtn = leafChip?.closest('button');
    const pqCard = $('.pq-card');
    const demoNote = $('.demo-note');
    const actCount = $('#actCount');

    if (actCount) {
      actCount.textContent = String(activity.length);
      actCount.style.display = activity.length > 0 ? '' : 'none';
    }

    if (acctBtn) {
      if (st?.isConnected) {
        $('.meta b', acctBtn).textContent = identity?.label||'No account yet';
        $('.meta small', acctBtn).textContent = short(identity?.address || st.address);
      } else {
        $('.meta b', acctBtn).textContent = 'Connect wallet';
        $('.meta small', acctBtn).textContent = 'Get started';
      }
    }

    renderLeaves();
    if (leafChipBtn) {
      if (!st?.isConnected) {
        leafChipBtn.innerHTML = emojiBadge(st?.activeValidator==='hybrid'?'hybrid':st?.isPq?'pq':'ecdsa','qs-emoji-mini') + '<span id="leafChip">Connect wallet</span>';
        leafChipBtn.onclick = () => openOnboardingModal('connect');
      } else if (identity?.missing) {
        leafChipBtn.innerHTML=emojiBadge('info','qs-emoji-mini')+'<span id="leafChip">No account yet</span>';leafChipBtn.onclick=()=>go('home');
      } else if (st.accountGenerationLoading||st.validatorLoading||st.keyDataLoading||(!st.isAccountDeployed&&st.isAccountStateLoading)) {
        leafChipBtn.innerHTML=emojiBadge('info','qs-emoji-mini')+'<span id="leafChip">Syncing protection</span>';leafChipBtn.onclick=()=>go('security');
      } else if (st.mustCreate) {
        leafChipBtn.innerHTML = emojiBadge(st?.activeValidator==='hybrid'?'hybrid':st?.isPq?'pq':'ecdsa','qs-emoji-mini') + '<span id="leafChip">Create account</span>';
        leafChipBtn.onclick = () => openOnboardingModal('create');
      } else if (st.isPq && (st.signaturesLeft==null || !Number.isFinite(Number(st.signaturesLeft)))) {
        leafChipBtn.innerHTML=emojiBadge('info','qs-emoji-mini')+'<span id="leafChip">Syncing keys</span>';leafChipBtn.onclick=()=>go('security');
      } else if (st.isPq) {
        leafChipBtn.innerHTML = emojiBadge(st?.activeValidator==='hybrid'?'hybrid':st?.isPq?'pq':'ecdsa','qs-emoji-mini') + '<span id="leafChip">' + st.signaturesLeft + '/' + (st.keysPerBatch||16) + '</span> keys left';
        leafChipBtn.onclick = () => go('security');
      } else {
        leafChipBtn.innerHTML = emojiBadge(st?.activeValidator==='hybrid'?'hybrid':st?.isPq?'pq':'ecdsa','qs-emoji-mini') + '<span id="leafChip">' + st.validatorLabel + '</span>';
        leafChipBtn.onclick = () => go('security');
      }
    }

    if (pqCard) {
      if (!st?.isConnected) {
        $('.v', pqCard).textContent = 'W-OTS+';
        $('small', pqCard).innerHTML = '<span id="leafText">Connect wallet</span> to activate one-time keys';
      } else if (identity?.missing) {
        $('.v',pqCard).textContent='No account yet';$('small',pqCard).textContent=short(st.address);
      } else if (st.accountGenerationLoading||st.validatorLoading||st.keyDataLoading||(!st.isAccountDeployed&&st.isAccountStateLoading)) {
        $('.v',pqCard).textContent='Syncing protection';$('small',pqCard).textContent='Reading your signing keys';
      } else if (st.mustCreate) {
        $('.v', pqCard).textContent = 'Ready to deploy';
        $('small', pqCard).innerHTML = '<span id="leafText">Create account</span> on QMS Testnet';
      } else if (st.isPq && (st.signaturesLeft==null || !Number.isFinite(Number(st.signaturesLeft)))) {
        $('.v',pqCard).textContent=st.validatorLabel||'Syncing keys';$('small',pqCard).textContent='Reading your signing keys';
      } else if (st.isPq) {
        $('.v', pqCard).textContent = st.validatorLabel;
        $('small', pqCard).innerHTML = '<span id="leafText">' + st.signaturesLeft + ' of ' + (st.keysPerBatch||16) + '</span> one-time signatures left';
      } else {
        $('.v', pqCard).textContent = 'Standard ECDSA';
        $('small', pqCard).innerHTML = '<span id="leafText">Upgrade</span> to W-OTS+ in Security';
      }
    }

    if (demoNote) {
      const status=getBridge()?.helpers?.sidebarFooterStatus?.(st)||'Live · QMS Testnet';
      demoNote.innerHTML = '<div class="qs-foot-bar"><span role="status">'+String(status).replace(/</g,'')+'</span><a class="qs-foot-link" href="/">Landing &#8599;</a></div>';
    }
  }

  function captureDrafts() {
    return {send:{...sendState},swap:{...swapState},bridge:{...bridgeState},batch:batchRows.map(row=>({...row}))};
  }
  function restoreDrafts(drafts) {
    Object.assign(sendState,drafts.send);Object.assign(swapState,drafts.swap);Object.assign(bridgeState,drafts.bridge);
    batchRows=drafts.batch.map(row=>({...row}));
  }
  function setPreviewMode(_val) {
    previewMode = false;
    consumePreviewQuery();
  }

  function openOnboardingModal() {} // Implemented by wallet-flow-ui.js below.

  // Override sidebar account button
  $('#acctBtn')?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    openOnboardingModal();
  }, true);

  const origOpenReceive = openReceive;
  openReceive = function() {
    const st = liveState;
    if (!st?.isConnected) return openOnboardingModal('connect');
    if (!requireFlow()) return;
    paintReceiveSquare(st.smartAccountAddress, { chainId: st.activeChainId });
  };
  function paintReceiveSquare(addr, opts) {
    openModal(
      '<div class="m-head"><h2>Receive tokens</h2>' + xBtn + '</div>' +
      '<div class="m-body qs-recv-body">' +
        '<p class="m-sub">Send QMS or ERC-20 tokens on QMS Testnet to your smart account address.</p>' +
        '<div class="qr-box qs-recv-qr" id="qsRealQr"><small>Generating QR...</small></div>' +
        '<div class="receive-address qs-recv-addr">' + addr + '</div>' +
        '<div class="m-actions">' +
          '<button type="button" class="btn primary qs-recv-copy" id="qsCopyRecv">Copy address</button>' +
          '<button type="button" class="btn ghost" id="qsRecvDeposit">Deposit from connected wallet</button>' +
        '</div>' +
      '</div>'
    );
    try {
      clearTimeout(squareCloseTimer);
      applyModalShell('qs-square-shell qs-recv-square');
    } catch {}
    const closeBtn = $('[data-close]', modal);
    if (closeBtn) closeBtn.onclick = closeModal;
    const depositBtn = $('#qsRecvDeposit');
    if(depositBtn)depositBtn.onclick=()=>openDepositModal();
    const copyBtn = $('#qsCopyRecv');
    if (copyBtn) copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(addr);
        copyBtn.textContent = 'Copied';
        copyBtn.classList.add('copied');
        toast('Copied');
        setTimeout(() => { if (copyBtn.isConnected) { copyBtn.textContent = 'Copy address'; copyBtn.classList.remove('copied'); } }, 1400);
      } catch { toast('Copy unavailable. Select the displayed address instead.'); }
    };
    const box = $('#qsRealQr');
    const stillCurrent = () => box?.isConnected && $('#qsRealQr') === box && current()?.smartAccountAddress === addr && current()?.activeChainId === opts.chainId;
    getBridge().actions.makeQrDataUrl(addr).then(url => {
      if (stillCurrent()) box.innerHTML = '<img src="' + url + '" alt="Smart account QR code" />';
    }).catch(() => { if (stillCurrent()) box.textContent = 'QR unavailable. Copy the address below instead.'; });
  }

  // Override openContacts
  // Contacts share the compact premium dialog and live address-book bridge.
  openContacts=function(){return openSavedContacts();};

  // Post-render patcher so live data updates labels/buttons/handlers without breaking prototype DOM or CSS.
  function patchLiveView() {
    updateChrome();
    const st = liveState;
    const bridge = getBridge();
    const identity=getBridge()?.helpers?.accountLookupIdentity?.(st);

    // 1. HOME
    if (route === 'home') {
      const homeTitle = $('.home-head .title');
      if (homeTitle) {
        const name = st?.accountName || st?.walletName;
        homeTitle.textContent = st?.isConnected ? (name ? ('Good to see you, ' + name + '.') : 'Good to see you.') : 'Connect your wallet';
      }
      const demoPill = $('.demo-pill');
      if (demoPill) demoPill.textContent = 'Live';
      const cap = $('.portfolio-caption');
      if (cap) cap.textContent = st?.isAccountDeployed ? 'Smart account value' : 'Wallet value';
      const chg = $('.portfolio-change');
      if (chg) {
        if (!st?.isConnected) chg.innerHTML = '<span>Connect your wallet to see live balances on QMS Testnet.</span>';
        else chg.innerHTML = '<span class="qs-owner-wallet-label">Owner wallet</span><strong class="qs-owner-wallet-value">' + htmlEscape(st.ownerBalance || '0 QMS') + '</strong>'+(st.mustCreate?'<span class="qs-owner-wallet-hint">Create an account to start</span>':'');
      }
      const sub = $('.tokens .h-row .sub');
      if (sub) {
        const n = Object.keys(TOKENS).length;
        sub.textContent = st?.tokenBalancesLoading
          ? 'Refreshing token balances…'
          : st?.tokenError
            ? 'Balances unavailable — refresh needed'
            : n + ' assets · QMS Testnet';
      }
      const totalEl = $('#totalBig');
      if (totalEl && route === 'home') {
        const priced = Object.values(TOKENS).some((t) => Number(t.price) > 0);
        const unit = totalEl.parentElement?.querySelector('.unit');
        if (!st?.isConnected || !priced) {
          totalEl.textContent = '—';
          if (unit) unit.textContent = 'USD unavailable';
        } else if (unit) unit.textContent = 'USD';
      }
      $$('.tok .pct').forEach((el) => { el.textContent = ''; });
      $$('.tok .bal small').forEach((el) => {
        const card = el.closest('.tok');
        const sym = $('.nm small', card)?.textContent?.trim();
        const t = TOKENS[sym];
        if (!t) return;
        el.textContent = Number(t.price) > 0 ? usd(t.bal * t.price) : 'Price unavailable';
      });

      const wcPink = $('.wc-pink');
      if (wcPink) {
        $('.wc-bot b', wcPink).textContent = st?.isConnected ? 'My wallet' : 'Connect wallet';
        $('.wc-bot small', wcPink).textContent = st?.isConnected ? short(st.address) : 'MetaMask · Rabby · WC';
        wcPink.onclick = () => openOnboardingModal(st?.isConnected ? 'account' : 'connect');
      }
      const wcGrey = $('.wc-grey');
      if (wcGrey) {
        $('.wc-bot b', wcGrey).textContent = 'Smart account';
        $('.wc-bot small', wcGrey).textContent = st?.isAccountDeployed
          ? short(st.smartAccountAddress)
          : st?.isConnected ? 'Click to deploy' : 'QMS Testnet · 19480';
        wcGrey.onclick = () => openOnboardingModal(st?.isConnected ? (st.mustCreate ? 'create' : 'account') : 'connect');
      }
      const keysCard = $('.keys');
      if (keysCard) {
        const kl = $('.keys-l', keysCard);
        const kn = $('.keys-n', keysCard);
        if (!st?.isConnected) {
          if (kl) kl.textContent = 'Quantum-safe keys';
          if (kn) kn.innerHTML = '<b>—</b><span>Connect to see signing keys</span>';
        } else if (identity?.missing) {
          if(kl)kl.textContent='Signing protection';if(kn)kn.innerHTML='<b>None</b><span>No account yet</span>';
        } else if (st.accountGenerationLoading||st.validatorLoading||st.keyDataLoading||(st.isPq&&(st.signaturesLeft==null||!Number.isFinite(Number(st.signaturesLeft))))||(!st.isAccountDeployed&&st.isAccountStateLoading)) {
          if(kl)kl.textContent='Signing protection';if(kn)kn.innerHTML='<b>Syncing keys</b><span>Reading your signing keys</span>';
        } else if (st.mustCreate) {
          if (kl) kl.textContent = 'Next step';
          if (kn) kn.innerHTML = '<b>Deploy</b><span>your ERC-4337 smart account</span>';
        } else if (['mldsa','hybrid-mldsa'].includes(st.activeValidator)) {
          if (kl) kl.textContent = 'Signing protection';
          if (kn) kn.innerHTML = '<b>'+(st.activeValidator==='hybrid-mldsa'?'Hybrid ML-DSA':'ML-DSA')+'</b><span>Reusable signing key</span>';
        } else if (st.isPq) {
          if (kl) kl.textContent = 'One-time signing keys';
          if (kn) kn.innerHTML = '<b>' + st.signaturesLeft + '</b><span>of ' + (st.keysPerBatch||16) + ' available</span>';
        } else {
          if (kl) kl.textContent = 'Active validator';
          if (kn) kn.innerHTML = '<b>ECDSA</b><span>Upgrade to W-OTS+</span>';
        }
      }

    }

    if(st?.isPq&&!st?.keyDataLoading&&!st?.accountGenerationLoading&&!st?.validatorLoading&&st.signaturesLeft!=null&&Number.isFinite(Number(st.signaturesLeft))){
      const count=st.keysPerBatch||16;
      $$('.sh-num span').forEach(el=>{el.textContent='of '+count+' left';});
      $$('.leaves').forEach(el=>{el.innerHTML=Array.from({length:count},(_,i)=>'<i class="'+(i<st.signaturesLeft?'on':'')+'"></i>').join('');});
      if(route==='security'){
        const card=$$('.two > section')[1],tag=card?.querySelector('.tag');if(tag)tag.textContent=st.signaturesLeft+' / '+count+' left';
      }
    }

    // 3. SETTINGS — wire real wallet card + real address book
    if (route === 'settings') {
      const copyB = $('.set-copy b');
      const copyMono = $('.set-copy .mono');
      const copySmall = $('.set-copy small:last-of-type');
      if (copyB) copyB.textContent = st?.isConnected ? 'My wallet' : 'Connect wallet';
      if (copyMono) copyMono.textContent = st?.isConnected ? short(st.smartAccountAddress || st.address) : 'Not connected';
      if (copySmall) copySmall.textContent = st?.isConnected ? (st?.isAccountDeployed ? 'QMS Testnet smart account' : 'Predicted address - account not created') : 'Connect to manage your QMS Testnet smart account';
      const setTag = $('.set-hero .tag');
      if (setTag) {
        setTag.textContent = st?.isAccountDeployed ? 'Created' : st?.isConnected ? 'Not created' : 'Connect';
        setTag.style.cursor = 'pointer';
        setTag.onclick = () => openOnboardingModal();
      }
      if(typeof paintSettingsGasStatus==='function')paintSettingsGasStatus();
      document.querySelectorAll('.settings-tabs button').forEach(b => { if (b.textContent.includes('demo')) b.textContent = 'About'; });
    }

  }

  function patchLiveNumbers() {
    // Balance and sync updates must not replace unchanged activity nodes.
    function patchActivityRows(list, rows) {
      const html = activityHTML(rows);
      if (list.__qsActivitySource === html && list.__qsActivityRendered === list.innerHTML) return;
      list.innerHTML = html;
      list.__qsActivitySource = html;
      list.__qsActivityRendered = list.innerHTML;
      // Live updates should not replay the initial staggered row entrance.
      list.querySelectorAll?.('.act-item').forEach(row => { row.style.animation = 'none'; });
      if (typeof bindActivityRows === 'function') bindActivityRows();
    }
    patchLiveView();
    const st = liveState;
    const totalEl = $('#totalBig');
    if (totalEl) {
      const priced = Object.values(TOKENS).some((t) => Number(t.price) > 0);
      const unit = totalEl.parentElement?.querySelector('.unit');
      const currency = $('#qsPortfolioCurrency');
      if(currency)currency.hidden=!st?.isConnected||!priced;
      if (!st?.isConnected || !priced) {
        totalEl.textContent = '—';
        if (unit) unit.textContent = 'USD unavailable';
      } else {
        totalEl.textContent = fmt(totalUsd(), 2);
        if (unit) unit.textContent = 'USD';
      }
    }
    if(totalEl){totalEl.style.setProperty('--qs-number-length',String(totalEl.textContent.length));totalEl.parentElement?.style?.setProperty('--qs-number-length',String(totalEl.textContent.length+1));}
    if(route==='home'){
      if(typeof bindHomePortfolio==='function')bindHomePortfolio();
      if(typeof bindHomePriceChange==='function')bindHomePriceChange();
    }
    $$('.asset-grid .tok, .tokens .tok').forEach((card) => {
      const sym = $('.nm small', card)?.textContent?.trim();
      const t = TOKENS[sym];
      if (!t) return;
      const bal = $('.bal b', card);
      const usdEl = $('.bal small', card);
      if (bal) {
        const exact=t.balanceWei!=null||t.balanceExact!=null;
        const value=(exact?getBridge()?.helpers?.assetBalanceView?.(t)?.display:null)??compactTokAmt(t.balanceExact??t.bal,6);
        bal.style.setProperty('--qs-number-length',String(value.length));
        bal.innerHTML='<span class="qs-balance-number">'+value+'</span><span class="qs-balance-unit">'+htmlEscape(t.sym)+'</span>';
      }
      if (usdEl) usdEl.textContent = Number(t.price) > 0 ? usd(t.bal * t.price) : 'Price unavailable';
      const pct = $('.pct', card);
      if (pct) pct.textContent = '';
    });
    const sendBal = $('#sendBal');
    if (sendBal && sendState?.sym && TOKENS[sendState.sym]) {
      sendBal.textContent = compactTokAmt(TOKENS[sendState.sym].balanceExact ?? TOKENS[sendState.sym].bal, 6);
    }
    const swapBal = tradeEl('swapBal');
    if (swapBal && swapState?.from && TOKENS[swapState.from]) {
      swapBal.textContent = compactTokAmt(TOKENS[swapState.from].bal, TOKENS[swapState.from].dec);
    }
    const swapBalTo = tradeEl('swapBalTo');
    if (swapBalTo && swapState?.to && TOKENS[swapState.to]) {
      swapBalTo.textContent = compactTokAmt(TOKENS[swapState.to].bal, TOKENS[swapState.to].dec);
    }
    const brBal = tradeEl('brBal');
    if (brBal && bridgeState?.sym && TOKENS[bridgeState.sym]) {
      brBal.textContent = compactTokAmt(TOKENS[bridgeState.sym].bal, TOKENS[bridgeState.sym].dec);
    }
    const brUsd = tradeEl('brUsd');
    if (brUsd && bridgeState?.sym && TOKENS[bridgeState.sym]) {
      const t = TOKENS[bridgeState.sym];
      const a = parseFloat(bridgeState.amt) || 0;
      brUsd.textContent = Number(t.price) > 0 ? ('≈ ' + usd(a * t.price)) : 'Price unavailable';
    }
    if (typeof paintNoticeBanners === 'function') paintNoticeBanners();
    if (typeof paintSavedContactSuggestions==='function')paintSavedContactSuggestions();
    if (route === 'swap') { const trade = $('#exact-trade-root')?.shadowRoot; if (trade && typeof paintRecentSwaps === 'function') paintRecentSwaps(trade); if (trade && typeof updateSwapReviewBalance === 'function') updateSwapReviewBalance(trade); if(trade&&typeof refreshSwapProjection==='function')refreshSwapProjection(trade); }
    if (route === 'home') {
      const actList = $('.recent .act-list');
      if (actList) {
        if (activity.length && typeof activityHTML === 'function') {
          patchActivityRows(actList, activity.slice(0, 5));
        } else if (typeof paintActivityEmpty === 'function') {
          paintActivityEmpty(actList, 'qsHomeCta', false);
        }
      }
      if (typeof paintHomeAssetCaption === 'function') paintHomeAssetCaption();
      if (typeof paintNoticeBanners === 'function') paintNoticeBanners();
    }
    if (route === 'activity' && $('#actList')) {
      const keepScroll = $('#view')?.scrollTop || 0;
      const rows = activity.filter(a=>activityMatchesLiveFilter(a,actFilter));
      if(rows.length&&typeof activityHTML==='function')patchActivityRows($('#actList'), rows);
      if(typeof fitActivity==='function')fitActivity();
      if (typeof paintActivityEmpty === 'function') paintActivityEmpty($('#actList'), 'qsActCta', true);
      if ($('#view')) $('#view').scrollTop = keepScroll;
    }
  }

// LIVE_FLOW_ENHANCEMENTS

  // Wrap go() so every route render applies live data & patches cleanly
  const prevGo = go;
  let hasRendered=false;
  let lastRenderedSettingsTab=null;
  go = function(r) {
    const target=titles[r]?r:'home';
    if(target!=='swap'&&typeof cancelSwapMarketHistory==='function')cancelSwapMarketHistory();
    if(target!=='home'&&typeof cancelHomePriceChange==='function')cancelHomePriceChange();
    if(target!==route&&!flowBusy&&overlay.classList.contains('open'))closeModal();
    const url=walletRouteUrl(target,location.search);
    if(location.pathname+location.search+location.hash!==url){
      if(!hasRendered||location.hash)history.replaceState(null,'',url);else history.pushState(null,'',url);
    }
    applyDataFromMode();
    const structure = typeof viewStructureKey === 'function' ? viewStructureKey(liveState) : '';
    const quiet = typeof quietDisplayKey === 'function' ? quietDisplayKey(liveState) : '';
    const security = typeof securityDisplayKey === 'function' ? securityDisplayKey(liveState) : '';
    const settingsTab=target==='settings'&&typeof demoSettingsTab!=='undefined'?demoSettingsTab:null;
    if (hasRendered && target === route && structure && structure === lastStructureKey && settingsTab===lastRenderedSettingsTab) {
      lastQuietKey = quiet;
      lastSecurityKey = security;
      patchLiveView();
      if (typeof enhancedLiveView === 'function') enhancedLiveView();
      if (typeof patchLiveNumbers === 'function') patchLiveNumbers();
      return;
    }
    hasRendered=true;
    try { if (typeof window !== 'undefined') window.__QS_VIEW_MOUNTS = (window.__QS_VIEW_MOUNTS || 0) + 1; } catch {}
    const sameRoute = target === route;
    const viewEl = typeof $ === 'function' ? $('#view') : null;
    const keepScroll = sameRoute ? (viewEl?.scrollTop || 0) : 0;
    const keepHome = typeof homeSection === 'string' ? homeSection : 'overview';
    captureLiveInputs();
    viewEl?.classList?.toggle('qs-route-enter', !sameRoute);
    prevGo(r);
    // Background data changes should not replay the page's entrance animation.
    if(sameRoute&&viewEl)viewEl.querySelectorAll?.('.page,.page *').forEach(el=>el.getAnimations?.().forEach(animation=>{if(Number.isFinite(animation.effect?.getComputedTiming().endTime))animation.finish();}));
    lastRenderedSettingsTab=settingsTab;
    lastStructureKey = structure || lastStructureKey;
    lastQuietKey = quiet || lastQuietKey;
    lastSecurityKey = security || lastSecurityKey;
    pendingLiveKind = '';
    patchLiveView();
    if (typeof enhancedLiveView === 'function') enhancedLiveView();
    if (sameRoute && route === 'home' && typeof homeSection !== 'undefined') {
      homeSection = keepHome;
      if (typeof fitHome === 'function') fitHome();
    }
    if (typeof patchLiveNumbers === 'function') patchLiveNumbers();
    if (sameRoute && viewEl && keepScroll) viewEl.scrollTop = keepScroll;
  };

  // Listen for live Wagmi / WalletContext updates
  window.addEventListener('qs:bridge-update', (ev) => {
    liveState = ev.detail;
    let key = '';
    try { key = JSON.stringify(liveState, (_k,value) => typeof value === 'bigint' ? value.toString() : value); }
    catch { key = String(Date.now()); }
    if (key === lastRenderKey) return;
    lastRenderKey = key;
    applyDataFromMode();
    updateChrome();
    if (typeof paintNoticeBanners === 'function') paintNoticeBanners();
    const stage = uiStage();
    const stageChanged = stage !== lastWalletStage;
    lastWalletStage = stage;
    const editing = isLiveEditing();
    const structure = viewStructureKey(liveState);
    const quiet = quietDisplayKey(liveState);
    const security = securityDisplayKey(liveState);
    if (structure !== lastStructureKey) {
      if (!flowBusy && (!editing || stageChanged)) {
        captureLiveInputs();
        go(route || 'home');
      } else {
        pendingLiveKind = 'structure';
      }
      return;
    }
    const quietChanged = quiet !== lastQuietKey;
    const securityChanged = security !== lastSecurityKey;
    if (!quietChanged && !securityChanged) return;
    if (editing || flowBusy) {
      if (pendingLiveKind !== 'structure') pendingLiveKind = 'quiet';
      return;
    }
    if (quietChanged) {
      lastQuietKey = quiet;
      patchLiveNumbers();
    }
    if (securityChanged) patchSecurityIfNeeded();
  });

  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('focusout', () => {
      setTimeout(() => { if (typeof applyPendingLiveView === 'function') applyPendingLiveView(); }, 0);
    });
  }

  function bindBrandToLanding() {
    const brand = document.querySelector('.side .brand');
    if (!brand || brand.dataset.qsLanding === '1') return;
    brand.dataset.qsLanding = '1';
    brand.setAttribute('role', 'link');
    brand.setAttribute('aria-label', 'Go to QuantumSafe landing page');
    brand.title = 'QuantumSafe landing page';
    const openLanding = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      location.assign('/');
    };
    brand.addEventListener('click', openLanding, true);
    brand.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.stopImmediatePropagation();
        location.assign('/');
      }
    }, true);
  }

  // Initial route boot
  window.addEventListener('popstate',()=>go(readWalletRoute(location)));
  document.querySelectorAll('#nav a[data-route]').forEach(link=>link.setAttribute('href',walletRouteUrl(link.dataset.route)));
  document.addEventListener('click',event=>{
    const link=event.target.closest?.('a[data-route]');
    if(!link||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();go(link.dataset.route);
  });
  const init = resolveInitialRoute();
  applyDataFromMode();
  updateChrome();
  bindBrandToLanding();
  go(init.route);
  lastStructureKey = viewStructureKey(liveState);
  lastQuietKey = quietDisplayKey(liveState);
  lastSecurityKey = securityDisplayKey(liveState);
  if (init.openOnboarding) {
    setTimeout(() => openOnboardingModal(init.onboardingStep), 180);
  }
})();
