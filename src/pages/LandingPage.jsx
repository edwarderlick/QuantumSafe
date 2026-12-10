import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, useInView, useScroll, useTransform, useSpring, AnimatePresence } from 'framer-motion';
import Layout from '../components/Layout';
import { Button, Icon, Badge } from '../components/ui';
import { useWallet } from '../context/WalletContext';
import { AnimatedNumber, EASE, Reveal, Stagger, StaggerItem, TiltCard, WordReveal, Skeleton } from '../motion';

const QuantumHero = lazy(() => import('../three/QuantumHero'));

/* ---------- live telemetry (same RPC request as before, every 10s) ---------- */
function useTelemetry() {
  const [telemetry, setTelemetry] = useState({ block: null, latency: null, online: null });
  useEffect(() => {
    let alive = true;
    const updateRealTelemetry = async () => {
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
    return () => {
      alive = false;
      clearInterval(telemetryInterval);
    };
  }, []);
  return telemetry;
}

/* ---------- hero ---------- */
function FloatChip({ style, delay = 0, icon, k, v, keep }) {
  return (
    <motion.div
      className={'float-chip' + (keep ? ' keep' : '')}
      style={style}
      initial={{ opacity: 0, y: 20, scale: 0.9 }}
      animate={{ opacity: 1, y: [0, -10, 0], scale: 1 }}
      transition={{ opacity: { duration: 0.8, delay }, scale: { duration: 0.8, ease: EASE, delay }, y: { duration: 5 + delay, repeat: Infinity, ease: 'easeInOut', delay } }}
      whileHover={{ scale: 1.06 }}
    >
      <span className="icon-tile"><Icon name={icon} size={16} /></span>
      <span>
        <span className="k">{k}</span>
        {v}
      </span>
    </motion.div>
  );
}

function Hero({ telemetry }) {
  const navigate = useNavigate();
  const { isConnected, openModal } = useWallet();
  const [show3d, setShow3d] = useState(false);
  const [ready, setReady] = useState(false);
  const { scrollY } = useScroll();
  const y1 = useTransform(scrollY, [0, 800], [0, 160]);
  const y2 = useTransform(scrollY, [0, 800], [0, -120]);
  const y3 = useTransform(scrollY, [0, 800], [0, 90]);
  const visualY = useSpring(useTransform(scrollY, [0, 800], [0, 80]), { stiffness: 120, damping: 24 });

  useEffect(() => {
    // Mount the 3D scene after first paint so the page appears instantly
    const id = 'requestIdleCallback' in window ? window.requestIdleCallback(() => setShow3d(true), { timeout: 700 }) : setTimeout(() => setShow3d(true), 300);
    return () => ('cancelIdleCallback' in window ? window.cancelIdleCallback(id) : clearTimeout(id));
  }, []);

  return (
    <section className="hero2">
      <div className="grid-bg" />
      <motion.div className="glow-blob b1" style={{ y: y1 }} />
      <motion.div className="glow-blob b2" style={{ y: y2 }} />
      <motion.div className="glow-blob b3" style={{ y: y3 }} />
      <div className="container">
        <div className="hero2-grid">
          <div className="hero2-copy">
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: EASE }}>
              <span className="live-pill" id="telemetry-ticker-stream">
                <span className={'dot pulse ' + (telemetry.online === false ? 'red' : telemetry.online ? '' : 'grey')} />
                {telemetry.online === false ? (
                  <span>QMS Testnet (19480) · W-OTS+ ready</span>
                ) : (
                  <span>Post-quantum smart accounts on QMS Testnet</span>
                )}
              </span>
            </motion.div>

            <h1 className="display" style={{ marginTop: 26 }}>
              <WordReveal text="Your crypto wallet," delay={0.1} />
              <br />
              <span className="text-pink">
                <WordReveal text="quantum-safe." delay={0.32} />
              </span>
            </h1>
            <motion.p className="lead" style={{ marginTop: 22 }} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, ease: EASE, delay: 0.5 }}>
              QuantumSafe is a smart-account wallet that signs your transactions with hash-based keys future quantum computers can't crack.
              Same simple wallet experience, stronger protection.
            </motion.p>

            <motion.div className="hero2-actions" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, ease: EASE, delay: 0.62 }}>
              <Button size="lg" arrow onClick={() => navigate('/create-account')}>
                Create your wallet
              </Button>
              {isConnected ? (
                <Button size="lg" variant="outline" arrow onClick={() => navigate('/dashboard')}>
                  Open dashboard
                </Button>
              ) : (
                <Button size="lg" variant="outline" arrow id="heroConnectBtn" onClick={openModal}>
                  Connect wallet
                </Button>
              )}
            </motion.div>

            <motion.div className="stat-chips" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, ease: EASE, delay: 0.75 }}>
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
                <span className="k">Chain ID</span>
              </div>
            </motion.div>
          </div>

          <motion.div className="hero2-visual" style={{ y: visualY }} initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 1.2, ease: EASE, delay: 0.2 }}>
            <AnimatePresence>
              {!ready && (
                <motion.div className="qh-fallback" exit={{ opacity: 0, scale: 0.9 }} transition={{ duration: 0.6 }}>
                  <div className="orb" />
                </motion.div>
              )}
            </AnimatePresence>
            {show3d && (
              <Suspense fallback={null}>
                <motion.div style={{ position: 'absolute', inset: 0 }} initial={{ opacity: 0 }} animate={{ opacity: ready ? 1 : 0 }} transition={{ duration: 1 }}>
                  <QuantumHero onReady={() => setReady(true)} />
                </motion.div>
              </Suspense>
            )}
            <FloatChip style={{ top: '12%', left: '-2%' }} delay={0.9} icon="shield" k="Signature" v="W-OTS+ verified" keep />
            <FloatChip style={{ bottom: '16%', left: '4%' }} delay={1.2} icon="key" k="One-time keys" v="16 per batch" />
            <FloatChip style={{ top: '22%', right: '-2%' }} delay={1.05} icon="bolt" k="Gas" v="Paymaster sponsored" />
          </motion.div>
        </div>
        <motion.div className="scroll-cue" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.4, duration: 0.8 }}>
          <span className="mouse" /> Scroll to see how it works
        </motion.div>
      </div>
    </section>
  );
}

/* ---------- marquee ---------- */
const TAGS = ['Quantum-safe', 'W-OTS+ signatures', 'ERC-4337 smart accounts', 'keccak256 hash chains', 'Paymaster sponsored', 'QMS Testnet', "Shor-resistant", 'One-time keys', 'Switch security any time', 'Same address forever'];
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
    const cycle = () => {
      setPhase(0);
      timers.push(setTimeout(() => setPhase(1), 700));
      timers.push(setTimeout(() => setPhase(2), 1800));
      timers.push(setTimeout(() => setPhase(3), 2400));
      timers.push(setTimeout(cycle, 6200));
    };
    cycle();
    return () => timers.forEach(clearTimeout);
  }, [inView, run]);

  const hit = phase >= 2;
  return (
    <section className="section attack" ref={ref}>
      <div className="container container-md">
        <Reveal className="section-head">
          <div className="eyebrow">Under a quantum attack</div>
          <h2 className="mt-8">Classic keys break. QuantumSafe holds.</h2>
          <p>
            Shor's algorithm on a big enough quantum computer can work out an ECDSA private key from its public key. Hash-based W-OTS+
            signatures don't have that shortcut.
          </p>
        </Reveal>

        <Reveal>
          <div className="attack-source">
            <motion.div className="qpu" animate={phase === 1 ? { scale: [1, 1.08, 1] } : { scale: 1 }} transition={{ duration: 0.6, repeat: phase === 1 ? Infinity : 0 }}>
              <span className="ql-core" /> Quantum computer
            </motion.div>
          </div>
          <div className="beams">
            <svg viewBox="0 0 100 70" preserveAspectRatio="none">
              {['M50 0 C 50 35, 25 30, 25 70', 'M50 0 C 50 35, 75 30, 75 70'].map((d, i) => (
                <g key={i}>
                  <path d={d} stroke="#ececf1" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" />
                  <motion.path
                    d={d}
                    stroke={i === 0 ? '#d92d20' : '#e81899'}
                    strokeWidth="3"
                    fill="none"
                    vectorEffect="non-scaling-stroke"
                    strokeLinecap="round"
                    initial={{ pathLength: 0, opacity: 0 }}
                    animate={phase >= 1 && phase < 3 ? { pathLength: 1, opacity: 1 } : { pathLength: phase === 3 ? 1 : 0, opacity: phase === 3 ? 0 : 0 }}
                    transition={{ duration: phase >= 1 && phase < 3 ? 1 : 0.6, ease: EASE }}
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
            {/* QuantumSafe */}
            <div className={'panel ' + (hit ? 'safe' : '')}>
              <AnimatePresence>{hit && <motion.div className="panel-flash green" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />}</AnimatePresence>
              <Badge tone="pink">QuantumSafe · W-OTS+</Badge>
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
              <h3>Signature still holds</h3>
              <p className="text-muted mt-0">W-OTS+ is built from keccak256 hash chains. There's no curve math for Shor's algorithm to break.</p>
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

/* ---------- W-OTS+ hash chain ---------- */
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
    <section className="section">
      <div className="container">
        <Reveal className="section-head">
          <div className="eyebrow">How W-OTS+ works</div>
          <h2 className="mt-8">Security from one-way hash chains</h2>
          <p>
            Each key is a chain of keccak256 hashes. To sign, you reveal a point partway along the chain. Anyone can hash forward to check it
            reaches your public key, but nobody can go backwards, quantum computer or not.
          </p>
        </Reveal>
        <Reveal>
          <div className="card no-lift" style={{ padding: '36px 28px' }}>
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
            <div className="grid grid-3 mt-32">
              {[
                ['One-way', "Hashing forward is easy. Reversing keccak256 isn't, even with a quantum computer."],
                ['One-time', 'Each key signs once. A batch has 16, and you reseed a fresh batch when you need more.'],
                ['Checked on-chain', 'The HashBasedValidator runs 67 hash chains to verify each signature.'],
              ].map(([t, d], i) => (
                <Reveal key={t} delay={i * 0.08}>
                  <h3 className="mb-0" style={{ fontSize: 19 }}>{t}</h3>
                  <p className="text-muted" style={{ margin: '6px 0 0' }}>{d}</p>
                </Reveal>
              ))}
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ---------- 3 steps with scroll-drawn line ---------- */
function Steps() {
  const navigate = useNavigate();
  const { openModal } = useWallet();
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 0.85', 'end 0.6'] });
  const scaleX = useSpring(scrollYProgress, { stiffness: 120, damping: 26 });
  const steps = [
    { n: '01', t: 'Connect your wallet', d: 'Use MetaMask, Rabby or any WalletConnect wallet. It becomes the owner of your smart account.', icon: 'wallet', go: () => openModal(), cta: 'Connect' },
    { n: '02', t: 'Create your smart account', d: 'Deploy your own ERC-4337 account on QMS Testnet and pick quantum-safe W-OTS+ security.', icon: 'plus', go: () => navigate('/create-account'), cta: 'Create account' },
    { n: '03', t: 'Send safely', d: 'Every transfer is signed locally with a one-time quantum-safe key and sent through the EntryPoint.', icon: 'send', go: () => navigate('/send-transfer'), cta: 'Send' },
  ];
  return (
    <section className="section" style={{ paddingTop: 24 }}>
      <div className="container">
        <Reveal className="section-head">
          <div className="eyebrow">How it works</div>
          <h2 className="mt-8">Three steps to a quantum-safe wallet</h2>
          <p>No new seed phrase, no command line. Just your normal wallet.</p>
        </Reveal>
        <div className="steps-wrap" ref={ref}>
          <div className="steps-line">
            <motion.span style={{ scaleX }} />
          </div>
          <Stagger className="grid grid-3" stagger={0.12}>
            {steps.map((s) => (
              <StaggerItem key={s.n}>
                <TiltCard className="card feature" style={{ height: '100%' }}>
                  <div className="row between">
                    <span className="icon-tile"><Icon name={s.icon} size={22} /></span>
                    <span className="num">{s.n}</span>
                  </div>
                  <h3>{s.t}</h3>
                  <p>{s.d}</p>
                  <button type="button" className="link-btn mt-16" onClick={s.go}>
                    {s.cta} →
                  </button>
                </TiltCard>
              </StaggerItem>
            ))}
          </Stagger>
        </div>
      </div>
    </section>
  );
}

/* ---------- animated numbers ---------- */
function BigStats({ telemetry }) {
  return (
    <section className="section" style={{ paddingTop: 24 }}>
      <div className="container">
        <Stagger className="bigstats">
          <StaggerItem className="bigstat">
            <div className="v text-pink">
              {telemetry.block ? <>#<AnimatedNumber value={telemetry.block} duration={2} /></> : <Skeleton w={140} h={44} />}
            </div>
            <div className="k">Latest QMS Testnet block (live)</div>
          </StaggerItem>
          <StaggerItem className="bigstat">
            <div className="v"><AnimatedNumber value={67} duration={1.6} /></div>
            <div className="k">Hash chains checked per W-OTS+ signature</div>
          </StaggerItem>
          <StaggerItem className="bigstat">
            <div className="v"><AnimatedNumber value={16} duration={1.4} /></div>
            <div className="k">One-time keys in every batch</div>
          </StaggerItem>
          <StaggerItem className="bigstat">
            <div className="v"><AnimatedNumber value={8.8} decimals={1} suffix="x" duration={1.6} /></div>
            <div className="k">Gas vs ECDSA, sponsored by the paymaster</div>
          </StaggerItem>
        </Stagger>
      </div>
    </section>
  );
}

/* ---------- feature cards ---------- */
function Features() {
  const items = [
    { b: <Badge tone="green" dot="">Quantum-safe</Badge>, l: 'Security', t: 'W-OTS+ signatures', d: 'Hash-based keys that stay strong even against quantum attacks.', icon: 'shield' },
    { b: <Badge tone="pink">ERC-4337</Badge>, l: 'Smart account', t: 'You stay in control', d: 'Your wallet owns the account. Switch security any time, same address.', icon: 'user', pink: true },
    { b: <Badge>Paymaster</Badge>, l: 'Fees', t: 'Sponsored gas', d: "On testnet, the paymaster covers the smart account's execution fees.", icon: 'bolt' },
  ];
  return (
    <section className="section" style={{ paddingTop: 40 }}>
      <div className="container">
        <Stagger className="grid grid-3">
          {items.map((it) => (
            <StaggerItem key={it.t}>
              <TiltCard className={'card feature ' + (it.pink ? 'card-pink' : '')} style={{ height: '100%' }}>
                <div className="row between">
                  <span className="icon-tile"><Icon name={it.icon} size={22} /></span>
                  {it.b}
                </div>
                <h3 className="mt-16">{it.t}</h3>
                <p className="text-muted mb-0">{it.d}</p>
              </TiltCard>
            </StaggerItem>
          ))}
        </Stagger>
      </div>
    </section>
  );
}

export default function LandingPage() {
  const navigate = useNavigate();
  const { gasEstimates } = useWallet();
  const telemetry = useTelemetry();
  const ecdsa = gasEstimates?.ecdsa;
  const pq = gasEstimates?.pq;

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
      <section className="section" style={{ paddingTop: 24 }}>
        <div className="container container-md">
          <Reveal className="section-head">
            <div className="eyebrow">Side by side</div>
            <h2 className="mt-8">Classic vs quantum-safe</h2>
            <p>Real numbers from QuantumSafe's validators on QMS Testnet.</p>
          </Reveal>
          <Reveal>
            <div className="card no-lift table-scroll">
              <table className="compare">
                <thead>
                  <tr>
                    <th></th>
                    <th>Classic (ECDSA)</th>
                    <th>QuantumSafe (W-OTS+)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Safe from quantum computers</td>
                    <td><Badge tone="red">No</Badge></td>
                    <td><Badge tone="green">Yes</Badge></td>
                  </tr>
                  <tr>
                    <td>Gas per signature check</td>
                    <td>{ecdsa?.gasUnits || '21,000'}</td>
                    <td>{pq?.gasUnits || '185,000'} <span className="text-muted">(~8.8x)</span></td>
                  </tr>
                  <tr>
                    <td>Signatures per key</td>
                    <td>Unlimited</td>
                    <td>16 per batch, reseed any time</td>
                  </tr>
                  <tr className="hl">
                    <td>Switch between them</td>
                    <td colSpan={2}>Any time, in one click. Your smart account address never changes.</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Reveal>
        </div>
      </section>

      {/* FAQ */}
      <section className="section" style={{ paddingTop: 24 }}>
        <div className="container container-sm">
          <Reveal className="section-head">
            <div className="eyebrow">Questions</div>
            <h2 className="mt-8">Good to know</h2>
          </Reveal>
          <Stagger className="stack-sm">
            {[
              ['Is this real money?', 'No. QuantumSafe runs on the QMS Testnet (chain ID 19480), so you can try everything with free test tokens.'],
              ['Do I need a new seed phrase?', 'No. Your existing wallet is the owner of the smart account. The quantum-safe W-OTS+ keys are generated for you.'],
              ['Where are the quantum-safe keys kept?', "In this testnet prototype, W-OTS+ seeds are stored in your browser's storage so you can experiment."],
              ['What happens after 16 signatures?', 'Each W-OTS+ key can be used once, and a batch has 16. When you run low, reseed a fresh batch from the Security or Settings page.'],
            ].map(([q, a]) => (
              <StaggerItem key={q}>
                <details className="disclosure">
                  <summary>{q}</summary>
                  <div className="disclosure-body text-body">{a}</div>
                </details>
              </StaggerItem>
            ))}
          </Stagger>
        </div>
      </section>

      {/* CTA */}
      <section className="section" style={{ paddingTop: 24 }}>
        <div className="container">
          <Reveal>
            <div className="cta-band">
              <span className="cta-orbit" />
              <span className="cta-orbit o2" />
              <div className="eyebrow" style={{ color: '#ff7fcb' }}>Get started</div>
              <h2 className="mt-8">Make your wallet quantum-safe today</h2>
              <p>It takes about a minute on QMS Testnet.</p>
              <div className="hero-actions">
                <Button size="lg" arrow onClick={() => navigate('/create-account')}>
                  Create your wallet
                </Button>
                <Button size="lg" variant="secondary" onClick={() => navigate('/dashboard')}>
                  Explore the dashboard
                </Button>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
    </Layout>
  );
}
