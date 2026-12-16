import React, { useEffect, useRef } from 'react';

/*
 * Interactive quantum hero: a glowing qubit core inside a hash lattice, orbiting electrons,
 * a ring of hash blocks (the Winternitz OTS chain) and a particle field that moves away from the pointer.
 * three.js is loaded lazily (this whole file is a separate chunk).
 */
function makeGlowTexture(THREE, inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, inner);
  grd.addColorStop(0.35, outer);
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeDotTexture(THREE) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.5, 'rgba(255,255,255,0.9)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function initScene(THREE, mount, { mobile, reduce, onReady }) {
  const disposables = [];
  const track = (o) => (disposables.push(o), o);

  const dpr = window.devicePixelRatio || 1;
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: !mobile && dpr < 1.25,
    powerPreference: 'low-power',
    stencil: false,
    depth: true,
  });
  renderer.setPixelRatio(Math.min(dpr, mobile ? 1 : 1.2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  mount.appendChild(renderer.domElement);
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 0, mobile ? 11.5 : 10);

  scene.add(new THREE.AmbientLight(0xffffff, 1.1));
  const p1 = new THREE.PointLight(0xff4fb8, 60, 0, 2);
  p1.position.set(4, 3, 5);
  scene.add(p1);
  const p2 = new THREE.PointLight(0x8b5cf6, 45, 0, 2);
  p2.position.set(-5, -2, 4);
  scene.add(p2);
  const dl = new THREE.DirectionalLight(0xffffff, 1.2);
  dl.position.set(0, 5, 6);
  scene.add(dl);

  const root = new THREE.Group();
  scene.add(root);

  // Soft halo behind the core
  const haloTex = track(makeGlowTexture(THREE, 'rgba(255,79,184,0.85)', 'rgba(196,132,252,0.35)'));
  const halo = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: haloTex, transparent: true, depthWrite: false, opacity: 0.75 })));
  halo.scale.set(6.2, 6.2, 1);
  root.add(halo);

  // Qubit core
  const coreGeo = track(new THREE.IcosahedronGeometry(1, mobile ? 2 : 3));
  const coreMat = track(
    new THREE.MeshStandardMaterial({ color: 0xe81899, roughness: 0.28, metalness: 0.12, emissive: 0x6d0f4a, emissiveIntensity: 0.48 })
  );
  const core = new THREE.Mesh(coreGeo, coreMat);
  root.add(core);

  // Lattice shell (hash lattice)
  const latticeGeo = track(new THREE.IcosahedronGeometry(1.75, 1));
  const edges = track(new THREE.EdgesGeometry(latticeGeo));
  const lattice = new THREE.LineSegments(edges, track(new THREE.LineBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.55 })));
  root.add(lattice);
  const dotTex = track(makeDotTexture(THREE));
  const nodes = new THREE.Points(latticeGeo, track(new THREE.PointsMaterial({ color: 0xe81899, size: 0.13, map: dotTex, transparent: true, depthWrite: false })));
  lattice.add(nodes);

  // Orbits + electrons
  const orbitDefs = [
    { r: 2.55, rot: [1.15, 0.2, 0], speed: 0.9, color: 0xe81899 },
    { r: 2.85, rot: [0.4, 1.1, 0.5], speed: -0.7, color: 0x8b5cf6 },
    { r: 3.15, rot: [-0.6, -0.4, 1.2], speed: 0.55, color: 0xf472b6 },
  ];
  const eGlowTex = track(makeGlowTexture(THREE, 'rgba(255,255,255,1)', 'rgba(255,79,184,0.55)'));
  const orbits = orbitDefs.map((d) => {
    const g = new THREE.Group();
    g.rotation.set(...d.rot);
    const ring = new THREE.Mesh(
      track(new THREE.TorusGeometry(d.r, 0.012, 6, mobile ? 48 : 64)),
      track(new THREE.MeshBasicMaterial({ color: d.color, transparent: true, opacity: 0.55 }))
    );
    g.add(ring);
    const e = new THREE.Mesh(track(new THREE.SphereGeometry(0.1, 16, 16)), track(new THREE.MeshBasicMaterial({ color: d.color })));
    const eg = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: eGlowTex, transparent: true, depthWrite: false, opacity: 0.9 })));
    eg.scale.set(0.75, 0.75, 1);
    e.add(eg);
    g.add(e);
    root.add(g);
    return { g, e, d, phase: Math.random() * Math.PI * 2 };
  });

  // Hash-block ring (the Winternitz OTS chain)
  const chain = new THREE.Group();
  chain.rotation.set(1.25, 0, 0.18);
  const blockGeo = track(new THREE.BoxGeometry(0.2, 0.2, 0.2));
  const blockMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.1, emissive: 0xfbcfe8, emissiveIntensity: 0.35 }));
  const blockEdgeGeo = track(new THREE.EdgesGeometry(blockGeo));
  const blockEdgeMat = track(new THREE.LineBasicMaterial({ color: 0xe81899 }));
  const NB = mobile ? 10 : 14;
  const R = 3.9;
  for (let i = 0; i < NB; i++) {
    const a = (i / NB) * Math.PI * 2;
    const b = new THREE.Mesh(blockGeo, blockMat);
    b.position.set(Math.cos(a) * R, Math.sin(a) * R, 0);
    b.add(new THREE.LineSegments(blockEdgeGeo, blockEdgeMat));
    chain.add(b);
  }
  const chainLine = new THREE.Mesh(track(new THREE.TorusGeometry(R, 0.006, 5, mobile ? 48 : 64)), track(new THREE.MeshBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.6 })));
  chain.add(chainLine);
  root.add(chain);

  // Particle field (reacts to the pointer)
  const N = mobile ? 180 : 480;
  const base = new Float32Array(N * 3);
  const pos = new Float32Array(N * 3);
  const col = new Float32Array(N * 3);
  const palette = [new THREE.Color(0xe81899), new THREE.Color(0x8b5cf6), new THREE.Color(0xf9a8d4), new THREE.Color(0xc4b5fd)];
  for (let i = 0; i < N; i++) {
    const u = Math.random() * 2 - 1;
    const th = Math.random() * Math.PI * 2;
    const rr = 4.2 + Math.random() * 3.2;
    const s = Math.sqrt(1 - u * u);
    base[i * 3] = rr * s * Math.cos(th) * 1.35;
    base[i * 3 + 1] = rr * u * 0.8;
    base[i * 3 + 2] = rr * s * Math.sin(th) * 0.6;
    const c = palette[i % palette.length];
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  pos.set(base);
  const fieldGeo = track(new THREE.BufferGeometry());
  fieldGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  fieldGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const field = new THREE.Points(
    fieldGeo,
    track(new THREE.PointsMaterial({ size: mobile ? 0.07 : 0.06, vertexColors: true, map: dotTex, transparent: true, opacity: 0.85, depthWrite: false }))
  );
  scene.add(field);

  // Pointer
  const pointer = { x: 0, y: 0, tx: 0, ty: 0, active: false };
  const onPointer = (e) => {
    const r = mount.getBoundingClientRect();
    pointer.tx = ((e.clientX - r.left) / r.width) * 2 - 1;
    pointer.ty = -(((e.clientY - r.top) / r.height) * 2 - 1);
    pointer.active = true;
  };
  const onLeave = () => {
    pointer.active = false;
  };
  mount.addEventListener('pointermove', onPointer, { passive: true });
  mount.addEventListener('pointerleave', onLeave, { passive: true });

  // Burst on click: speed everything up briefly
  let boost = 0;
  const onDown = () => {
    boost = 1;
  };
  mount.addEventListener('pointerdown', onDown);

  const resize = () => {
    const w = mount.clientWidth || 1;
    const h = mount.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(mount);
  resize();

  const tmp = new THREE.Vector3();
  const clock = new THREE.Clock();
  let t = 0;
  let acc = 0;

  const frame = () => {
    const dt = Math.min(clock.getDelta(), 0.05);
    acc += dt;
    const interval = pointer.active || boost > 0.02 ? 1 / 45 : 1 / 30;
    if (acc < interval) return;
    const step = acc;
    acc = 0;
    boost *= 0.95;
    const sp = 1 + boost * 3;
    t += step * sp;

    pointer.x += (pointer.tx - pointer.x) * 0.06;
    pointer.y += (pointer.ty - pointer.y) * 0.06;

    root.rotation.y = t * 0.18 + pointer.x * 0.45;
    root.rotation.x = Math.sin(t * 0.3) * 0.08 - pointer.y * 0.3;
    const pulse = 1 + Math.sin(t * 2.2) * 0.035 + boost * 0.12;
    core.scale.setScalar(pulse);
    halo.material.opacity = 0.62 + Math.sin(t * 2.2) * 0.12 + boost * 0.2;
    lattice.rotation.y = -t * 0.25;
    lattice.rotation.z = t * 0.12;
    chain.rotation.z = 0.18 + t * 0.12;
    chain.rotation.x = 1.25 + Math.sin(t * 0.35) * 0.04;
    for (const o of orbits) {
      const a = o.phase + t * o.d.speed;
      o.e.position.set(Math.cos(a) * o.d.r, Math.sin(a) * o.d.r, 0);
    }

    field.rotation.y = t * 0.03;
    if (pointer.active) {
      tmp.set(pointer.x * 6.5, pointer.y * 3.8, 0);
      field.worldToLocal(tmp);
      const mx = tmp.x;
      const my = tmp.y;
      const R2 = 2.2 * 2.2;
      for (let i = 0; i < N; i++) {
        const ix = i * 3;
        const bx = base[ix];
        const by = base[ix + 1];
        const dx = bx - mx;
        const dy = by - my;
        const d2 = dx * dx + dy * dy;
        let tx = bx;
        let ty = by;
        if (d2 < R2) {
          const d = Math.sqrt(d2) || 0.001;
          const f = (1 - d / 2.2) * 0.9;
          tx += (dx / d) * f;
          ty += (dy / d) * f;
        }
        pos[ix] += (tx - pos[ix]) * 0.1;
        pos[ix + 1] += (ty - pos[ix + 1]) * 0.1;
      }
      fieldGeo.attributes.position.needsUpdate = true;
    }

    renderer.render(scene, camera);
  };

  let running = false;
  const start = () => {
    if (running || reduce) return;
    running = true;
    clock.getDelta();
    renderer.setAnimationLoop(frame);
  };
  const stop = () => {
    running = false;
    renderer.setAnimationLoop(null);
  };

  // Pause when off-screen or tab hidden
  let visible = true;
  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible && !document.hidden) start();
    else stop();
  });
  io.observe(mount);
  const onVis = () => (document.hidden || !visible ? stop() : start());
  document.addEventListener('visibilitychange', onVis);

  frame(); // first frame immediately (also the static frame for reduced motion)
  start();
  onReady?.();

  return () => {
    stop();
    io.disconnect();
    ro.disconnect();
    document.removeEventListener('visibilitychange', onVis);
    mount.removeEventListener('pointermove', onPointer);
    mount.removeEventListener('pointerleave', onLeave);
    mount.removeEventListener('pointerdown', onDown);
    disposables.forEach((d) => d.dispose?.());
    renderer.dispose();
    renderer.domElement.remove();
  };
}

export default function QuantumHero({ onReady }) {
  const mount = useRef(null);
  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    const mobile = window.matchMedia('(max-width: 760px), (pointer: coarse)').matches;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    import('three')
      .then((THREE) => {
        if (disposed || !mount.current) return;
        try {
          cleanup = initScene(THREE, mount.current, { mobile, reduce, onReady });
        } catch (err) {
          console.warn('3D hero unavailable:', err?.message);
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <div ref={mount} className="qh-canvas" aria-hidden="true" />;
}
