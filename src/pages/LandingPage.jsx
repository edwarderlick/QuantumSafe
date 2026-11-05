import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import landingHtml from './raw/landing_body.html?raw';
import { setupNavigation } from '../utils/navigation';
import { useWallet } from '../context/WalletContext';
import { syncHeaderWalletState } from '../utils/domWalletSync';

export default function LandingPage() {
  const containerRef = useRef(null);
  const navigate = useNavigate();
  const wallet = useWallet();
  const { isConnected, isConnecting, shortAddress, connectBrowser, connectWalletConnect, openModal } = wallet;

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    // 1. Navigation clicks
    const cleanupNav = setupNavigation(root, navigate);

    // 2. Header wallet sync
    const cleanupHeader = syncHeaderWalletState(root, wallet, navigate);

    // 3. Shor Attack Simulation state
    let isShorAttackActive = false;
    let coreMeshRef = null;
    let particleCloudRef = null;

    const toggleShorAttack = () => {
      isShorAttackActive = !isShorAttackActive;
      const toggleBtn = root.querySelector('#shor-attack-toggle');
      const alertBox = root.querySelector('#shor-attack-alert');
      const latticeContainer = root.querySelector('#quantumLatticeContainer');

      if (isShorAttackActive) {
        if (toggleBtn) {
          toggleBtn.textContent = 'SIMULATE SHOR ATTACK: [ ON ]';
          toggleBtn.classList.remove('bg-black', 'text-[#E2FF00]', 'border-[#E2FF00]');
          toggleBtn.classList.add('bg-error', 'text-white', 'border-error');
        }
        if (alertBox) {
          alertBox.classList.remove('hidden');
          alertBox.classList.add('flex');
        }
        if (latticeContainer) {
          latticeContainer.classList.add('shor-active-pulse');
        }
        if (coreMeshRef && coreMeshRef.material) {
          coreMeshRef.material.color.setHex(0xba1a1a);
        }
        if (particleCloudRef && particleCloudRef.material) {
          particleCloudRef.material.color.setHex(0xff3333);
        }
      } else {
        if (toggleBtn) {
          toggleBtn.textContent = 'SIMULATE SHOR ATTACK: [ OFF ]';
          toggleBtn.classList.remove('bg-error', 'text-white', 'border-error');
          toggleBtn.classList.add('bg-black', 'text-[#E2FF00]', 'border-[#E2FF00]');
        }
        if (alertBox) {
          alertBox.classList.add('hidden');
          alertBox.classList.remove('flex');
        }
        if (latticeContainer) {
          latticeContainer.classList.remove('shor-active-pulse');
        }
        if (coreMeshRef && coreMeshRef.material) {
          coreMeshRef.material.color.setHex(0xE2FF00);
        }
        if (particleCloudRef && particleCloudRef.material) {
          particleCloudRef.material.color.setHex(0xE2FF00);
        }
      }
    };

    window.toggleShorAttack = toggleShorAttack;

    // 4. Three.js Quantum Lattice 3D Scene
    let animFrameId = null;
    let rendererInstance = null;
    const canvasContainer = root.querySelector('#threejs-quantum-container');
    
    if (canvasContainer && typeof window.THREE !== 'undefined') {
      canvasContainer.innerHTML = ''; // clear placeholder canvas
      const width = canvasContainer.clientWidth || 450;
      const height = canvasContainer.clientHeight || 480;

      const THREE = window.THREE;
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 1000);
      camera.position.z = 45;

      const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      renderer.setSize(width, height);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      canvasContainer.appendChild(renderer.domElement);
      rendererInstance = renderer;

      const quantumGroup = new THREE.Group();
      scene.add(quantumGroup);

      // Core Wireframe Icosahedron
      const coreGeo = new THREE.IcosahedronGeometry(12, 1);
      const wireMat = new THREE.MeshBasicMaterial({
        color: 0xE2FF00,
        wireframe: true,
        transparent: true,
        opacity: 0.65
      });
      const coreMesh = new THREE.Mesh(coreGeo, wireMat);
      coreMeshRef = coreMesh;
      quantumGroup.add(coreMesh);

      // Inner Nested Lattice
      const innerGeo = new THREE.OctahedronGeometry(7, 0);
      const innerMat = new THREE.MeshBasicMaterial({
        color: 0xFFFFFF,
        wireframe: true,
        transparent: true,
        opacity: 0.85
      });
      const innerMesh = new THREE.Mesh(innerGeo, innerMat);
      quantumGroup.add(innerMesh);

      // Orbit Rings
      const ringGeo1 = new THREE.RingGeometry(18, 18.2, 64);
      const ringMat1 = new THREE.MeshBasicMaterial({ color: 0x555555, side: THREE.DoubleSide });
      const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
      ring1.rotation.x = Math.PI / 2.3;
      quantumGroup.add(ring1);

      const ringGeo2 = new THREE.RingGeometry(24, 24.3, 64);
      const ringMat2 = new THREE.MeshBasicMaterial({ color: 0xE2FF00, side: THREE.DoubleSide, transparent: true, opacity: 0.5 });
      const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
      ring2.rotation.y = Math.PI / 3;
      quantumGroup.add(ring2);

      // Particle Cloud Nodes
      const particleCount = 200;
      const particlePositions = new Float32Array(particleCount * 3);
      const radius = 22;

      for (let i = 0; i < particleCount; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos((Math.random() * 2) - 1);
        const r = radius + (Math.random() - 0.5) * 8;
        particlePositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        particlePositions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
        particlePositions[i * 3 + 2] = r * Math.cos(phi);
      }

      const particleGeo = new THREE.BufferGeometry();
      particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));

      const particleMat = new THREE.PointsMaterial({
        color: 0xE2FF00,
        size: 0.9,
        transparent: true,
        opacity: 0.95
      });
      const particleCloud = new THREE.Points(particleGeo, particleMat);
      particleCloudRef = particleCloud;
      quantumGroup.add(particleCloud);

      // Mouse tracking
      let mouseX = 0, mouseY = 0, targetX = 0, targetY = 0;
      const onMouseMove = (e) => {
        const rect = canvasContainer.getBoundingClientRect();
        mouseX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        mouseY = -((e.clientY - rect.top) / rect.height - 0.5) * 2;
      };
      const onMouseLeave = () => { mouseX = 0; mouseY = 0; };
      canvasContainer.addEventListener('mousemove', onMouseMove);
      canvasContainer.addEventListener('mouseleave', onMouseLeave);

      const onResize = () => {
        if (!canvasContainer) return;
        const newW = canvasContainer.clientWidth || 450;
        const newH = canvasContainer.clientHeight || 480;
        camera.aspect = newW / newH;
        camera.updateProjectionMatrix();
        renderer.setSize(newW, newH);
      };
      window.addEventListener('resize', onResize);

      const clock = new THREE.Clock();
      const animate = () => {
        animFrameId = requestAnimationFrame(animate);
        const elapsedTime = clock.getElapsedTime();

        targetX += (mouseX - targetX) * 0.05;
        targetY += (mouseY - targetY) * 0.05;

        const speedMult = isShorAttackActive ? 2.8 : 1.0;
        quantumGroup.rotation.y = (elapsedTime * 0.22 + targetX * 0.5) * speedMult;
        quantumGroup.rotation.x = (Math.sin(elapsedTime * 0.15) * 0.2 + targetY * 0.35) * speedMult;

        coreMesh.rotation.y = -elapsedTime * 0.15 * speedMult;
        innerMesh.rotation.z = elapsedTime * 0.3 * speedMult;
        ring2.rotation.z = elapsedTime * 0.1 * speedMult;

        renderer.render(scene, camera);
      };
      animate();
    }

    // Real QMS Testnet RPC Telemetry (No fake random generators)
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

        const tickerElem = root.querySelector('#telemetry-ticker-stream');
        if (tickerElem && blockNum > 0) {
          tickerElem.textContent = `QMS TESTNET // BLOCK #${blockNum} • CHAIN ID: 19480 • SCHEME: W-OTS+ (NIST LVL1)`;
        }
        const heroLatency = root.querySelector('#hero-latency-val');
        if (heroLatency) heroLatency.textContent = `${latencyMs}MS`;

        const headerLatency = root.querySelector('#header-latency-val');
        if (headerLatency) headerLatency.textContent = `${latencyMs}ms`;

        const heroPeers = root.querySelector('#hero-peers-val');
        if (heroPeers && blockNum > 0) heroPeers.textContent = `#${blockNum}`;
      } catch {
        const tickerElem = root.querySelector('#telemetry-ticker-stream');
        if (tickerElem) {
          tickerElem.textContent = `QMS TESTNET (19480) • POST-QUANTUM W-OTS+ • ENTRYPOINT ONLINE`;
        }
      }
    };

    updateRealTelemetry();
    const telemetryInterval = setInterval(updateRealTelemetry, 10000);

    // 6. Micro-glitch Decoder Text
    const glitchTargets = root.querySelectorAll('.decode-glitch');
    const glyphs = 'ABCDEF0123456789%#@_/><[]';
    glitchTargets.forEach((el) => {
      const original = el.getAttribute('data-raw') || el.textContent;
      el.addEventListener('mouseenter', () => {
        let iterations = 0;
        const interval = setInterval(() => {
          el.innerText = original
            .split('')
            .map((char, index) => {
              if (index < iterations || char === ' ' || char === '[' || char === ']') return original[index];
              return glyphs[Math.floor(Math.random() * glyphs.length)];
            })
            .join('');
          if (iterations >= original.length) clearInterval(interval);
          iterations += 1;
        }, 22);
      });
    });

    // 7. Connect Button triggers the real global WalletModal
    const heroConnectBtn = root.querySelector('#heroConnectBtn');
    if (heroConnectBtn) {
      heroConnectBtn.addEventListener('click', (e) => {
        e.preventDefault();
        openModal();
      });
    }

    // 8. Cleanup
    return () => {
      cleanupNav();
      cleanupHeader();
      window.toggleShorAttack = undefined;
      clearInterval(telemetryInterval);
      if (animFrameId) cancelAnimationFrame(animFrameId);
      if (rendererInstance && rendererInstance.domElement && rendererInstance.domElement.parentNode) {
        rendererInstance.domElement.parentNode.removeChild(rendererInstance.domElement);
      }
    };
  }, [navigate, wallet, openModal]);

  return <div ref={containerRef} dangerouslySetInnerHTML={{ __html: landingHtml }} />;
}
