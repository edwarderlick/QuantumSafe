import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, useInView, animate, useMotionValue, useSpring, useReducedMotion } from 'framer-motion';

/* Easing + springs (expo-out like utexo, quick standard like txflow) */
export const EASE = [0.16, 1, 0.3, 1];
export const EASE_STD = [0.4, 0, 0.2, 1];
export const SPRING = { type: 'spring', stiffness: 420, damping: 32, mass: 0.7 };
export const SOFT_SPRING = { type: 'spring', stiffness: 220, damping: 24 };

/* Fade/slide in when scrolled into view */
export function Reveal({ children, delay = 0, y = 18, x = 0, className, style, amount = 0.12, as = 'div', ...rest }) {
  const C = motion[as] || motion.div;
  return (
    <C
      className={className}
      style={style}
      initial={{ opacity: 1, y, x }}
      whileInView={{ opacity: 1, y: 0, x: 0 }}
      viewport={{ once: true, amount }}
      transition={{ duration: 0.7, ease: EASE, delay }}
      inherit={false}
      {...rest}
    >
      {children}
    </C>
  );
}

export const fadeUpChild = {
  hidden: { opacity: 1, y: 18 },
  show: { opacity: 1, y: 0, transition: { duration: 0.75, ease: EASE } },
};

/* Parent that staggers its StaggerItem children (on view or on mount) */
export function Stagger({ children, className, style, stagger = 0.07, delay = 0, amount = 0.12, onMount = false }) {
  const variants = { hidden: {}, show: { transition: { staggerChildren: stagger, delayChildren: delay } } };
  const trigger = onMount ? { animate: 'show' } : { whileInView: 'show', viewport: { once: true, amount } };
  return (
    <motion.div className={className} style={style} variants={variants} initial="hidden" inherit={false} {...trigger}>
      {children}
    </motion.div>
  );
}

export function StaggerItem({ children, className, style, as = 'div', ...rest }) {
  const C = motion[as] || motion.div;
  return (
    <C className={className} style={style} variants={fadeUpChild} inherit={false} {...rest}>
      {children}
    </C>
  );
}

/* Headline that reveals word by word from a mask */
export function WordReveal({ text, className, delay = 0, stagger = 0.06 }) {
  const words = String(text).split(' ');
  return (
    <span className={'word-reveal ' + (className || '')} aria-label={text}>
      {words.map((w, i) => (
        <React.Fragment key={i}>
        <span className="wr-mask" aria-hidden="true">
          <motion.span
            className="wr-word"
            initial={{ y: '110%', opacity: 1 }}
            animate={{ y: '0%', opacity: 1 }}
            transition={{ duration: 0.9, ease: EASE, delay: delay + i * stagger }}
          >
            {w}
          </motion.span>
        </span>
        {i < words.length - 1 ? ' ' : ''}
        </React.Fragment>
      ))}
    </span>
  );
}

/* Number that tweens smoothly to its new value (writes text directly, no re-render per frame) */
export function AnimatedNumber({ value, decimals = 0, duration = 1.2, prefix = '', suffix = '', className, startOnView = true }) {
  const ref = useRef(null);
  const prev = useRef(0);
  const reduce = useReducedMotion();
  const inView = useInView(ref, { once: true, amount: 0.3 });
  const fmt = (v) =>
    prefix + Number(v).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix;

  useLayoutEffect(() => {
    if (ref.current && !ref.current.textContent) ref.current.textContent = fmt(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const to = Number(value) || 0;
    if (startOnView && !inView) return undefined;
    if (reduce) {
      el.textContent = fmt(to);
      prev.current = to;
      return undefined;
    }
    const from = prev.current;
    const controls = animate(from, to, {
      duration,
      ease: EASE,
      onUpdate: (v) => {
        el.textContent = fmt(v);
        prev.current = v;
      },
    });
    return () => controls.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, inView, reduce, decimals]);

  return <span ref={ref} className={'tnum ' + (className || '')} />;
}

/* Card that tilts toward the pointer and lifts on hover (transform only) */
export function TiltCard({ children, className = '', style, max = 5, lift = -6, as = 'div', ...rest }) {
  const ref = useRef(null);
  const reduce = useReducedMotion();
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const srx = useSpring(rx, { stiffness: 180, damping: 18 });
  const sry = useSpring(ry, { stiffness: 180, damping: 18 });
  const C = motion[as] || motion.div;
  const onMove = (e) => {
    if (reduce || e.pointerType === 'touch' || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    ry.set(px * max * 2);
    rx.set(-py * max * 2);
  };
  const onLeave = () => {
    rx.set(0);
    ry.set(0);
  };
  return (
    <C
      ref={ref}
      className={'tilt ' + className}
      style={{ ...style, rotateX: srx, rotateY: sry, transformPerspective: 1000 }}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      whileHover={reduce ? undefined : { y: lift }}
      whileTap={{ scale: 0.985 }}
      transition={SOFT_SPRING}
      {...rest}
    >
      {children}
    </C>
  );
}

/* Orbiting "quantum" spinner (pure CSS transforms) */
export function QuantumLoader({ size = 64, label }) {
  return (
    <div className="qloader" style={{ width: size, height: size }} role="status" aria-label={label || 'Loading'}>
      <span className="ql-core" />
      <span className="ql-orbit o1"><i /></span>
      <span className="ql-orbit o2"><i /></span>
      <span className="ql-orbit o3"><i /></span>
    </div>
  );
}

/* Animated check mark with a particle burst */
export function SuccessBurst({ size = 84, burst = true }) {
  const reduce = useReducedMotion();
  const parts = useRef(
    Array.from({ length: 18 }, (_, i) => {
      const a = (i / 18) * Math.PI * 2 + Math.random() * 0.3;
      const d = 60 + Math.random() * 46;
      return { x: Math.cos(a) * d, y: Math.sin(a) * d, s: 0.5 + Math.random() * 0.9, c: i % 3 };
    })
  ).current;
  return (
    <div className="burst" style={{ width: size, height: size }}>
      {burst && !reduce &&
        parts.map((p, i) => (
          <motion.span
            key={i}
            className={'burst-dot c' + p.c}
            initial={{ x: 0, y: 0, scale: 0, opacity: 1 }}
            animate={{ x: p.x, y: p.y, scale: p.s, opacity: 0 }}
            transition={{ duration: 1.1, ease: EASE, delay: 0.25 }}
          />
        ))}
      <motion.span
        className="burst-ring"
        initial={{ scale: 0.6, opacity: 0.8 }}
        animate={{ scale: 1.9, opacity: 0 }}
        transition={{ duration: 1, ease: EASE, delay: 0.15 }}
      />
      <motion.div className="burst-disc ok" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 360, damping: 18 }}>
        <svg viewBox="0 0 52 52" width={size * 0.5} height={size * 0.5}>
          <motion.path
            d="M14 27 l8 8 l17 -18"
            fill="none"
            stroke="currentColor"
            strokeWidth="5"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.5, ease: EASE, delay: 0.25 }}
          />
        </svg>
      </motion.div>
    </div>
  );
}

/* Animated error cross with a shake */
export function ErrorMark({ size = 84 }) {
  return (
    <motion.div className="burst" style={{ width: size, height: size }} animate={{ x: [0, -10, 10, -7, 7, -3, 0] }} transition={{ duration: 0.55, delay: 0.2 }}>
      <motion.div className="burst-disc bad" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 360, damping: 18 }}>
        <svg viewBox="0 0 52 52" width={size * 0.45} height={size * 0.45}>
          <motion.path d="M16 16 L36 36" stroke="currentColor" strokeWidth="5" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.3, delay: 0.2 }} />
          <motion.path d="M36 16 L16 36" stroke="currentColor" strokeWidth="5" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.3, delay: 0.4 }} />
        </svg>
      </motion.div>
    </motion.div>
  );
}

/*
 * Visual step list for a transaction. The wallet actions return one promise, so while it runs the steps
 * advance on a timer (never past the last one); they all complete only when the promise resolves.
 */
export function useTxStages(running, count, delays = [1400, 3200]) {
  const [stage, setStage] = useState(0);
  useEffect(() => {
    if (!running) return undefined;
    setStage(0);
    const timers = delays.slice(0, count - 1).map((ms, i) => setTimeout(() => setStage((s) => Math.max(s, i + 1)), ms));
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);
  return stage;
}

export function TxSteps({ steps, stage, status }) {
  // status: pending | success | error
  return (
    <ol className="txsteps">
      {steps.map((s, i) => {
        const done = status === 'success' || i < stage;
        const active = status !== 'success' && i === stage;
        const failed = status === 'error' && i === stage;
        return (
          <motion.li
            key={s.label}
            className={'txstep ' + (done ? 'done' : '') + (active ? ' active' : '') + (failed ? ' failed' : '')}
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.5, ease: EASE, delay: i * 0.08 }}
          >
            <span className="txstep-icon">
              {done ? (
                <motion.svg viewBox="0 0 24 24" width="14" height="14" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={SPRING}>
                  <motion.path d="M5 12l5 5L20 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.35 }} />
                </motion.svg>
              ) : failed ? (
                '!'
              ) : active ? (
                <span className="mini-orbit" />
              ) : (
                i + 1
              )}
            </span>
            <span className="txstep-text">
              <span className="txstep-label">{s.label}</span>
              {s.sub && <span className="txstep-sub">{s.sub}</span>}
            </span>
          </motion.li>
        );
      })}
    </ol>
  );
}

/* Shimmering placeholder */
export function Skeleton({ w = '100%', h = 16, r = 10, style }) {
  return <span className="skel" style={{ width: w, height: h, borderRadius: r, ...style }} />;
}
