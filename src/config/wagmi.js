import { http, createConfig } from 'wagmi';
import { defineChain } from 'viem';
import { injected, walletConnect } from 'wagmi/connectors';
import { QueryClient } from '@tanstack/react-query';

export const qmsTestnet = defineChain({
  id: 19480,
  name: 'QMS Testnet',
  nativeCurrency: {
    name: 'QMS',
    symbol: 'QMS',
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: ['https://rpc.testnet.qms.finance'],
    },
  },
  blockExplorers: {
    default: {
      name: 'QMS Scan',
      url: 'https://testnet.qmsscan.io',
    },
  },
});

export const projectId =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_WALLETCONNECT_PROJECT_ID) ||
  '82a3e381618373fba2f6e309f96ff6ed';

export const config = createConfig({
  chains: [qmsTestnet],
  connectors: [
    injected(),
    walletConnect({
      projectId,
      showQrModal: true,
      metadata: {
        name: 'QuantumSafe Smart Wallet',
        description: 'Post-Quantum Smart Wallet on QMS Testnet',
        url: typeof window !== 'undefined' ? window.location.origin : 'https://quantumsafe.finance',
        icons: ['https://quantumsafe.finance/icon.png'],
      },
    }),
  ],
  transports: {
    [qmsTestnet.id]: http('https://rpc.testnet.qms.finance'),
  },
});

export const queryClient = new QueryClient();
