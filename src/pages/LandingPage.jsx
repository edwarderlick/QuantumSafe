import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { motion, useInView, useScroll, useTransform, useSpring, AnimatePresence } from 'framer-motion';
import Layout from '../components/Layout';
import { Button, Icon, Badge, WalletLogoRow, LiveNet, FaucetLink } from '../components/ui';
import { useWallet, GAS_ESTIMATES } from '../context/WalletContext';
import { AnimatedNumber, EASE, Reveal, WordReveal, Skeleton } from '../motion';
import { EdgeField, PointerGlow } from '../components/Atmosphere';
import { goToWalletApp } from '../utils/navigation';

const QuantumHero = lazy(() => import('../three/QuantumHero'));

function QuantumHeroFallback() {
  return (
    <div className="qh-fallback" aria-hidden="true">
      <div className="orb" />
    </div>
  );
}

/* ---------- live telemetry (same RPC request as before, every 10s) ---------- */
function useTelemetry() {
  const [telemetry, setTelemetry] = useState({ block: null, latency: null, online: null });
  useEffect(() => {
    let alive = true;
    const updateRealTelemetry = async () => {
      if (document.hidden) return;
      try {
        const t0 = performance.now();
        const res = await fetch('https://rpc.testnet.qms.finance', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }),
        });
        const t1 = performance.now();
        const latencyMs = Math.round(t1 - t0);
        const data = await res.json();
        const blockNum = parseInt(data?.result || '0x0', 16);
        if (alive) setTelemetry({ block: blockNum > 0 ? blockNum : null, latency: latencyMs, online: true });
      } catch {
        if (alive) setTelemetry((t) => ({ ...t, online: false }));
      }
    };
    updateRealTelemetry();
    const telemetryInterval = setInterval(updateRealTelemetry, 10000);
    const onVis = () => {
      if (!document.hidden) updateRealTelemetry();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      alive = false;
      clearInterval(telemetryInterval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);
  return telemetry;
}

/* ---------- hero ---------- */
function FloatChip({ style, delay = 0, icon, k, v, keep, className = '' }) {
  return (
    <div
      className={'float-chip' + (keep ? ' keep' : '') + (className ? ' ' + className : '')}
      style={{ ...style, animationDelay: `${delay}s` }}
    >
      <span className="float-chip-bob" style={{ animationDelay: `${delay + 0.7}s` }}>
        <span className="icon-tile"><Icon name={icon} size={16} /></span>
        <span>
          <span className="k">{k}</span>
          {v}
        </span>
      </span>
    </div>
  );
}

const HeroVisual = React.memo(function HeroVisual() {
  const [show3d, setShow3d] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const id = 'requestIdleCallback' in window ? window.requestIdleCallback(() => setShow3d(true), { timeout: 900 }) : setTimeout(() => setShow3d(true), 400);
    return () => ('cancelIdleCallback' in window ? window.cancelIdleCallback(id) : clearTimeout(id));
  }, []);

  return (
    <motion.div className="hero2-visual" initial={{ scale: 0.98 }} animate={{ scale: 1 }} transition={{ duration: 0.8, ease: EASE }}>
      <div className="qh-clip">
        <AnimatePresence>
          {!ready && (
            <motion.div className="qh-fallback" exit={{ opacity: 0, scale: 0.9 }} transition={{ duration: 0.6 }}>
              <div className="orb" />
            </motion.div>
          )}
        </AnimatePresence>
        {show3d && (
          <Suspense fallback={<QuantumHeroFallback />}>
            <motion.div style={{ position: 'absolute', inset: 0 }} initial={{ opacity: 0 }} animate={{ opacity: ready ? 1 : 0 }} transition={{ duration: 1 }}>
              <QuantumHero onReady={() => setReady(true)} />
            </motion.div>
          </Suspense>
        )}
      </div>
      <div className="float-layer">
        <FloatChip style={{ top: '8%', left: '10%' }} delay={0.9} icon="shield" k="Signature" v="Winternitz OTS verified" keep />
        <FloatChip style={{ bottom: '16%', left: '12%' }} delay={1.2} icon="key" k="One-time keys" v="64 per v3 batch" />
        <FloatChip style={{ top: '12%', right: '8%' }} delay={1.05} icon="bolt" k="Gas" v="Allowlisted or self-paid" />
        <FloatChip style={{ bottom: '10%', right: '10%' }} delay={1.4} icon="lock" k="Address" v="Same forever" className="wide-only" />
        <FloatChip style={{ top: '46%', left: '14%' }} delay={1.55} icon="swap" k="Switch" v="ECDSA ↔ Winternitz OTS" className="wide-only" />
      </div>
    </motion.div>
  );
});

function Hero({ telemetry }) {
  const { isConnected } = useWallet();
  const heroRef = useRef(null);

  useEffect(() => {
    const el = heroRef.current;
    if (!el) return undefined;
    const io = new IntersectionObserver(([entry]) => {
      el.classList.toggle('hero-off', !entry.isIntersecting);
    }, { rootMargin: '40px', threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <section className="hero2" ref={heroRef}>
      <div className="grid-bg" />
      <div className="glow-blob b1" />
      <div className="glow-blob b2" />
      <div className="glow-blob b3" />
      <PointerGlow />
      <EdgeField />
      <div className="container container-wide">
        <div className="hero2-grid">
          <div className="hero2-copy">
            <motion.div initial={{ y: 8 }} animate={{ y: 0 }} transition={{ duration: 0.5, ease: EASE }}>
              <span className="live-pill" id="telemetry-ticker-stream">
                <span className={telemetry.online === false ? 'dot red' : 'live-dot'} />
                {telemetry.online === false ? (
                  <span>QMS Testnet · 19480</span>
                ) : (
                  <span>QMS Testnet live</span>
                )}
              </span>
            </motion.div>

            <h1 className="display" style={{ marginTop: 28 }}>
              <span className="display-line">
                <WordReveal text="Keep the wallet." delay={0.1} />
              </span>
              <span className="text-pink display-accent">
                <WordReveal text="Change the math." delay={0.32} />
              </span>
            </h1>
            <motion.p className="lead" style={{ marginTop: 24 }} initial={{ y: 10 }} animate={{ y: 0 }} transition={{ duration: 0.6, ease: EASE, delay: 0.08 }}>
              Connect your wallet, create your QuantumSafe account, add funds, then send or swap on QMS Testnet. Base Sepolia and Arbitrum Sepolia are coming soon.
            </motion.p>

            <motion.div className="hero2-actions" initial={{ y: 10 }} animate={{ y: 0 }} transition={{ duration: 0.5, ease: EASE, delay: 0.04 }}>
              <Button size="lg" arrow onClick={() => goToWalletApp('/create-account')}>
                Create account
              </Button>
              {isConnected ? (
                <Button size="lg" variant="outline" arrow onClick={() => goToWalletApp('/dashboard')}>
                  Open dashboard
                </Button>
              ) : (
                <Button size="lg" variant="outline" arrow id="heroConnectBtn" onClick={() => goToWalletApp('/connect-wallet')}>
                  Connect wallet
                </Button>
              )}
            </motion.div>
            <motion.div className="hero-wallets" initial={{ y: 8 }} animate={{ y: 0 }} transition={{ duration: 0.5, ease: EASE, delay: 0.08 }}>
              <WalletLogoRow size={28} />
              <span className="text-muted">MetaMask, Rabby, WalletConnect, Coinbase, Brave, Trust, Rainbow</span>
            </motion.div>

            <motion.div className="stat-chips" initial={{ y: 10 }} animate={{ y: 0 }} transition={{ duration: 0.5, ease: EASE, delay: 0.1 }}>
              <div className="stat-chip">
                <span className="v">
                  {telemetry.block ? (
                    <strong id="hero-peers-val" style={{ fontWeight: 500 }}>
                      #<AnimatedNumber value={telemetry.block} duration={1.6} startOnView={false} />
                    </strong>
                  ) : (
                    <Skeleton w={96} h={24} />
                  )}
                </span>
                <span className="k"><span className="dot pulse" style={{ width: 6, height: 6, marginRight: 6 }} />Live block</span>
              </div>
              <div className="stat-chip">
                <span className="v">
                  {telemetry.latency != null ? (
                    <span id="hero-latency-val">
                      <AnimatedNumber value={telemetry.latency} suffix=" ms" startOnView={false} />
                    </span>
                  ) : (
                    <Skeleton w={70} h={24} />
                  )}
                </span>
                <span className="k">RPC latency</span>
              </div>
              <div className="stat-chip">
                <span className="v">19480</span>
                <span className="k">QMS chain ID</span>
              </div>
            </motion.div>
          </div>

          <HeroVisual />
        </div>
        <motion.div className="scroll-cue" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.4, duration: 0.8 }}>
          <span className="mouse" /> Scroll to see how it works
        </motion.div>
      </div>
    </section>
  );
}

/* ---------- marquee ---------- */
const TAGS = ['Quantum-ready protection', 'One-time signing keys', 'Your wallet, upgraded', 'QMS Testnet', 'Base Sepolia (soon)', 'Arbitrum Sepolia (soon)', 'Three security choices', 'Encrypted backups', 'Spending limits', 'Single & batch sends'];
function Marquee() {
  const row = (rev) => (
    <div className={'marquee-row' + (rev ? ' rev' : '')} aria-hidden={rev ? 'true' : undefined}>
      {[...TAGS, ...TAGS].map((t, i) => (
        <span className={'mq-pill' + ((i + (rev ? 1 : 0)) % 4 === 0 ? ' alt' : '')} key={i}>
          <span className="dot" /> {t}
        </span>
      ))}
    </div>
  );
  return (
    <section style={{ padding: '18px 0 8px' }}>
      <div className="marquee">{row(false)}</div>
      <div className="marquee">{row(true)}</div>
    </section>
  );
}

/* ---------- classic key breaks vs quantum-safe holds ---------- */
function AttackDemo() {
  const ref = useRef(null);
  const inView = useInView(ref, { amount: 0.35 });
  const [phase, setPhase] = useState(0);
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (!inView) return undefined;
    let timers = [];
    let stopped = false;
    const cycle = () => {
      if (stopped || document.hidden) return;
      setPhase(0);
      timers.push(setTimeout(() => setPhase(1), 700));
      timers.push(setTimeout(() => setPhase(2), 1800));
      timers.push(setTimeout(() => setPhase(3), 2400));
      timers.push(setTimeout(cycle, 6200));
    };
    const onVis = () => {
      if (document.hidden) {
        timers.forEach(clearTimeout);
        timers = [];
        return;
      }
      cycle();
    };
    cycle();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      stopped = true;
      timers.forEach(clearTimeout);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [inView, run]);

  const hit = phase >= 2;
  return (
    <section className="section attack band band-gold" id="quantum" ref={ref}>
      <div className="container container-wide">
        <Reveal className="section-head split-head">
          <div>
            <div className="eyebrow">Shor, in public</div>
            <h2 className="mt-8">ECDSA has a curve. That’s the hole.</h2>
          </div>
          <p>
            Put an ECDSA public key on-chain and a large enough quantum computer can recover the private key. Winternitz OTS never puts a curve on-chain. It puts a hash.
          </p>
        </Reveal>

        <Reveal>
          <div className="attack-source">
            <div className="qpu-stage">
              <motion.div
                className={'qpu-rig ' + (phase === 1 ? 'charging' : hit ? 'fired' : '')}
                animate={phase === 1 ? { rotate: [0, 8, -8, 0] } : { rotate: 0 }}
                transition={{ duration: 1.2, repeat: phase === 1 ? Infinity : 0 }}
              >
                <span className="qpu-ring r-a" />
                <span className="qpu-ring r-b" />
                <span className="qpu-ring r-c" />
                <span className="qpu-orbit o1"><i /></span>
                <span className="qpu-orbit o2"><i /></span>
                <span className="qpu-core" />
                {phase === 2 && (
                  <span className="qpu-sparks">
                    {[
                      ['-40px', '-50px'],
                      ['50px', '-30px'],
                      ['-55px', '20px'],
                      ['48px', '36px'],
                      ['0px', '-60px'],
                      ['20px', '50px'],
                    ].map(([x, y], i) => (
                      <span key={i} style={{ '--sx': x, '--sy': y, left: '50%', top: '50%', animationDelay: i * 0.04 + 's' }} />
                    ))}
                  </span>
                )}
              </motion.div>
              <span className="qpu-label"><span className="dot pulse" style={{ background: '#ff7fcb' }} /> Quantum computer</span>
            </div>
          </div>
          <div className="beams">
            <svg viewBox="0 0 100 90" preserveAspectRatio="none">
              <defs>
                <filter id="beamGlow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="1.4" result="b" />
                  <feMerge>
                    <feMergeNode in="b" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>
              {['M50 0 C 50 40, 25 42, 25 90', 'M50 0 C 50 40, 75 42, 75 90'].map((d, i) => (
                <g key={i} filter="url(#beamGlow)">
                  <path d={d} stroke="#ececf1" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" />
                  <motion.path
                    d={d}
                    stroke={i === 0 ? '#d92d20' : '#e81899'}
                    strokeWidth="4"
                    fill="none"
                    vectorEffect="non-scaling-stroke"
                    strokeLinecap="round"
                    initial={{ pathLength: 0, opacity: 0 }}
                    animate={phase >= 1 && phase < 3 ? { pathLength: 1, opacity: 1 } : { pathLength: phase === 3 ? 1 : 0, opacity: phase === 3 ? 0 : 0 }}
                    transition={{ duration: phase >= 1 && phase < 3 ? 0.85 : 0.5, ease: EASE }}
                  />
                </g>
              ))}
            </svg>
          </div>
          <div className="attack-stage">
            {/* Classic */}
            <div className={'panel ' + (hit ? 'broken' : '')}>
              <AnimatePresence>{hit && <motion.div className="panel-flash red" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />}</AnimatePresence>
              <Badge>Classic wallet · ECDSA</Badge>
              <motion.div className="key-art" animate={phase === 2 ? { x: [0, -6, 6, -4, 4, 0] } : { x: 0 }} transition={{ duration: 0.45 }}>
                <svg viewBox="0 0 150 120">
                  <motion.g animate={hit ? { x: -16, y: -6, rotate: -18 } : { x: 0, y: 0, rotate: 0 }} transition={{ type: 'spring', stiffness: 160, damping: 12 }} style={{ originX: '45px', originY: '60px' }}>
                    <circle cx="45" cy="60" r="26" fill="none" stroke={hit ? '#d92d20' : '#0b101b'} strokeWidth="10" />
                    <rect x="68" y="54" width="14" height="12" fill={hit ? '#d92d20' : '#0b101b'} />
                  </motion.g>
                  <motion.g animate={hit ? { x: 14, y: 8, rotate: 14 } : { x: 0, y: 0, rotate: 0 }} transition={{ type: 'spring', stiffness: 160, damping: 12 }} style={{ originX: '100px', originY: '60px' }}>
                    <rect x="84" y="54" width="52" height="12" rx="2" fill={hit ? '#d92d20' : '#0b101b'} />
                    <rect x="112" y="66" width="8" height="16" fill={hit ? '#d92d20' : '#0b101b'} />
                    <rect x="126" y="66" width="8" height="22" fill={hit ? '#d92d20' : '#0b101b'} />
                  </motion.g>
                  <motion.path d="M82 40 L78 52 L86 58 L80 72 L84 84" stroke="#d92d20" strokeWidth="3" fill="none" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: hit ? 1 : 0, opacity: hit ? 1 : 0 }} transition={{ duration: 0.3 }} />
                </svg>
              </motion.div>
              <h3>Private key exposed</h3>
              <p className="text-muted mt-0">The public key on-chain is enough for a quantum computer to recover the private key.</p>
              <motion.span className="status-pill" style={{ background: hit ? 'var(--red-50)' : 'var(--surface-2)', color: hit ? 'var(--red)' : 'var(--body)' }} animate={hit ? { scale: [0.9, 1.08, 1] } : { scale: 1 }}>
                {hit ? '✕ Key recovered, funds at risk' : 'Waiting…'}
              </motion.span>
            </div>
            {/* Quantum Safe */}
            <div className={'panel ' + (hit ? 'safe' : '')}>
              <AnimatePresence>{hit && <motion.div className="panel-flash green" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />}</AnimatePresence>
              <Badge tone="pink">Quantum Safe · Winternitz OTS</Badge>
              <div className="key-art">
                {hit &&
                  [0, 1, 2].map((i) => (
                    <motion.span key={run + '-' + i + '-' + phase} className="ripple" initial={{ scale: 0.6, opacity: 0.9 }} animate={{ scale: 2.2, opacity: 0 }} transition={{ duration: 1.4, delay: i * 0.25, ease: EASE }} />
                  ))}
                <motion.svg viewBox="0 0 150 120" animate={phase === 2 ? { scale: [1, 0.92, 1.06, 1] } : { scale: 1 }} transition={{ duration: 0.6 }}>
                  <path d="M75 10 L115 25 V58 C115 82 98 101 75 108 C52 101 35 82 35 58 V25 Z" fill={hit ? '#e8f7ee' : '#fdeef7'} stroke={hit ? '#12a150' : '#e81899'} strokeWidth="6" strokeLinejoin="round" />
                  <motion.path d="M58 60 l12 12 l24 -26" fill="none" stroke="#12a150" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: phase >= 3 ? 1 : 0 }} transition={{ duration: 0.45, ease: EASE }} />
                  {phase < 3 && <circle cx="75" cy="58" r="9" fill="#e81899" />}
                </motion.svg>
              </div>
              <h3>The hash still checks</h3>
              <p className="text-muted mt-0">Winternitz OTS is keccak256 chains. There is no curve for Shor to solve.</p>
              <motion.span className="status-pill" style={{ background: hit ? 'var(--green-50)' : 'var(--surface-2)', color: hit ? 'var(--green)' : 'var(--body)' }} animate={phase >= 3 ? { scale: [0.9, 1.08, 1] } : { scale: 1 }}>
                {hit ? '✓ Still safe' : 'Waiting…'}
              </motion.span>
            </div>
          </div>
          <div className="center mt-16">
            <button type="button" className="link-btn" onClick={() => setRun((r) => r + 1)}>
              Replay the attack ↻
            </button>
            <p className="text-muted text-xs mt-8 mb-0">Illustration of the threat model, not a live attack.</p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ---------- Winternitz OTS hash chain ---------- */
function HashChain() {
  const nodes = [
    { t: 'Secret key', s: 'random seed', cls: 'start' },
    { t: 'hash', s: 'H(sk)' },
    { t: 'hash', s: 'H²(sk)' },
    { t: 'Signature', s: 'revealed point', cls: 'sig' },
    { t: 'hash', s: 'H¹⁴(sk)' },
    { t: 'Public key', s: 'H¹⁵(sk)', cls: 'end' },
  ];
  return (
    <section className="section band band-violet" id="wots">
      <div className="container container-wide">
        <Reveal className="section-head split-head">
          <div>
            <div className="eyebrow">One-way</div>
            <h2 className="mt-8">You can hash forward. Nobody hashes back.</h2>
          </div>
          <p>
            A key is a keccak256 chain. You reveal a point on it. Anyone hashes forward to your public key. There is no reverse, even with a quantum computer.
          </p>
        </Reveal>
        <Reveal>
          <div className="chain-stage">
            <div className="chain">
              {nodes.map((n, i) => (
                <React.Fragment key={i}>
                  <motion.div
                    className={'chain-node ' + (n.cls || '')}
                    initial={{ opacity: 0, y: 16, scale: 0.9 }}
                    whileInView={{ opacity: 1, y: 0, scale: 1 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.6, ease: EASE, delay: i * 0.12 }}
                  >
                    {n.t}
                    <span className="mono">{n.s}</span>
                  </motion.div>
                  {i < nodes.length - 1 && (
                    <div className="chain-link">
                      <span className="chain-h">H</span>
                      <span className="pulse-track" style={{ animationDelay: i * 0.3 + 's' }} />
                    </div>
                  )}
                </React.Fragment>
              ))}
            </div>
            <dl className="chain-notes">
              <div>
                <dt>One-way</dt>
                <dd>keccak256 is cheap forward. Reverse is not a known quantum shortcut.</dd>
              </div>
              <div>
                <dt>One-time</dt>
                <dd>Each key signs once. v3 batches have 64 keys. Refresh signing keys and save a new backup when you run low.</dd>
              </div>
              <div>
                <dt>On-chain</dt>
                <dd>HashBasedValidator runs 67 chains to check a signature.</dd>
              </div>
            </dl>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ---------- how it works: editorial rail, not three identical cards ---------- */
function Steps() {
  const { guardPath } = useWallet();
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 0.85', 'end 0.6'] });
  const scaleY = useSpring(scrollYProgress, { stiffness: 120, damping: 26 });
  const steps = [
    { n: '01', t: 'Connect the wallet you already use', d: 'Connect MetaMask, Rabby, or WalletConnect. QuantumSafe looks for your existing smart account before offering to create one.', cta: 'Connect wallet', go: () => goToWalletApp('/connect-wallet'), logos: true },
    { n: '02', t: 'Choose your signing protection', d: 'Create a v3 account with ECDSA, W-OTS+, or Hybrid protection. Hybrid combines owner-wallet and one-time-key authorization.', cta: 'Create account', go: () => goToWalletApp('/create-account') },
    { n: '03', t: 'Save your backup and add funds', d: 'W-OTS+ and Hybrid use encrypted keys in this browser. Save the backup and passphrase, then fund your smart account on QMS Testnet.', cta: 'Open your wallet', go: () => goToWalletApp('/dashboard') },
    { n: '04', t: 'Review, then send or swap', d: 'See the outgoing tokens, minimum received, and estimated balance changes before signing. One-time-key modes consume one key per signed operation.', cta: 'Send tokens', go: () => goToWalletApp(guardPath('/send-transfer')) },
  ];
  return (
    <section className="section band band-pink" id="how">
      <div className="container container-wide how-grid">
        <Reveal className="how-copy">
          <div className="eyebrow">The whole flow</div>
          <h2 className="mt-8">Four steps. Same address.</h2>
          <p className="text-body">Connect, choose protection, fund, and transact. Your signing mode determines which approvals you need; the wallet shows them before you confirm.</p>
        </Reveal>
        <div className="how-rail" ref={ref}>
          <span className="how-line"><motion.i style={{ scaleY }} /></span>
          {steps.map((s) => (
            <Reveal key={s.n} className="how-step">
              <span className="how-n">{s.n}</span>
              <div>
                <h3>{s.t}</h3>
                <p className="text-muted">{s.d}</p>
                {s.logos && <div className="mt-8"><WalletLogoRow /></div>}
                <button type="button" className="link-btn mt-8" onClick={s.go}>{s.cta} →</button>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------- live strip instead of four equal stat cards ---------- */
function BigStats({ telemetry }) {
  return (
    <section className="section live-band">
      <div className="container container-wide">
        <div className="live-strip">
          <div className="live-main">
            <span className="eyebrow"><LiveNet extra="· live" /></span>
            <div className="v text-pink">
              {telemetry.block ? <>#<AnimatedNumber value={telemetry.block} duration={2} /></> : <Skeleton w={180} h={56} />}
            </div>
            <div className="k">Latest block</div>
          </div>
          <div className="live-facts">
            <div>
              <div className="v"><AnimatedNumber value={67} duration={1.6} /></div>
              <div className="k">hash chains per signature</div>
            </div>
            <div>
              <div className="v"><AnimatedNumber value={64} duration={1.4} /></div>
              <div className="k">one-time keys per v3 batch</div>
            </div>
            <div>
              <div className="v"><AnimatedNumber value={3} duration={1.6} /></div>
              <div className="k">signing protection modes</div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- manifesto bento — not four icon cards ---------- */
function Features() {
  return (
    <section className="section band band-mint" style={{ paddingTop: 28 }}>
      <div className="container container-wide">
        <div className="bento">
          <Reveal className="bento-hero">
            <span className="eyebrow" style={{ color: '#ff7fcb' }}>The address does not move</span>
            <h2>64 one-time keys. A fresh batch. The same account.</h2>
            <p>v3 W-OTS+ and Hybrid accounts use 64-key batches. Refresh signing keys from Security before they run out, then save a fresh encrypted backup. Your account address stays the same.</p>
            <button type="button" className="link-btn" onClick={() => goToWalletApp('/security')}>Keys &amp; backups →</button>
          </Reveal>
          <Reveal delay={0.08} className="bento-tile pink">
            <span className="eyebrow">Owner</span>
            <h3>Your signing mode decides how you approve.</h3>
            <p className="text-muted">ECDSA uses your owner wallet. W-OTS+ uses a local one-time key. Hybrid requires both. The review screen explains the approvals for your account.</p>
            <div className="mt-8"><WalletLogoRow size={26} /></div>
          </Reveal>
          <Reveal delay={0.14} className="bento-tile gold">
            <span className="eyebrow">Testnet gas</span>
            <h3>Direct relay. Inner UserOp gas is sponsored only when allowlisted.</h3>
            <p className="text-muted mb-0">Your wallet broadcasts handleOps and pays the outer gas. Allowlisted accounts are sponsored by the BasicPaymaster; otherwise inner UserOp gas is paid from your smart account balance.</p>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

export default function LandingPage() {
  const { hash } = useLocation();
  const telemetry = useTelemetry();
  const ecdsa = GAS_ESTIMATES.ecdsa;
  const pq = GAS_ESTIMATES.pq;

  useEffect(() => {
    if (!hash) return undefined;
    const t = window.setTimeout(() => {
      document.querySelector(hash)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
    return () => window.clearTimeout(t);
  }, [hash]);

  return (
    <Layout>
      <Hero telemetry={telemetry} />
      <Marquee />
      <Features />
      <AttackDemo />
      <HashChain />
      <Steps />
      <BigStats telemetry={telemetry} />

      {/* COMPARE */}
      <section className="section band band-violet" id="compare">
        <div className="container container-wide vs-wrap">
          <Reveal className="vs-copy">
            <div className="eyebrow">Reference gas estimates</div>
            <h2 className="mt-8">ECDSA next to Winternitz OTS</h2>
            <p className="text-body">Reference UserOp estimates for QMS Testnet (19480). Actual gas depends on the account version, signing mode, and operation. Review the current estimate before confirming.</p>
          </Reveal>
          <Reveal className="vs-board">
            <div className="vs-col">
              <span className="vs-tag">ECDSA</span>
              <ul>
                <li><strong>Quantum</strong> Public key is enough for Shor.</li>
                <li><strong>Gas</strong> {ecdsa?.gasUnits || '~136,000'} per UserOp</li>
                <li><strong>Reuse</strong> Same key, forever</li>
              </ul>
            </div>
            <div className="vs-mid" aria-hidden="true">vs</div>
            <div className="vs-col hot">
              <span className="vs-tag pink">Winternitz OTS</span>
              <ul>
                <li><strong>Quantum</strong> Hash chains. No curve to solve.</li>
                <li><strong>Gas</strong> {pq?.gasUnits || '~466,000'} (~3.4×)</li>
                <li><strong>Reuse</strong> 64 keys per v3 batch; 16 on v2</li>
              </ul>
            </div>
          </Reveal>
        </div>
      </section>

      {/* FAQ */}
      <section className="section band band-mint" id="faq">
        <div className="container container-wide faq-split">
          <Reveal className="faq-lede">
            <div className="eyebrow">Plain answers</div>
            <h2 className="mt-8">Before you click around</h2>
            <p className="text-body">Testnet tokens. Encrypted local keys. A backup you control.</p>
          </Reveal>
          <div className="faq-list">
            {[
              ['Is this real money?', <>No. Testnet only: live on QMS Testnet (19480), with Base Sepolia and Arbitrum Sepolia coming soon. Test tokens only. There is no bridge. <FaucetLink>Get them from the official faucet ↗</FaucetLink></>],
              ['Do I need a new seed phrase?', 'No new owner-wallet mnemonic. Connect the wallet you already use. W-OTS+ and Hybrid create a separate signing-key vault: choose a passphrase and save its encrypted backup.'],
              ['Where are my one-time signing keys?', 'The signing-key vault is encrypted in this browser with PBKDF2-SHA-256 and AES-256-GCM. Keep an encrypted backup and its passphrase. Clearing site data or changing browsers requires restoring that backup.'],
              ['Who pays gas?', 'Your owner wallet pays the outer handleOps transaction and account deployment. Allowlisted accounts may receive sponsorship for inner UserOp execution; otherwise the smart account pays it. Review the gas estimate before signing.'],
              ['What happens when a key batch runs low?', 'v3 W-OTS+ and Hybrid batches contain 64 one-time keys; older v2 accounts use 16. Refresh signing keys in Security before the batch runs out and save the new encrypted backup. Your account address stays the same.'],
            ].map(([q, a]) => (
              <details className="disclosure" key={q}>
                <summary>{q}</summary>
                <div className="disclosure-body text-body">{a}</div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="section" style={{ paddingTop: 12 }}>
        <div className="container container-wide">
          <Reveal>
            <div className="cta-band">
              <span className="cta-orbit" />
              <span className="cta-orbit o2" />
              <div className="eyebrow" style={{ color: '#ff7fcb' }}>QMS Testnet 19480 · more networks coming soon</div>
              <h2 className="mt-8">Try it on testnet.</h2>
              <p>About a minute. No real funds.</p>
              <div className="hero-actions">
                <Button size="lg" arrow onClick={() => goToWalletApp('/create-account')}>
                  Create account
                </Button>
                <Button size="lg" variant="secondary" onClick={() => goToWalletApp('/dashboard')}>
                  Dashboard
                </Button>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
    </Layout>
  );
}
