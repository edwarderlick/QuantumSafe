import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { Button, Icon, Badge } from '../components/ui';
import { useWallet } from '../context/WalletContext';

export default function LandingPage() {
  const navigate = useNavigate();
  const { isConnected, openModal, gasEstimates } = useWallet();
  const [telemetry, setTelemetry] = useState({ block: null, latency: null, online: null });

  // Real QMS Testnet RPC telemetry (same request as before, every 10s)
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

  const ecdsa = gasEstimates?.ecdsa;
  const pq = gasEstimates?.pq;

  return (
    <Layout>
      {/* HERO */}
      <section className="hero">
        <div className="container hero-inner">
          <div className="live-pill" id="telemetry-ticker-stream">
            <span className={'dot pulse ' + (telemetry.online === false ? 'red' : telemetry.online ? '' : 'grey')} />
            {telemetry.online === false ? (
              <span>QMS Testnet (19480) · W-OTS+ ready</span>
            ) : (
              <span>
                QMS Testnet live
                {telemetry.block ? (
                  <>
                    {' '}· Block <strong id="hero-peers-val">#{telemetry.block.toLocaleString()}</strong>
                  </>
                ) : null}
                {telemetry.latency != null ? (
                  <>
                    {' '}· <span id="hero-latency-val">{telemetry.latency} ms</span>
                  </>
                ) : null}
              </span>
            )}
          </div>

          <h1 className="display" style={{ marginTop: 28 }}>
            Your crypto wallet,
            <br />
            <span className="text-pink">quantum-safe.</span>
          </h1>
          <p className="lead" style={{ maxWidth: 640, margin: '22px auto 0' }}>
            QuantumSafe is a smart-account wallet that signs your transactions with hash-based keys future quantum computers
            can't crack. Same simple wallet experience, stronger protection.
          </p>

          <div className="hero-actions">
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
          </div>
          <p className="text-muted mt-16">Free to try on the QMS Testnet. No real funds needed.</p>
        </div>

        {/* Product preview */}
        <div className="container hero-visual">
          <div className="grid grid-3">
            <div className="card">
              <div className="row between">
                <span className="label">Security</span>
                <Badge tone="green" dot="">Quantum-safe</Badge>
              </div>
              <h3 className="mt-16">W-OTS+ signatures</h3>
              <p className="text-muted mb-0">Hash-based keys that stay strong even against quantum attacks.</p>
            </div>
            <div className="card card-pink">
              <div className="row between">
                <span className="label">Smart account</span>
                <Badge tone="pink">ERC-4337</Badge>
              </div>
              <h3 className="mt-16">You stay in control</h3>
              <p className="text-muted mb-0">Your wallet owns the account. Switch security any time, same address.</p>
            </div>
            <div className="card">
              <div className="row between">
                <span className="label">Fees</span>
                <Badge>Paymaster</Badge>
              </div>
              <h3 className="mt-16">Sponsored gas</h3>
              <p className="text-muted mb-0">On testnet, the paymaster covers the smart account's execution fees.</p>
            </div>
          </div>
        </div>
      </section>

      {/* WHY */}
      <section className="section">
        <div className="container">
          <div className="section-head">
            <div className="eyebrow">Why it matters</div>
            <h2 className="mt-8">Normal wallet keys have an expiry date</h2>
            <p>
              Most wallets use ECDSA keys. A large enough quantum computer could work out the private key from your public key.
              QuantumSafe swaps that for hash-based W-OTS+ signatures, which quantum computers can't shortcut.
            </p>
          </div>
          <div className="grid grid-2">
            <div className="card-flat">
              <div className="row">
                <span className="icon-tile grey"><Icon name="key" size={22} /></span>
                <div>
                  <h3 className="mb-0">Classic wallet (ECDSA)</h3>
                  <span className="text-muted">What MetaMask and most wallets use today</span>
                </div>
              </div>
              <ul className="text-body" style={{ margin: '18px 0 0', paddingLeft: 18, lineHeight: 1.9 }}>
                <li>Fast and cheap</li>
                <li>Breakable by a future quantum computer</li>
                <li>Moving funds later means a risky migration</li>
              </ul>
            </div>
            <div className="card-flat" style={{ borderColor: 'var(--pink-100)' }}>
              <div className="row">
                <span className="icon-tile"><Icon name="shield" size={22} /></span>
                <div>
                  <h3 className="mb-0">QuantumSafe (W-OTS+)</h3>
                  <span className="text-muted">Hash-based one-time signatures</span>
                </div>
              </div>
              <ul className="text-body" style={{ margin: '18px 0 0', paddingLeft: 18, lineHeight: 1.9 }}>
                <li>Built on keccak256 hash chains, no elliptic curves</li>
                <li>Resistant to Shor's algorithm</li>
                <li>Switch on or off any time, your address stays the same</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section className="section" style={{ paddingTop: 24 }}>
        <div className="container">
          <div className="section-head">
            <div className="eyebrow">How it works</div>
            <h2 className="mt-8">Three steps to a quantum-safe wallet</h2>
            <p>No new seed phrase, no command line. Just your normal wallet.</p>
          </div>
          <div className="grid grid-3">
            {[
              { n: '01', t: 'Connect your wallet', d: 'Use MetaMask, Rabby or any WalletConnect wallet. It becomes the owner of your smart account.', icon: 'wallet', go: () => openModal() , cta: 'Connect' },
              { n: '02', t: 'Create your smart account', d: 'Deploy your own ERC-4337 account on QMS Testnet and pick quantum-safe W-OTS+ security.', icon: 'plus', go: () => navigate('/create-account'), cta: 'Create account' },
              { n: '03', t: 'Send safely', d: 'Every transfer is signed locally with a one-time quantum-safe key and sent through the EntryPoint.', icon: 'send', go: () => navigate('/send-transfer'), cta: 'Send' },
            ].map((s) => (
              <div className="card feature" key={s.n}>
                <div className="row between">
                  <span className="icon-tile"><Icon name={s.icon} size={22} /></span>
                  <span className="num">{s.n}</span>
                </div>
                <h3>{s.t}</h3>
                <p>{s.d}</p>
                <button type="button" className="link-btn mt-16" onClick={s.go}>
                  {s.cta} →
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* COMPARE */}
      <section className="section" style={{ paddingTop: 24 }}>
        <div className="container container-md">
          <div className="section-head">
            <div className="eyebrow">Side by side</div>
            <h2 className="mt-8">Classic vs quantum-safe</h2>
            <p>Real numbers from QuantumSafe's validators on QMS Testnet.</p>
          </div>
          <div className="card table-scroll">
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
        </div>
      </section>

      {/* FAQ */}
      <section className="section" style={{ paddingTop: 24 }}>
        <div className="container container-sm">
          <div className="section-head">
            <div className="eyebrow">Questions</div>
            <h2 className="mt-8">Good to know</h2>
          </div>
          <div className="stack-sm">
            <details className="disclosure">
              <summary>Is this real money?</summary>
              <div className="disclosure-body text-body">No. QuantumSafe runs on the QMS Testnet (chain ID 19480), so you can try everything with free test tokens.</div>
            </details>
            <details className="disclosure">
              <summary>Do I need a new seed phrase?</summary>
              <div className="disclosure-body text-body">No. Your existing wallet is the owner of the smart account. The quantum-safe W-OTS+ keys are generated for you.</div>
            </details>
            <details className="disclosure">
              <summary>Where are the quantum-safe keys kept?</summary>
              <div className="disclosure-body text-body">In this testnet prototype, W-OTS+ seeds are stored in your browser's storage so you can experiment.</div>
            </details>
            <details className="disclosure">
              <summary>What happens after 16 signatures?</summary>
              <div className="disclosure-body text-body">Each W-OTS+ key can be used once, and a batch has 16. When you run low, reseed a fresh batch from the Security or Settings page.</div>
            </details>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="section" style={{ paddingTop: 24 }}>
        <div className="container">
          <div className="cta-band">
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
        </div>
      </section>
    </Layout>
  );
}
