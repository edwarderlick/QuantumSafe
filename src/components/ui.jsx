import React, { useState } from 'react';
import { useWallet } from '../context/WalletContext';
import { motion } from 'framer-motion';
import { EASE, SPRING } from '../motion';

/* Small inline icon set (stroke icons) */
const paths = {
  arrow: 'M5 12h14M13 6l6 6-6 6',
  back: 'M19 12H5M11 6l-6 6 6 6',
  shield: 'M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z',
  key: 'M15 7a4 4 0 1 1-3.9 4.9L4 19v-3h3v-3h3l1.1-1.1A4 4 0 0 1 15 7z',
  send: 'M4 12l16-8-6 16-2.5-6.5L4 12z',
  swap: 'M7 7h12l-3-3M17 17H5l3 3',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  plus: 'M12 5v14M5 12h14',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  check: 'M5 12l5 5L20 7',
  close: 'M6 6l12 12M18 6L6 18',
  menu: 'M4 7h16M4 12h16M4 17h16',
  wallet: 'M3 7h15a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7zm0 0l2-3h11v3M16 13.5h2',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5H5V6h5',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  bolt: 'M13 3L4 14h7l-1 7 9-11h-7l1-7z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  info: 'M12 8h.01M11 12h1v5h1M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  warn: 'M12 9v4M12 17h.01M10.3 3.9L2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  printer: 'M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z',
  power: 'M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
};

export function Icon({ name, size = 18, stroke = 2, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name] || paths.info} />
    </svg>
  );
}

/* QuantumSafe mark: octagon vault + core diamond, in the light theme palette */
export function LogoMark({ size = 30 }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="qsg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff4fb8" />
          <stop offset="1" stopColor="#c9127f" />
        </linearGradient>
      </defs>
      <polygon points="22,6 42,6 58,22 58,42 42,58 22,58 6,42 6,22" fill="none" stroke="url(#qsg)" strokeWidth="7" strokeLinejoin="round" />
      <polygon points="32,22 42,32 32,42 22,32" fill="#0b101b" />
      <line x1="40" y1="40" x2="54" y2="54" stroke="url(#qsg)" strokeWidth="7" strokeLinecap="round" />
    </svg>
  );
}

/* Pill button. variant: primary | outline | secondary | dark | danger | success */
export function Button({ variant = 'primary', size, arrow = false, loading = false, block = false, children, className = '', icon, ...rest }) {
  const hasArrow = arrow && (variant === 'primary' || variant === 'outline');
  const cls = [
    'btn',
    'btn-' + variant,
    size ? 'btn-' + size : '',
    block ? 'btn-block' : '',
    !hasArrow && (variant === 'primary' || variant === 'outline') ? 'no-arrow' : '',
    className,
  ].join(' ');
  return (
    <button type="button" className={cls} disabled={loading || rest.disabled} {...rest}>
      {loading && <span className="spinner" />}
      {!loading && icon && <Icon name={icon} size={18} />}
      <span>{children}</span>
      {hasArrow && (
        <span className="btn-arrow">
          <Icon name="arrow" size={16} stroke={2.4} />
        </span>
      )}
    </button>
  );
}

export function Badge({ tone = '', children, dot }) {
  return (
    <span className={'badge ' + (tone ? 'badge-' + tone : '')}>
      {dot && <span className={'dot ' + dot} />}
      {children}
    </span>
  );
}

/* tone: info | pink | success | error | warn */
export function Alert({ tone = 'info', title, children, onClose, icon }) {
  const ic = icon || (tone === 'success' ? 'check' : tone === 'error' ? 'warn' : tone === 'warn' ? 'warn' : 'info');
  return (
    <motion.div
      className={'alert alert-' + tone}
      role={tone === 'error' ? 'alert' : 'status'}
      initial={{ opacity: 0, y: -8, scale: 0.98 }}
      animate={tone === 'error' ? { opacity: 1, y: 0, scale: 1, x: [0, -6, 6, -4, 4, 0] } : { opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.45, ease: EASE }}
    >
      <Icon name={ic} size={20} />
      <div className="grow">
        {title && <div className="alert-title">{title}</div>}
        <div>{children}</div>
      </div>
      {onClose && (
        <button type="button" className="close-btn" style={{ width: 28, height: 28 }} onClick={onClose} aria-label="Dismiss">
          <Icon name="close" size={14} />
        </button>
      )}
    </motion.div>
  );
}

export function CopyButton({ value, label = 'Copy', copiedLabel = 'Copied', disabled }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="copy-btn"
      disabled={disabled}
      onClick={() => {
        if (!value) return;
        navigator.clipboard?.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? copiedLabel : label}
    </button>
  );
}

export function shortHash(h, a = 10, b = 8) {
  if (!h) return '';
  return h.length > a + b + 3 ? h.slice(0, a) + '…' + h.slice(-b) : h;
}

export function PageHead({ eyebrow, title, children, right }) {
  return (
    <div className="page-head row between" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {children && <p>{children}</p>}
      </div>
      {right}
    </div>
  );
}

export function Stepper({ current, steps, onGo, done = [] }) {
  return (
    <div className="stepper-wrap">
    <div className="stepper" aria-label="Setup progress">
      {steps.map((s, i) => {
        const n = i + 1;
        const isDone = done[i] !== undefined ? done[i] : n < current;
        const state = n === current ? 'current' : isDone ? 'done' : '';
        const inner = (
          <>
            <motion.span className="step-num" key={state} initial={{ scale: 0.6 }} animate={{ scale: state === 'current' ? 1.08 : 1 }} transition={SPRING}>{state === 'done' ? <Icon name="check" size={14} stroke={3} /> : n}</motion.span>
            <span className="step-text">{s.label}</span>
          </>
        );
        return (
          <div key={s.label} className={'step ' + state} title={s.label}>
            {s.path && onGo ? (
              <button type="button" className="row" style={{ gap: 10 }} onClick={() => onGo(s.path)}>
                {inner}
              </button>
            ) : (
              inner
            )}
          </div>
        );
      })}
    </div>
    <div className="stepper-track">
      <motion.span
        initial={{ scaleX: 0 }}
        animate={{ scaleX: Math.max(0.04, (current - 0.5) / steps.length) }}
        transition={{ duration: 1, ease: EASE, delay: 0.15 }}
      />
    </div>
    </div>
  );
}

export const SETUP_STEPS = [
  { label: 'Connect wallet', path: '/connect-wallet' },
  { label: 'Create account', path: '/create-account' },
  { label: 'Choose security', path: '/validator-switch' },
  { label: 'Send', path: '/send-transfer' },
];

/* Stepper that marks steps done from the real wallet state */
export function SetupStepper({ current, onGo }) {
  const { isConnected, isAccountDeployed } = useWallet();
  return <Stepper current={current} steps={SETUP_STEPS} onGo={onGo} done={[isConnected, isConnected && isAccountDeployed, false, false]} />;
}
