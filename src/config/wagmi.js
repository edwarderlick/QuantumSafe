import { scheduledHttp } from '../utils/rpcReads.js';
import { http, createConfig } from 'wagmi';
import { defineChain } from 'viem';
import { injected } from 'wagmi/connectors';
import { QueryClient } from '@tanstack/react-query';
import { getInjectedConnectorTarget } from '../utils/injectedWallets.js';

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

export const baseSepolia = defineChain({
  id: 84532,
  name: 'Base Sepolia',
  nativeCurrency: {
    name: 'Ether',
    symbol: 'ETH',
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: ['https://sepolia.base.org'],
    },
  },
  blockExplorers: {
    default: {
      name: 'BaseScan',
      url: 'https://sepolia.basescan.org',
    },
  },
});

export const arbitrumSepolia = defineChain({
  id: 421614,
  name: 'Arbitrum Sepolia',
  nativeCurrency: {
    name: 'Ether',
    symbol: 'ETH',
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: ['https://sepolia-rollup.arbitrum.io/rpc'],
    },
  },
  blockExplorers: {
    default: {
      name: 'Arbiscan',
      url: 'https://sepolia.arbiscan.io',
    },
  },
});

export const projectId =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_WALLETCONNECT_PROJECT_ID) || '';

const wcMetadata = {
  name: 'Quantum Safe Wallet',
  description: 'Post-quantum ready smart wallet on QMS Testnet, Base Sepolia, and Arbitrum Sepolia',
  url: typeof window !== 'undefined' ? window.location.origin : 'https://quantumsafe.finance',
  icons: ['https://quantumsafe.finance/icon.png'],
};

let walletConnectConnectorPromise;

export function getWalletConnectConnector() {
  if (!projectId) return Promise.reject(new Error('WalletConnect is not configured. Use an injected wallet or configure VITE_WALLETCONNECT_PROJECT_ID.'));
  if (!walletConnectConnectorPromise) {
    walletConnectConnectorPromise = import('wagmi/connectors').then(({ walletConnect }) =>
      walletConnect({
        projectId,
        showQrModal: true,
        metadata: wcMetadata,
      })
    );
  }
  return walletConnectConnectorPromise;
}

export const config = createConfig({
  chains: [qmsTestnet, baseSepolia, arbitrumSepolia],
  connectors: [
    injected({
      target() {
        return getInjectedConnectorTarget();
      },
      shimDisconnect: true,
    }),
  ],
  transports: {
    [qmsTestnet.id]: scheduledHttp(http,'https://rpc.testnet.qms.finance'),
    [baseSepolia.id]: scheduledHttp(http,'https://sepolia.base.org'),
    [arbitrumSepolia.id]: scheduledHttp(http,'https://sepolia-rollup.arbitrum.io/rpc'),
  },
  // EIP-6963 discovery is owned by src/utils/injectedWallets.js so the click
  // can call eth_requestAccounts on the exact provider the user picked.
  multiInjectedProviderDiscovery: false,
  pollingInterval: 12_000,
  syncConnectedChain: true,
});

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});
