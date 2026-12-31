// Presentation only: no transaction handlers, label rewrites or form changes.
export const ACTION_BUTTON_SELECTOR = '.btn, .qs-copy, .fbtn, .qs-foot-btn, .qs-onb-opt, .qs-discovery-actions button';
const patterns = [
  ['cancel', /^(cancel|not now|later|keep using|keep current|close)$/i],
  ['confirm', /^done$/i],
  ['disconnect', /^disconnect\b/i],
  ['copy', /^copy\b/i],
  ['confirm', /^copied\b/i],
  ['receive', /^receive\b/i],
  ['send', /^(send|batch send|resend)\b/i],
  ['swap', /^(swap|wrap|unwrap)\b/i],
  ['restore', /^(restore|unlock|choose encrypted backup|emergency recovery)\b/i],
  ['download', /^(download|save backup|export)\b/i],
  ['refresh', /^(refresh|retry|try again|check again|recheck|sync)\b/i],
  ['review', /^(review|preview|continue|next|open wallet|launch|explore)\b/i],
  ['connect', /^(connect|change wallet|switch network)\b/i],
  ['confirm', /^(confirm|approve|activate|verify|finish|enable)\b/i],
  ['create', /^(create|start a new|deploy|add|deposit)\b/i],
  ['back', /^(back|return|go back)\b/i],
];
export function actionPresentation(label, { disabled = false, hasIcon = false } = {}) {
  const text = String(label || '').replace(/\s+/g, ' ').trim();
  const busy = disabled && /^(waiting|sending|swapping|wrapping|unwrapping|creating|deploying|loading|checking|connecting|unlocking|saving|restoring|approving|confirming|verifying|working|processing|preparing|generating|refreshing)\b/i.test(text);
  const action = hasIcon ? '' : patterns.find(([, pattern]) => pattern.test(text))?.[0] || '';
  return { action, busy:busy && !hasIcon };
}

export function installActionPresentation(doc, win) {
  const observers = new Map();
  let stopped = false;
  function decorate(button) {
    const { action, busy } = actionPresentation(button.textContent, {
      disabled: button.disabled === true || button.getAttribute('aria-disabled') === 'true',
      hasIcon: !!button.querySelector('svg, img, .spinner, .btn-arrow, .tlogo'),
    });
    // Attribute-only decoration preserves nodes, accessibility names and listeners.
    if (button.getAttribute('data-qs-action') !== action) {
      if (action) button.setAttribute('data-qs-action', action);
      else button.removeAttribute('data-qs-action');
    }
    if (busy) button.setAttribute('data-qs-busy', '');
    else button.removeAttribute('data-qs-busy');
  }
  function scan(node) {
    if (!node || stopped) return;
    if (node.matches?.(ACTION_BUTTON_SELECTOR)) decorate(node);
    node.querySelectorAll?.(ACTION_BUTTON_SELECTOR).forEach(decorate);
    if (node.shadowRoot) watch(node.shadowRoot);
    node.querySelectorAll?.('#exact-trade-root').forEach(host => { if (host.shadowRoot) watch(host.shadowRoot); });
  }
  function watch(root) {
    if (observers.has(root) || stopped) return;
    const observer = new win.MutationObserver(records => {
      for (const record of records) {
        const element = record.target.nodeType === 3 ? record.target.parentElement : record.target;
        const button = element?.closest?.(ACTION_BUTTON_SELECTOR);
        if (button) decorate(button);
        if (record.type === 'childList') record.addedNodes.forEach(scan);
      }
      for (const [observed, instance] of observers) {
        if (observed.host && !observed.host.isConnected) { instance.disconnect(); observers.delete(observed); }
      }
    });
    observers.set(root, observer);
    observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'aria-disabled'] });
    scan(root);
  }
  const syncVisibility = () => doc.documentElement?.classList.toggle('tab-hidden', doc.hidden === true);
  doc.addEventListener?.('visibilitychange', syncVisibility);
  syncVisibility();
  watch(doc);
  return () => { stopped = true; observers.forEach(observer => observer.disconnect()); observers.clear(); doc.removeEventListener?.('visibilitychange', syncVisibility); };
}
