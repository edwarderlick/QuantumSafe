import React, { useEffect, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';

/* Pointer-follow pink wash. Parent must be position:relative. */
export function PointerGlow() {
  const ref = useRef(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) return undefined;
    const el = ref.current;
    if (!el) return undefined;
    const parent = el.parentElement;
    let px = 0;
    let py = 0;
    let raf = 0;
    const flush = () => {
      raf = 0;
      el.style.setProperty('--px', `${px}px`);
      el.style.setProperty('--py', `${py}px`);
    };
    const onMove = (e) => {
      const r = parent.getBoundingClientRect();
      px = e.clientX - r.left;
      py = e.clientY - r.top;
      if (!raf) raf = requestAnimationFrame(flush);
    };
    parent.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      parent.removeEventListener('pointermove', onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [reduce]);
  if (reduce) return null;
  return <div ref={ref} className="pointer-glow" aria-hidden="true" />;
}

const EDGE_CUBES = [
  { cls: 'c1', style: { top: '18%', left: '3%' } },
  { cls: 'c2', style: { top: '38%', left: '7%' } },
  { cls: 'c3', style: { top: '62%', left: '2.5%' } },
  { cls: 'c4', style: { top: '22%', right: '4%' } },
  { cls: 'c5', style: { top: '48%', right: '7%' } },
  { cls: 'c6', style: { top: '70%', right: '3%' } },
];

/* Hash cubes + orbit rings that occupy the wide side bands. */
export function EdgeField() {
  return (
    <div className="edge-field" aria-hidden="true">
      <span className="orbit-ring r1" />
      <span className="orbit-ring r2" />
      <span className="orbit-ring r3" />
      <span className="orbit-ring r4" />
      {EDGE_CUBES.map((c) => (
        <span key={c.cls} className={'hash-cube ' + c.cls} style={c.style} />
      ))}
      <span className="edge-label el-left">Winternitz OTS</span>
      <span className="edge-label el-right">ERC-4337</span>
    </div>
  );
}

export function PageAura() {
  return (
    <div className="page-aura" aria-hidden="true">
      <div className="grid-bg" />
    </div>
  );
}

export const SiteAura = React.memo(function SiteAura() {
  return (
    <div className="site-aura" aria-hidden="true">
      <div className="color-mesh" />
    </div>
  );
});
