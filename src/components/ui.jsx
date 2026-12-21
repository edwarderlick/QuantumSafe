import { usesWots } from '../utils/hybridValidator.js';
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWallet } from '../context/WalletContext';
import { guardAppPath, getNextSetupIndex, mustCreateFirst } from '../utils/walletGates';
import { LayoutGroup, motion } from 'framer-motion';
import { EASE, useTxStages } from '../motion';
import { QMS_FAUCET_URL, getChainConfig, getExplorerTxUrl } from '../contracts/addresses';
import { humanizeUserError, isCanceledByUser } from '../utils/userErrors';
import { formatBalance, parseBalanceNumber } from '../utils/format';
import { isAddress } from 'viem';
import { previousKeyUsedNote, shouldHideMigrateBanner, shouldResumeNextLegacySweep } from '../utils/pendingUserOp.js';
import { goToCreateAccountForm } from '../utils/navigation.js';
import ConfirmDialog from './ConfirmDialog';
import ActionTxModal from './ActionTxModal';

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
  chevron: 'M6 9l6 6 6-6',
  book: 'M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2V5zM6 3v16',
  chain: 'M9 8a4 4 0 0 0-4 4 4 4 0 0 0 4 4h2M15 8h2a4 4 0 0 1 4 4 4 4 0 0 1-4 4h-2M9 12h6',
  clock: 'M12 8v4l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  eye: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  eyeOff: 'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24M1 1l22 22',
};

const filled = {
  github:
    'M12 2C6.477 2 2 6.463 2 11.97c0 4.4 2.865 8.13 6.839 9.453.5.09.682-.216.682-.48 0-.237-.009-.866-.013-1.7-2.782.602-3.37-1.34-3.37-1.34-.454-1.156-1.11-1.463-1.11-1.463-.908-.62.069-.608.069-.608 1.003.07 1.53 1.03 1.53 1.03.892 1.529 2.341 1.087 2.91.832.091-.647.35-1.087.636-1.337-2.22-.252-4.555-1.11-4.555-4.943 0-1.091.39-1.984 1.03-2.682-.103-.253-.447-1.27.098-2.647 0 0 .84-.269 2.75 1.025A9.58 9.58 0 0 1 12 6.837a9.58 9.58 0 0 1 2.504.337c1.91-1.294 2.748-1.025 2.748-1.025.546 1.377.203 2.394.1 2.647.64.698 1.028 1.59 1.028 2.682 0 3.842-2.338 4.687-4.566 4.935.359.309.678.919.678 1.852 0 1.336-.012 2.415-.012 2.743 0 .267.18.577.688.48C19.138 20.093 22 16.367 22 11.97 22 6.463 17.523 2 12 2z',
  x: 'M13.712 10.432 20.48 2.5h-1.604l-5.873 6.888L8.32 2.5H3.5l7.095 10.434L3.5 21.5h1.604l6.204-7.278L15.68 21.5H20.5l-6.788-11.068Zm-2.197 2.577-.719-.993L5.68 3.73h2.46l4.614 6.378.719.993 6.007 8.301h-2.46l-4.505-6.393Z',
};

export function Icon({ name, size = 18, stroke = 2, className = '' }) {
  if (filled[name]) {
    return (
      <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d={filled[name]} />
      </svg>
    );
  }
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name] || paths.info} />
    </svg>
  );
}

export const BRAND_NAME = 'Quantum Safe';

/* Quantum Safe mark: octagon vault + core diamond, in the light theme palette */
export function LogoMark({ size = 30, className = '' }) {
  const uid = React.useId().replace(/:/g, '');
  const gid = 'qsg-' + uid;
  return (
    <svg className={'brand-mark ' + className} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <title>Quantum Safe</title>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff4fb8" />
          <stop offset="1" stopColor="#c9127f" />
        </linearGradient>
      </defs>
      <polygon points="22,6 42,6 58,22 58,42 42,58 22,58 6,42 6,22" fill="none" stroke={'url(#' + gid + ')'} strokeWidth="7" strokeLinejoin="round" />
      <polygon points="32,22 42,32 32,42 22,32" fill="#0b101b" />
      <line x1="40" y1="40" x2="54" y2="54" stroke={'url(#' + gid + ')'} strokeWidth="7" strokeLinecap="round" />
    </svg>
  );
}

export function BrandLockup({ size = 72, wordmark = BRAND_NAME }) {
  return (
    <span className="brand-lockup">
      <LogoMark size={size} />
      {wordmark ? <span className="brand-word">{wordmark}</span> : null}
    </span>
  );
}

export function detectInjectedWallet() {
  if (typeof window === 'undefined' || !window.ethereum) {
    return { id: 'metamask', name: 'MetaMask', detected: false };
  }
  const e = window.ethereum;
  if (e.isRabby) return { id: 'rabby', name: 'Rabby', detected: true };
  if (e.isBraveWallet) return { id: 'brave', name: 'Brave Wallet', detected: true };
  if (e.isCoinbaseWallet) return { id: 'coinbase', name: 'Coinbase Wallet', detected: true };
  if (e.isMetaMask) return { id: 'metamask', name: 'MetaMask', detected: true };
  return { id: 'browser', name: 'Browser wallet', detected: true };
}

const WALLET_ASSETS = {
  metamask: { src: '/wallets/metamask.png', label: 'MetaMask' },
  rabby: { src: '/wallets/rabby.png', label: 'Rabby' },
  walletconnect: { src: '/wallets/walletconnect.svg', label: 'WalletConnect' },
  coinbase: { src: '/wallets/coinbase.png', label: 'Coinbase Wallet' },
  brave: { src: '/wallets/brave.svg', label: 'Brave Wallet' },
  trust: { src: '/wallets/trust.svg', label: 'Trust Wallet' },
  rainbow: { src: '/wallets/rainbow.png', label: 'Rainbow' },
};

export function WalletLogo({ id = 'metamask', size = 32, className = '' }) {
  if (id === 'browser') {
    return (
      <svg className={'wallet-logo ' + className} style={{ width: size, height: size }} viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#0B101B" />
        <path fill="none" stroke="#FF7FCB" strokeWidth="1.8" d="M8 12h14a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3v-10z" />
        <path fill="none" stroke="#FF7FCB" strokeWidth="1.8" d="M8 12l2-3h10v3" />
        <circle cx="22" cy="18.5" r="1.3" fill="#FF7FCB" />
      </svg>
    );
  }
  const asset = WALLET_ASSETS[id] || WALLET_ASSETS.metamask;
  return (
    <span
      className={'wallet-logo' + (className ? ' ' + className : '')}
      data-wallet={id}
      title={asset.label}
      style={{ width: size, height: size }}
    >
      <img src={asset.src} alt="" width={size} height={size} draggable="false" decoding="async" />
    </span>
  );
}

export function WalletLogoRow({ size = 24 }) {
  return (
    <span className="wallet-logo-row" aria-hidden="true">
      {['metamask', 'rabby', 'walletconnect', 'coinbase', 'brave', 'trust', 'rainbow'].map((wid) => (
        <WalletLogo key={wid} id={wid} size={size} />
      ))}
    </span>
  );
}

export function ChainLogo({ chainId, size = 20, className = '' }) {
  const cfg = getChainConfig(chainId);
  const src = cfg?.logo || '/chains/qms.png?v=2';
  return (
    <img
      className={'chain-logo' + (className ? ' ' + className : '')}
      src={src}
      alt=""
      width={size}
      height={size}
      draggable="false"
      decoding="async"
      style={{ width: size, height: size }}
      title={cfg?.name}
    />
  );
}

export function LiveNet({ label, extra }) {
  const { chainConfig } = useWallet();
  const text = label || chainConfig?.name || 'QMS Testnet';
  const extraText = extra === null ? null : extra !== undefined ? extra : `(${chainConfig?.chainId ?? 19480})`;
  return (
    <span className="live-net">
      <ChainLogo chainId={chainConfig?.chainId} size={16} />
      <span className="live-dot" />
      {text}
      {extraText ? <span className="text-muted" style={{ fontWeight: 500 }}>{extraText}</span> : null}
    </span>
  );
}

export function FaucetLink({ className = 'link-btn', children }) {
  const { chainConfig } = useWallet();
  const href = chainConfig?.faucetUrl || QMS_FAUCET_URL;
  const label = children || `Get test ${chainConfig?.symbol || 'QMS'} ↗`;
  return (
    <a className={className} href={href} target="_blank" rel="noreferrer">
      {label}
    </a>
  );
}

/* Pill button. variant: primary | outline | secondary | dark | danger | success */
export function Button({ variant = 'primary', size, arrow = false, loading = false, block = false, children, className = '', icon, disabled, ...rest }) {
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
    <button type="button" className={cls} disabled={!!(loading || disabled)} {...rest}>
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
      initial={{ y: -6, scale: 0.99 }}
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

/** Shortened address with a copy button. */
export function AddressCopy({ value, chars = 6, tail = 4, className = '' }) {
  if (!value) return <span className="text-muted">—</span>;
  return (
    <span className={'addr-copy ' + className}>
      <span className="mono" title={value}>{shortHash(value, chars, tail)}</span>
      <CopyButton value={value} />
    </span>
  );
}

export { formatBalance };

export function actionBusyLabel(stage) {
  if (stage <= 0) return 'Signing…';
  if (stage === 1) return 'Sending…';
  return 'Confirming…';
}

/** Short human message plus a details toggle for the raw error. */
export function ErrorDetails({ error, children }) {
  const info = error ? humanizeUserError(error) : null;
  const raw = info?.raw || '';
  return (
    <div className="error-human">
      {children || (
        <>
          {info?.message ? <p className="mt-0 mb-0">{info.message}</p> : null}
          {info?.next && info.next !== info.message ? <p className="text-sm mt-8 mb-0">{info.next}</p> : null}
        </>
      )}
      {raw && raw !== info?.message && raw !== info?.next ? (
        <details className="error-details">
          <summary>Details</summary>
          <pre>{raw}</pre>
        </details>
      ) : null}
    </div>
  );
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
  const groupId = 'setup-stepper-' + (steps[current - 1]?.path || String(current));
  return (
    <div className="stepper-wrap">
      <LayoutGroup id={groupId}>
      <div className="stepper" aria-label="Setup progress">
        {steps.map((s, i) => {
          const n = i + 1;
          const isDone = done[i] !== undefined ? done[i] : n < current;
          const state = n === current ? 'current' : isDone ? 'done' : '';
          const inner = (
            <>
              <span className="step-num">{state === 'done' ? <Icon name="check" size={14} stroke={3} /> : n}</span>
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
              {n === current ? (
                <motion.span
                  className="stepper-bar"
                  layoutId={'setup-step-bar-' + groupId}
                  transition={{ duration: 0.32, ease: EASE }}
                />
              ) : null}
            </div>
          );
        })}
      </div>
      </LayoutGroup>
    </div>
  );
}

export const SETUP_STEPS = [
  { label: 'Connect', path: '/connect-wallet' },
  { label: 'Create account', path: '/create-account' },
  { label: 'Turn on Winternitz OTS', path: '/validator-switch' },
  { label: 'Send', path: '/send-transfer' },
];

/* Stepper that marks finished steps from wallet state and highlights the next one. */
export function SetupStepper({ current, onGo }) {
  const {
    isConnected,
    isAccountDeployed,
    isV2Account,
    activeValidator,
    needsMigration,
    isFactoryAccountDeployed,
  } = useWallet();
  const next = getNextSetupIndex({
    isConnected,
    isAccountDeployed,
    isV2Account,
    activeValidator,
    needsMigration,
    isFactoryAccountDeployed,
  });
  const go = (path) => {
    onGo?.(guardAppPath(path, {
      isConnected,
      isAccountDeployed,
      isV2Account,
      needsMigration,
      isFactoryAccountDeployed,
    }));
  };
  const createDone = isConnected && !mustCreateFirst({ isAccountDeployed, isV2Account, needsMigration, isFactoryAccountDeployed });
  return (
    <Stepper
      current={current || next}
      steps={SETUP_STEPS}
      onGo={go}
      done={[
        isConnected,
        createDone,
        createDone && usesWots(activeValidator),
        false,
      ]}
    />
  );
}

export function WotsBurnNote({ showMessages = false }) {
  const { locallyBurnedLeaves, messageSpentLeaves = 0, signaturesLeft, activeValidator, wotsLedgerDamaged } = useWallet();
  if (wotsLedgerDamaged) {
    return (
      <div style={{ marginBottom: 16 }} id="wots-ledger-damaged">
        <Alert tone="error" title="The local one-time-key log is damaged; signing is paused">
          Refresh and try again. Do not clear this site's data, because that removes the used-key log.
        </Alert>
      </div>
    );
  }
  if (!usesWots(activeValidator) || !locallyBurnedLeaves) return null;
  const messages = Number(messageSpentLeaves) || 0;
  const n = Math.max(0, (Number(locallyBurnedLeaves) || 0) - messages);
  if (!showMessages && n === 0) return null;
  const title =
    n === 1
      ? 'One signature was used on a send that did not go through'
      : n + ' signatures were used on sends that did not go through';
  return (
    <div className="stack-sm" style={{ marginBottom: 16 }} id="wots-burn-note">
      {showMessages && messages > 0 && <Alert tone="info" title={`${messages} signature${messages === 1 ? ' was' : 's were'} used for off-chain message signing`}>
        These one-time keys stay spent locally. View verification leaves the on-chain leaf count unchanged. {signaturesLeft} signatures remain in this batch.
      </Alert>}
      {n > 0 && <Alert tone="warn" title={title}>
        Each Winternitz OTS key can sign only once, even if you canceled in the wallet or the transaction failed.
        {signaturesLeft} signatures remain in the current batch.
      </Alert>}
    </div>
  );
}

export function WotsRotationPrompt({ loading, onReseed }) {
  const {
    activeValidator,
    signaturesLeft,
    locallyBurnedLeaves,
    messageSpentLeaves = 0,
    keyBatch,
    isLastKeyReserved,
    wotsLedgerDamaged,
  } = useWallet();
  if (!usesWots(activeValidator)) return null;
  if (wotsLedgerDamaged) return null;
  const left = Number(signaturesLeft) || 0;
  const burned = Math.max(0, (Number(locallyBurnedLeaves) || 0) - (Number(messageSpentLeaves) || 0));
  if (left === 0) {
    return (
      <div style={{ marginBottom: 16 }} id="wots-rotation-prompt">
        <Alert tone="warn" title="No clean key is left on this device">
          Every one-time key in this batch is used here, including canceled attempts. Signing is paused until you restore a backup with unused keys, or this account is recovered another way.
        </Alert>
      </div>
    );
  }
  if (left > 2) return null;
  const last = left === 1 || isLastKeyReserved;
  return (
    <div style={{ marginBottom: 16 }} id="wots-rotation-prompt">
      <Alert
        tone="warn"
        title={last ? 'This last key is saved for a new batch' : 'Start a new key batch soon'}
      >
        {last
          ? 'A batch has 16 one-time keys. The last unused key can only install a new batch, so a send cannot spend it and lock the account. Start a new key batch now.'
          : `Only ${left} keys left in batch #${keyBatch}. Start a new batch before a send spends the last key.`}
        {burned
          ? ` This count includes ${burned} canceled attempt${burned === 1 ? '' : 's'} on this device.`
          : ''}
        {onReseed && (
          <div className="mt-8">
            <Button
              size="sm"
              variant="dark"
              id="wots-start-new-batch-btn"
              loading={!!loading}
              disabled={!!loading}
              onClick={onReseed}
            >
              {loading ? 'Signing…' : 'Start new key batch'}
            </Button>
          </div>
        )}
      </Alert>
    </div>
  );
}

export function FundsWaitingBanner() {
  const { waitingFunds, isAccountDeployed, needsMigration, nativeSymbol, chainConfig } = useWallet();
  const symbol = nativeSymbol || chainConfig.symbol;
  if (isAccountDeployed || needsMigration || !waitingFunds?.address) return null;
  return (
    <div style={{ marginBottom: 20 }} id="funds-waiting-banner">
      <Alert tone="pink" title="Your funds are waiting here, create your account to use them">
        {waitingFunds.amount || formatBalance(0, symbol)} is already at this address.
        Create the account to start sending it.
        <div className="mt-8">
          <AddressCopy value={waitingFunds.address} />
        </div>
      </Alert>
    </div>
  );
}

/** Blocks a page that needs a connected wallet, a supported chain, and (optionally) a live smart account. */
export function ActionReadyBanner({ needAccount = true }) {
  const navigate = useNavigate();
  const { isConnected, isCorrectChain, isAccountDeployed, isV2Account, needsMigration, isFactoryAccountDeployed, openModal, switchToQms, switchToChain } = useWallet();
  const mustCreate = mustCreateFirst({ isAccountDeployed, isV2Account, needsMigration, isFactoryAccountDeployed });

  if (!isConnected) {
    return (
      <div style={{ marginBottom: 20 }}>
        <Alert tone="pink" icon="wallet" title="Connect your wallet">
          Connect first. Then create the smart account before sending or switching validators.
          <div className="mt-8">
            <Button size="sm" onClick={openModal}>Connect wallet</Button>
          </div>
        </Alert>
      </div>
    );
  }

  if (!isCorrectChain) {
    return (
      <div style={{ marginBottom: 20 }}>
        <Alert tone="warn" title="Wrong network">
          Quantum Safe is currently live on QMS Testnet (19480). Base Sepolia and Arbitrum Sepolia are coming soon. Switch before any transaction.
          <div className="row-wrap mt-8">
            <Button size="sm" onClick={switchToQms}>Switch to QMS Testnet</Button>
          </div>
        </Alert>
      </div>
    );
  }

  if (needAccount && mustCreate) {
    return (
      <div style={{ marginBottom: 20 }}>
        <Alert tone="warn" title="Create the smart account first">
          There is no live ERC-4337 account on this chain yet. Deploy it, then deposit, send, or switch validators.
          <div className="mt-8">
            <Button size="sm" arrow onClick={() => navigate('/create-account')}>Create smart account</Button>
          </div>
        </Alert>
      </div>
    );
  }

  return null;
}

/** Old accounts bake in the previous EntryPoint and stay unsafe after a redeploy. */
export function MigrateAccountBanner({ hideIfNothingToMove = false }) {
  const navigate = useNavigate();
  const {
    needsMigration,
    smartAccountAddress,
    factoryPredictedAddress,
    legacyAccountAddress,
    legacyAccounts,
    nativeSymbol,
    chainConfig,
    rescueLegacyFundsAction,
    isActionLoading,
    smartAccountBalance,
    legacyAccountBalance,
    legacyMoved,
    legacyDustOnly,
    legacyWotsSeedMissing,
    restoreWotsKeyAction,
    startOverLocalAccountAction,
    newAccountCreated,
    activeChainId,
    address,
    accountSalt,
    isAccountStateLoading,
  } = useWallet();
  const symbol = nativeSymbol || chainConfig.symbol;
  const predicted = factoryPredictedAddress || '';
  const oldAddr = legacyAccountAddress || smartAccountAddress;
  const [dest, setDest] = useState('');
  const [destEdited, setDestEdited] = useState(false);
  const [phase, setPhase] = useState('edit');
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [lastMovedNote, setLastMovedNote] = useState('');
  const [startOverConfirmOpen, setStartOverConfirmOpen] = useState(false);
  const [rescueModal, setRescueModal] = useState({ open: false, status: 'pending', result: null, error: null, dest: '' });
  const moveStage = useTxStages(moving, 3, [1200, 2800]);

  useEffect(() => {
    setDest(predicted || '');
    setDestEdited(false);
    setError(null);
    setSuccess(null);
    setLastMovedNote('');
    setPhase('edit');
  }, [predicted, activeChainId, address]);

  useEffect(() => {
    if (!shouldResumeNextLegacySweep({
      phase,
      remainingLegacyCount: Array.isArray(legacyAccounts) ? legacyAccounts.length : 0,
      nextLegacyAddress: legacyAccountAddress,
    })) {
      return;
    }
    setLastMovedNote('The previous old account moved. Sweep the next leftover account.');
    setError(null);
    setPhase('edit');
  }, [phase, legacyAccounts, legacyAccountAddress]);

  const saltLabel = `salt ${accountSalt != null ? accountSalt.toString() : '0'}`;
  const hasOldBalanceReading = legacyAccountBalance != null && legacyAccountBalance !== '';
  const displayedOld = parseBalanceNumber(legacyAccountBalance);
  const displayedEmpty = hasOldBalanceReading && displayedOld === 0;
  const settled = !!legacyDustOnly || displayedEmpty;
  const hasFundsToMove = !settled && needsMigration && !!legacyAccountAddress;
  const explorerTx = success?.txHash || legacyMoved?.txHash;
  const movedAmt = success?.amountQms || legacyMoved?.amount;

  const hidden = shouldHideMigrateBanner({
    isAccountStateLoading,
    phase,
    newAccountCreated,
    settled,
    hideIfNothingToMove,
    hasFundsToMove,
    needsMigration,
  });

  const rescueModalEl = (
    <>
      <ConfirmDialog
        id="migrate-start-over-dialog"
        open={startOverConfirmOpen}
        tone="danger"
        title="Hide leftover old accounts?"
        summary="This hides leftover old Quantum Safe accounts in this browser so you can continue with your new account."
        steps={[
          'The old account banner will stop appearing in this browser.',
          'On-chain funds on the old address stay there untouched.',
          'Nothing is deleted from MetaMask, and you can show hidden old accounts again in Settings.',
        ]}
        confirmLabel="Hide old accounts"
        cancelLabel="Keep showing"
        confirmVariant="danger"
        onConfirm={() => {
          setStartOverConfirmOpen(false);
          setError(null);
          startOverLocalAccountAction();
          navigate('/dashboard');
        }}
        onCancel={() => setStartOverConfirmOpen(false)}
      />
      <ActionTxModal
        id="rescue-legacy-tx-modal"
        open={rescueModal.open}
        status={rescueModal.status}
        steps={[
          { label: 'Preparing sweep from old account', sub: 'Building the legacy EntryPoint UserOp' },
          { label: 'Confirm transaction in your wallet', sub: 'Approve moving funds out of the retired account' },
          { label: `Confirming on ${chainConfig.shortName}`, sub: 'Waiting for the funds to arrive' },
        ]}
        stage={moveStage}
        pendingTitle={moveStage === 0 ? 'Preparing sweep…' : moveStage === 1 ? 'Check your wallet to approve' : `Confirming on ${chainConfig.shortName}…`}
        pendingNote={`Moving remaining ${symbol} from the retired account.`}
        walletCue="Check your wallet popup to approve moving funds out of the retired account."
        error={rescueModal.error}
        onClose={() => setRescueModal({ open: false, status: 'pending', result: null, error: null, dest: '' })}
        successTitle="Funds moved!"
        successSubtitle={`Swept ${rescueModal.result?.amountQms ? formatBalance(rescueModal.result.amountQms, symbol) : symbol} from the retired account.`}
        rows={[
          ...(rescueModal.result?.amountQms ? [{ label: 'Amount moved', value: formatBalance(rescueModal.result.amountQms, symbol) }] : []),
          ...(rescueModal.dest ? [{ label: 'Destination', address: rescueModal.dest }] : []),
          { label: 'Network', value: chainConfig.name },
        ]}
        note={previousKeyUsedNote(rescueModal.result)}
        txHash={rescueModal.result?.txHash || ''}
        userOpHash={rescueModal.result?.userOpHash || ''}
      />
    </>
  );

  if (hidden) {
    return rescueModal.open || startOverConfirmOpen ? rescueModalEl : null;
  }

  const busy = moving || isActionLoading;
  const destTrim = dest.trim();
  const destValid = destTrim ? isAddress(destTrim, { strict: false }) : false;
  const destNorm = destTrim.toLowerCase();
  const predictedNorm = (predicted || '').toLowerCase();
  const isCustom = destEdited && destNorm && predictedNorm && destNorm !== predictedNorm;

  const handleMove = async () => {
    setError(null);
    setMoving(true);
    setRescueModal({ open: true, status: 'pending', result: null, error: null, dest: destTrim });
    try {
      const result = await rescueLegacyFundsAction(destTrim, { allowCustomDestination: isCustom });
      setSuccess(result);
      setRescueModal({ open: true, status: 'success', result, error: null, dest: destTrim });
      if (shouldResumeNextLegacySweep({
        phase: 'success',
        remainingLegacyCount: Number(result?.remainingLegacyCount) || 0,
        nextLegacyAddress: result?.nextLegacyAddress || '',
      })) {
        setLastMovedNote('The previous old account moved. Sweep the next leftover account.');
        setPhase('edit');
      } else {
        setLastMovedNote('');
        setPhase('success');
      }
    } catch (err) {
      if (isCanceledByUser(err)) {
        setRescueModal({ open: false, status: 'pending', result: null, error: null, dest: '' });
        setPhase('edit');
        return;
      }
      setError(err);
      setRescueModal({ open: true, status: 'error', result: null, error: err, dest: destTrim });
      setPhase('edit');
    } finally {
      setMoving(false);
    }
  };

  if (phase === 'success' || (settled && !hasFundsToMove)) {
    const usedKeyNote = previousKeyUsedNote(success);
    const greenTitle = legacyMoved || success
      ? 'Funds moved from old account ✓'
      : 'Nothing left to move on the old account';
    return (
      <div style={{ marginBottom: 20 }} id="migrate-account-banner" className="migrate-note">
        <Alert tone="success" title={greenTitle}>
          {movedAmt ? (
            <span>
              {formatBalance(movedAmt, symbol)} left the old account.
            </span>
          ) : (
            <span>Leftover on the old account is only a gas buffer (dust).</span>
          )}
          {usedKeyNote ? <div className="text-sm mt-8">{usedKeyNote}</div> : null}
          {explorerTx ? (
            <div className="text-sm mt-8">
              <a
                href={getExplorerTxUrl(explorerTx, chainConfig.chainId)}
                target="_blank"
                rel="noreferrer"
              >
                View on {chainConfig.explorerName} ↗
              </a>
            </div>
          ) : null}
          {!newAccountCreated ? (
            <div className="migrate-actions">
              <Button size="sm" arrow onClick={() => goToCreateAccountForm(navigate)}>Move funds to new account</Button>
            </div>
          ) : null}
        </Alert>
        {rescueModalEl}
      </div>
    );
  }

  if (phase === 'confirm') {
    return (
      <div style={{ marginBottom: 20 }} id="migrate-account-banner">
        <Alert tone="warn" title="Confirm destination">
          Review the full destination before this send. Funds leave the old account and cannot be pulled back from a wrong address.
          <div className="migrate-confirm">
            <div className="text-sm">From (old account)</div>
            <div className="mono migrate-addr">{oldAddr}</div>
            <div className="text-sm mt-8">To</div>
            <div className="mono migrate-addr" id="migrate-confirm-dest">{destTrim}</div>
            {isCustom ? (
              <div className="text-sm mt-8">
                This is not the factory ECDSA address
                {' '}
                <span className="mono migrate-addr">{predicted}</span>
                . You typed this destination.
              </div>
            ) : (
              <div className="text-sm mt-8">
                This is the new factory ECDSA account ({saltLabel}) for your connected wallet.
              </div>
            )}
          </div>
          {error ? (
            <div className="mt-8">
              <Alert tone="error" title={humanizeUserError(error).title}>
                <ErrorDetails error={error} />
              </Alert>
            </div>
          ) : null}
          <div className="migrate-actions">
            <Button size="sm" onClick={handleMove} loading={busy} disabled={busy || !destValid}>
              {busy ? actionBusyLabel(moveStage) : 'Confirm move'}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setPhase('edit')} disabled={busy}>
              Back
            </Button>
          </div>
        </Alert>
        {rescueModalEl}
      </div>
    );
  }

  return (
    <div style={{ marginBottom: 20 }} id="migrate-account-banner">
      <Alert tone="warn" title="Move funds to a new account">
        This smart account was created with a previous generation of Quantum Safe contracts (a retired EntryPoint).
        Move remaining {symbol} to your new account on the current factory. This send uses the old EntryPoint
        and pays gas from the old account (no paymaster).
        {Array.isArray(legacyAccounts) && legacyAccounts.length > 1 ? (
          <div className="text-sm mt-8">
            {legacyAccounts.length} retired accounts still hold funds. They are swept one at a time.
          </div>
        ) : null}
        {lastMovedNote ? (
          <div className="text-sm mt-8">{lastMovedNote}</div>
        ) : null}
        {legacyMoved && !settled ? (
          <div className="text-sm mt-8">New funds arrived on the old account.</div>
        ) : null}
        {oldAddr ? (
          <div className="text-sm mt-8">Old account: <AddressCopy value={oldAddr} /></div>
        ) : null}
        {(legacyAccountBalance || smartAccountBalance) &&
        (!legacyAccountAddress ||
          legacyAccountAddress.toLowerCase() === smartAccountAddress?.toLowerCase()) ? (
          <div className="text-sm mt-8">Balance: {legacyAccountBalance || smartAccountBalance}</div>
        ) : legacyAccountBalance ? (
          <div className="text-sm mt-8">Old balance: {legacyAccountBalance}</div>
        ) : null}
        {predicted ? (
          <div className="text-sm mt-8">
            New account (factory ECDSA, {saltLabel}): <AddressCopy value={predicted} />
          </div>
        ) : null}
        <div className="field migrate-dest">
          <label className="field-label" htmlFor="migrate-dest-input">Destination</label>
          <input
            id="migrate-dest-input"
            className={'input mono ' + (destTrim && !destValid ? 'bad' : destValid ? 'ok' : '')}
            value={dest}
            disabled={busy}
            autoComplete="off"
            spellCheck={false}
            placeholder="0x… new account or another address"
            onChange={(e) => {
              setDestEdited(true);
              setDest(e.target.value.trim());
            }}
          />
          <span className="field-help">
            Defaults to the factory ECDSA address for this wallet ({saltLabel}). Paste a different address only if you mean to.
          </span>
        </div>
        {legacyWotsSeedMissing ? (
          <div className="mt-8">
            <p className="mt-0 mb-0">
              This leftover {legacyAccountBalance || symbol} sits on the old account. That account signs with
              Winternitz OTS. This browser does not have that key, so those funds stay there. Your new account
              still works.
            </p>
            {error ? (
              <p className="text-sm mt-8 mb-0">
                {humanizeUserError(error).title}. {humanizeUserError(error).message}
              </p>
            ) : null}
            <div className="migrate-actions">
              <Button
                size="sm"
                onClick={() => setStartOverConfirmOpen(true)}
                disabled={busy}
              >
                Start over
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={async () => {
                  setError(null);
                  try {
                    await restoreWotsKeyAction();
                  } catch (err) {
                    if (!isCanceledByUser(err)) setError(err);
                  }
                }}
                disabled={busy}
              >
                Restore backup
              </Button>
            </div>
          </div>
        ) : (
          <>
            {error ? (
              <div className="mt-8">
                <Alert tone="error" title={humanizeUserError(error).title}>
                  <ErrorDetails error={error} />
                </Alert>
              </div>
            ) : null}
            <div className="migrate-actions">
              <Button
                size="sm"
                onClick={() => { setError(null); setPhase('confirm'); }}
                disabled={busy || !destValid}
              >
                Move all funds
              </Button>
              <Button size="sm" variant="secondary" arrow onClick={() => goToCreateAccountForm(navigate)} disabled={busy}>
                {newAccountCreated ? 'Open new account' : 'Move funds to new account'}
              </Button>
            </div>
          </>
        )}
      </Alert>
      {rescueModalEl}
    </div>
  );
}
