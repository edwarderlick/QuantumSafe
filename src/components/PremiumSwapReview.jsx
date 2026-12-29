import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { formatUnits } from 'viem';
import { PremiumIcon, PremiumTokenMark } from './PremiumSurface';
import { usesWots, validatorLabel } from '../utils/hybridValidator';

const display = (value, token) => formatUnits(value, token.decimals);

export default function PremiumSwapReview({ open, wallet, saved, input, output, onConfirm, onCancel, title }) {
  const modal = useRef(null), confirm = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement;
    const app = document.querySelector('.premium-wallet-root>.app');
    if (app) app.inert = true;
    confirm.current?.focus();
    return () => { if (app) app.inert = false; previous?.focus?.(); };
  }, [open]);
  if (!open || !saved || !input || !output) return null;
  const incoming = saved.quote.amountOutMin, outgoing = saved.quote.amountInWei;
  const root = document.querySelector('.premium-wallet-root');
  if (!root) return null;
  const changes = [{ token: input, delta: -outgoing, before: input.balance ?? 0n }, { token: output, delta: incoming, before: output.balance ?? 0n }];
  return createPortal(<div className="overlay open" onMouseDown={event => event.target === event.currentTarget && onCancel()} onKeyDown={event => {
    if (event.key === 'Escape') onCancel();
    if (event.key === 'Tab') {
      const controls = [...modal.current.querySelectorAll('button,a[href]')];
      if (event.shiftKey && event.target === controls[0]) { event.preventDefault(); controls.at(-1)?.focus(); }
      else if (!event.shiftKey && event.target === controls.at(-1)) { event.preventDefault(); controls[0]?.focus(); }
    }
  }}><div className="modal" data-review="swap" role="dialog" aria-modal="true" aria-labelledby="premium-swap-review-title" ref={modal}><div className="m-head"><h2 id="premium-swap-review-title">{title}</h2><button className="x" aria-label="Close review" onClick={onCancel}>×</button></div><div className="m-body"><p className="m-sub">Check the balance changes below. Nothing is signed yet.</p><div className="to-card"><PremiumTokenMark token={input} /><div className="t"><small>You pay</small><b>{display(outgoing, input)} {input.symbol}</b></div><PremiumIcon name="swap" /><PremiumTokenMark token={output} /><div className="t" style={{ textAlign: 'right' }}><small>Minimum received</small><b>{display(incoming, output)} {output.symbol}</b></div></div><div className="bc"><div className="bc-h"><b>Balance changes</b><span>Before network fees</span></div><div className="bc-cols"><span>Asset</span><span>Change</span><span>After</span></div>{changes.map(({ token, delta, before }) => <div className="bc-row" key={token.address}><div className="tk"><PremiumTokenMark token={token} /><div><b>{token.name || token.symbol}</b><small>Now {display(before, token)} {token.symbol}</small></div></div><div className={'dlt ' + (delta < 0n ? 'out' : 'in')}>{delta < 0n ? '−' : '+'}{display(delta < 0n ? -delta : delta, token)} {token.symbol}</div><div className="after">{display(before + delta, token)} {token.symbol}</div></div>)}</div><div className="fee-grid"><div><small>Network fee</small><b>Paid in {wallet.nativeSymbol}</b></div><div><small>Network</small><b>{wallet.chainConfig.name}</b></div></div><div className="sign-note"><PremiumIcon name="shield" /><span>Signed with {validatorLabel(wallet.activeValidator)}.{usesWots(wallet.activeValidator) ? ' Uses one one-time signature.' : ''} All calls execute atomically. If approval is needed, it covers this exact input amount.</span></div><div className="m-actions"><button className="btn ghost" onClick={onCancel}>Cancel</button><button ref={confirm} className="btn primary" onClick={onConfirm}>Confirm swap</button></div></div></div></div>, root);
}
