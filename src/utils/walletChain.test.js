import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseHexChainId,
  resolveWalletChainId,
  shouldDropStaleConnect,
  walletIsOnEnabledChain,
  walletNetworkLabel,
} from './walletChain.js';

test('Ethereum Mainnet is not a supported wallet chain', () => {
  const walletChainId = resolveWalletChainId({
    isConnected: true,
    accountChainId: 1,
    configuredChainId: 19480,
  });
  assert.equal(walletChainId, 1);
  assert.equal(walletIsOnEnabledChain({ isConnected: true, walletChainId }), false);
  assert.equal(walletNetworkLabel(1), 'Ethereum Mainnet');
});

test('QMS Testnet, Base Sepolia, and Arbitrum Sepolia match live supported ids', () => {
  assert.equal(walletIsOnEnabledChain({ isConnected: true, walletChainId: 19480 }), true);
  assert.equal(walletIsOnEnabledChain({ isConnected: true, walletChainId: 84532 }), false);
  assert.equal(walletIsOnEnabledChain({ isConnected: true, walletChainId: 421614 }), false);
  assert.equal(walletNetworkLabel(84532), 'Base Sepolia');
  assert.equal(walletNetworkLabel(421614), 'Arbitrum Sepolia');
});

test('falls back to the connected provider when wagmi hides an unconfigured chain', () => {
  const walletChainId = resolveWalletChainId({
    isConnected: true,
    accountChainId: undefined,
    providerChainId: '0x1',
    configuredChainId: 19480,
  });
  assert.equal(walletChainId, 1);
  assert.equal(parseHexChainId('0x4c18'), 19480);
  assert.equal(walletIsOnEnabledChain({ isConnected: true, walletChainId: 19480 }), true);
});

test('does not treat the wagmi default as the wallet chain while connected', () => {
  const walletChainId = resolveWalletChainId({
    isConnected: true,
    configuredChainId: 19480,
  });
  assert.equal(walletChainId, 0);
  assert.equal(walletIsOnEnabledChain({ isConnected: true, walletChainId }), false);
});

test('a cancelled connect disconnects only its own late success', () => {
  assert.equal(shouldDropStaleConnect({
    connectedThisAttempt: true,
    attemptEpoch: 1,
    currentEpoch: 2,
    connectingEpoch: 1,
    lastSuccessfulEpoch: 0,
  }), true);
  assert.equal(shouldDropStaleConnect({
    connectedThisAttempt: true,
    attemptEpoch: 1,
    currentEpoch: 3,
    connectingEpoch: 3,
    lastSuccessfulEpoch: 0,
  }), false);
  assert.equal(shouldDropStaleConnect({
    connectedThisAttempt: true,
    attemptEpoch: 1,
    currentEpoch: 3,
    connectingEpoch: 0,
    lastSuccessfulEpoch: 3,
  }), false);
  assert.equal(shouldDropStaleConnect({
    connectedThisAttempt: false,
    attemptEpoch: 1,
    currentEpoch: 2,
  }), false);
});
