
    // Shor Attack Simulation State and Controller
    let isShorAttackActive = false;
    let coreMeshRef = null;
    let particleCloudRef = null;

    function toggleShorAttack() {
      isShorAttackActive = !isShorAttackActive;
      const toggleBtn = document.getElementById('shor-attack-toggle');
      const alertBox = document.getElementById('shor-attack-alert');
      const latticeContainer = document.getElementById('quantumLatticeContainer');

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
    }

    // Three.js interactive 3D quantum lattice / cryptographic sphere with particle field
    (function initThreeQuantumLattice() {
      const container = document.getElementById('threejs-quantum-container');
      if (!container || typeof THREE === 'undefined') return;

      const width = container.clientWidth || 450;
      const height = container.clientHeight || 480;

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 1000);
      camera.position.z = 45;

      const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      renderer.setSize(width, height);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      container.appendChild(renderer.domElement);

      // Group to hold quantum structures
      const quantumGroup = new THREE.Group();
      scene.add(quantumGroup);

      // 1. Central Core: Wireframe Icosahedron with neon yellow points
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

      // 2. Inner Nested Lattice (Dark / High Contrast)
      const innerGeo = new THREE.OctahedronGeometry(7, 0);
      const innerMat = new THREE.MeshBasicMaterial({
        color: 0xFFFFFF,
        wireframe: true,
        transparent: true,
        opacity: 0.85
      });
      const innerMesh = new THREE.Mesh(innerGeo, innerMat);
      quantumGroup.add(innerMesh);

      // 3. Surrounding Concentric Orbit Rings (Industrial Brutalist Target)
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

      // 4. Lattice Nodes (Points in space)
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
      let mouseX = 0;
      let mouseY = 0;
      let targetX = 0;
      let targetY = 0;

      container.addEventListener('mousemove', (e) => {
        const rect = container.getBoundingClientRect();
        mouseX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        mouseY = -((e.clientY - rect.top) / rect.height - 0.5) * 2;
      });

      container.addEventListener('mouseleave', () => {
        mouseX = 0;
        mouseY = 0;
      });

      // Resize handler
      window.addEventListener('resize', () => {
        if (!container) return;
        const newW = container.clientWidth || 450;
        const newH = container.clientHeight || 480;
        camera.aspect = newW / newH;
        camera.updateProjectionMatrix();
        renderer.setSize(newW, newH);
      });

      // Animation loop
      let clock = new THREE.Clock();

      function animate() {
        requestAnimationFrame(animate);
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
      }
      animate();
    })();

    // Random hex generator helper
    function getRandHex(len) {
      let result = '';
      const chars = '0123456789abcdef';
      for (let i = 0; i < len; i++) {
        result += chars[Math.floor(Math.random() * chars.length)];
      }
      return result;
    }

    // Live Random Hex & Telemetry Cycling Script (Every 650ms)
    setInterval(() => {
      // 1. SLH-DSA HASH cycling
      const slhElem = document.getElementById('slh-dsa-hash-val');
      if (slhElem) {
        slhElem.textContent = '0x' + getRandHex(4).toUpperCase() + '...' + getRandHex(4).toUpperCase();
      }

      // 2. Merkle Root / Telemetry Ticker stream
      const tickerElem = document.getElementById('telemetry-ticker-stream');
      if (tickerElem) {
        const rootHex = getRandHex(8);
        const tailHex = getRandHex(4);
        const depth = 60 + Math.floor(Math.random() * 8);
        tickerElem.textContent = `0x${rootHex}...${tailHex} • MERKLE_DEPTH: ${depth} • COLLISION_PROB: 2^-256`;
      }

      // 3. Marquee stream updates
      const marquee1 = document.getElementById('marquee-stream-1');
      const marquee2 = document.getElementById('marquee-stream-2');
      const epochNum = 84910 + Math.floor(Math.random() * 3);
      const marqueeText = `[ LIVE_FEED // EPOCH_${epochNum}: 0x${getRandHex(8)}...BLAKE3 // MERKLE_TREE_ROOT: 0x${getRandHex(8)} // NIST_FIPS_205_READY // ML-DSA-87 HARDENED ]`;
      if (marquee1) marquee1.textContent = marqueeText;
      if (marquee2) marquee2.textContent = marqueeText;

      // 4. State Vector & Entropy fluctuations
      const stateElem = document.getElementById('state-vector-readout');
      if (stateElem) {
        const v1 = (0.705 + Math.random() * 0.005).toFixed(3);
        const v2 = (0.705 + Math.random() * 0.005).toFixed(3);
        stateElem.textContent = `|Ψ⟩ = ${v1}|00⟩ + ${v2}|11⟩`;
      }

      const entropyElem = document.getElementById('entropy-cycle-readout');
      if (entropyElem) {
        const dh = (1.9830 + Math.random() * 0.0030).toFixed(4);
        entropyElem.textContent = `ΔH = ${dh} bit/op`;
      }

      const shorDevElem = document.getElementById('shor-deviation-readout');
      if (shorDevElem) {
        const eps = (0.00010 + Math.random() * 0.00005).toFixed(5);
        shorDevElem.textContent = `σ < ${eps} ε`;
      }

      // 5. Lattice frequency jitter (94.28 + random digit)
      const freqElem = document.getElementById('lattice-freq-readout');
      if (freqElem) {
        const jitter = Math.floor(Math.random() * 99);
        freqElem.textContent = `94.28${jitter < 10 ? '0' + jitter : jitter} GHz`;
      }

      // 6. Latency & Peers variation
      const heroLatency = document.getElementById('hero-latency-val');
      if (heroLatency) {
        heroLatency.textContent = `${398 + Math.floor(Math.random() * 7)}MS`;
      }
      const heroPeers = document.getElementById('hero-peers-val');
      if (heroPeers) {
        heroPeers.textContent = `${1480 + Math.floor(Math.random() * 5)}`;
      }
      const headerLatency = document.getElementById('header-latency-val');
      if (headerLatency) {
        headerLatency.textContent = `${11 + Math.floor(Math.random() * 3)}ms`;
      }
    }, 650);

    // Micro-glitch Decoder Text Effect
    const glitchTargets = document.querySelectorAll('.decode-glitch');
    const glyphs = 'ABCDEF0123456789%#@_/><[]';
    glitchTargets.forEach(el => {
      const original = el.getAttribute('data-raw') || el.textContent;
      el.addEventListener('mouseenter', () => {
        let iterations = 0;
        const interval = setInterval(() => {
          el.innerText = original.split('').map((char, index) => {
            if (index < iterations || char === ' ' || char === '[' || char === ']') return original[index];
            return glyphs[Math.floor(Math.random() * glyphs.length)];
          }).join('');
          if (iterations >= original.length) clearInterval(interval);
          iterations += 1;
        }, 22);
      });
    });

    // Micro-interactions for Engine Switcher
    const engineData = {
      ecdsa: {
        type: 'TYPE: CLASSICAL_SECP256K1',
        hash: 'MODULE_HASH: 0x48a1...f09e (STANDARD ETHEREUM)',
        cost: 'GAS_ESTIMATE: ~21,400 GAS',
        security: 'SECURITY_POSTURE: VULNERABLE TO 2048-QUBIT SYSTEM'
      },
      wots: {
        type: 'TYPE: POST-QUANTUM_W-OTS+',
        hash: 'MODULE_HASH: 0x90fc...33b1 (WINIFRED_CHAIN_MERKLE)',
        cost: 'GAS_ESTIMATE: ~94,200 GAS [PAYMASTER SPONSORED]',
        security: 'SECURITY_POSTURE: RESISTANT (COLLISION INFEASIBLE)'
      },
      sphincs: {
        type: 'TYPE: NIST_STANDARDIZED_SLH-DSA',
        hash: 'MODULE_HASH: 0xee44...8812 (STATELESS HASH TREE)',
        cost: 'GAS_ESTIMATE: ~182,000 GAS [PAYMASTER SPONSORED]',
        security: 'SECURITY_POSTURE: HIGHEST CERTIFICATION (FIPS 205)'
      }
    };

    const tabs = document.querySelectorAll('.engine-tab');
    const readoutType = document.getElementById('readoutType');
    const readoutHash = document.getElementById('readoutHash');
    const readoutCost = document.getElementById('readoutCost');
    const readoutSecurity = document.getElementById('readoutSecurity');

    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        tabs.forEach(t => {
          t.classList.remove('bg-primary', 'text-on-primary');
          t.classList.add('bg-surface-container-highest', 'text-primary');
        });
        tab.classList.remove('bg-surface-container-highest');
        tab.classList.add('bg-primary', 'text-on-primary');

        const engine = tab.getAttribute('data-engine');
        if (engineData[engine]) {
          readoutType.textContent = engineData[engine].type;
          readoutHash.textContent = engineData[engine].hash;
          readoutCost.textContent = engineData[engine].cost;
          readoutSecurity.textContent = engineData[engine].security;
        }
      });
    });

    // Wallet Modal Logic
    const modal = document.getElementById('connectModal');
    const heroConnectBtn = document.getElementById('heroConnectBtn');
    const closeModalBtn = document.getElementById('closeModalBtn');
    const walletStatusBox = document.getElementById('walletStatusBox');

    function openModal() {
      modal.classList.remove('hidden');
      modal.classList.add('flex');
    }

    function closeModal() {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }

    if (heroConnectBtn) heroConnectBtn.addEventListener('click', openModal);
    if (closeModalBtn) closeModalBtn.addEventListener('click', closeModal);

    document.querySelectorAll('.wallet-trigger-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const walletName = btn.getAttribute('data-wallet');
        walletStatusBox.innerHTML = `<span>LINKED: ${walletName.toUpperCase()}</span><span class="font-bold text-secondary">[ ACTIVE ]</span>`;
      });
    });

    document.querySelectorAll('.modal-connect-action').forEach(btn => {
      btn.addEventListener('click', () => {
        const prov = btn.getAttribute('data-provider');
        walletStatusBox.innerHTML = `<span>LINKED: ${prov.toUpperCase()}</span><span class="font-bold text-secondary">[ ACTIVE ]</span>`;
        closeModal();
      });
    });
  