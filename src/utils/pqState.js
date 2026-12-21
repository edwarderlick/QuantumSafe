/**
 * Compare HashBasedValidator on-chain state with this browser's WOTS ledger.
 * RPC reads live in accountService.fetchPqStateSnapshot.
 */

import { MAX_WOTS_LEAVES, isIncompleteSpentLedger, readSpentMap, summarizeSpentLeaves } from './spentLeaves.js';
import { findWotsBatchForRoot } from '../crypto/wots.js';
import { MAX_WOTS_BATCH } from '../crypto/seedStore.js';
import { hasBackupConfirmed } from '../crypto/seedSession.js';

function normRoot(value) {
  const s = String(value || '').trim().toLowerCase();
  if (!s || s === '0x' || /^0x0+$/.test(s)) return '';
  return s;
}

function spentCountFromMap(spentByIndex) {
  if (!spentByIndex || typeof spentByIndex !== 'object') return 0;
  return Object.keys(spentByIndex).filter((k) => spentByIndex[k]).length;
}

export function collectLocalPqLedger({
  chainId,
  account,
  validator,
  epoch = 0,
  onChainRoot = '',
  extraIds = [],
  onChainUsedFlags,
} = {}) {
  let ledgerDamaged = false;
  let spentByIndex = {};
  try {
    spentByIndex = readSpentMap(chainId, account, validator, epoch) || {};
  } catch {
    ledgerDamaged = true;
    spentByIndex = {};
  }
  const spentCount = spentCountFromMap(spentByIndex);
  const messageSpentCount = Object.values(spentByIndex).filter((rec) => rec?.purpose === 'eip1271' && !rec.blocked).length;
  const summary = Array.isArray(onChainUsedFlags) ? summarizeSpentLeaves(onChainUsedFlags, spentByIndex) : null;
  const ids = [account, ...(extraIds || [])].filter(Boolean);
  const match = onChainRoot ? findWotsBatchForRoot(onChainRoot, ids, MAX_WOTS_BATCH, chainId) : null;
  const localRoot = normRoot(match?.merkleRoot);
  return {
    batchNumber: match?.batchNumber ?? null,
    merkleRoot: localRoot || null,
    spentCount,
    messageSpentCount,
    ...(summary ? { messageLeaves: summary.messageLeaves, userOpLeaves: summary.userOpLeaves } : {}),
    remaining: Math.max(0, MAX_WOTS_LEAVES - spentCount),
    ledgerDamaged,
    spentLedgerMissing: isIncompleteSpentLedger(chainId, account),
    backupConfirmed: !!(account && hasBackupConfirmed(account, chainId)),
    seedFound: !!match,
  };
}

/**
 * Pure status: in-sync | attention | mismatch.
 * Codes: in-sync, ecdsa, root-mismatch, leaf-count-mismatch, incomplete-ledger, missing-seed.
 */
export function comparePqState({ onChain = {}, local = {} } = {}) {
  const mode = onChain.mode || 'unknown';
  const chainRoot = normRoot(onChain.merkleRoot);
  const localRoot = normRoot(local.merkleRoot);
  const usedLeaves = Number(onChain.usedLeaves) || 0;
  const spentCount = Number(local.spentCount) || 0;
  const messageLeaves = Math.min(spentCount, Math.max(0, Number(local.messageLeaves ?? local.messageSpentCount) || 0));
  const remainingOnChain =
    onChain.remainingLeaves == null ? MAX_WOTS_LEAVES - usedLeaves : Number(onChain.remainingLeaves);
  const remainingLocal = local.remaining == null ? MAX_WOTS_LEAVES - spentCount : Number(local.remaining);

  const base = {
    onChainUsed: usedLeaves,
    localSpent: spentCount,
    messageLeaves,
    remainingOnChain,
    remainingLocal,
    chainRoot,
    localRoot,
    epoch: Number(onChain.epoch) || 0,
    batchNumber: local.batchNumber ?? null,
    backupConfirmed: !!local.backupConfirmed,
  };

  if (mode !== 'pq' && mode !== 'hybrid') {
    return {
      ...base,
      status: 'in-sync',
      code: 'ecdsa',
      tone: 'amber',
      title: 'ECDSA is active',
      message:
        'This smart account is on classic ECDSA. Winternitz OTS leaves and Merkle roots apply after you switch validator.',
      action: 'switch',
    };
  }

  if (local.ledgerDamaged) {
    return {
      ...base,
      status: 'mismatch',
      code: 'incomplete-ledger',
      tone: 'red',
      title: 'Mismatch detected',
      message:
        'The local used-key log is damaged, so this browser will not sign. Restore a backup that includes the used-key record, then re-check.',
      action: 'restore',
    };
  }

  if (local.spentLedgerMissing) {
    return {
      ...base,
      status: 'attention',
      code: 'incomplete-ledger',
      tone: 'amber',
      title: 'Attention needed',
      message:
        'This browser is missing the used-key record (often after restoring an older backup). Restore a full backup or reseed a new batch before you send.',
      action: 'restore',
    };
  }

  if (chainRoot && localRoot && chainRoot !== localRoot) {
    return {
      ...base,
      status: 'mismatch',
      code: 'root-mismatch',
      tone: 'red',
      title: 'Mismatch detected',
      message:
        'The Merkle root in this browser does not match HashBasedValidator on this network. Restore the backup from the browser that turned on Winternitz OTS, or reseed a new batch.',
      action: 'restore',
    };
  }

  if (!local.seedFound || !localRoot) {
    return {
      ...base,
      status: 'attention',
      code: 'missing-seed',
      tone: 'amber',
      title: 'Attention needed',
      message:
        'Winternitz OTS is on-chain, but this browser does not have the matching encrypted seed. Restore a backup from the original origin, then re-check.',
      action: 'restore',
    };
  }

  if (messageLeaves > 0 && spentCount - messageLeaves === usedLeaves) {
    return {
      ...base, status: 'attention', code: 'offchain-messages', tone: 'info', title: 'Off-chain message signing',
      message: `${messageLeaves} signature${messageLeaves === 1 ? ' was' : 's were'} used for off-chain message signing. These leaves stay spent locally; view verification leaves the on-chain count unchanged.`,
      action: local.backupConfirmed ? null : 'backup',
    };
  }

  if (spentCount - messageLeaves !== usedLeaves) {
    const extraLocal = spentCount - messageLeaves > usedLeaves;
    return {
      ...base,
      status: 'mismatch',
      code: 'leaf-count-mismatch',
      tone: 'red',
      title: 'Mismatch detected',
      message: extraLocal
        ? `This browser marked ${spentCount} leaves spent${messageLeaves ? `, including ${messageLeaves} for off-chain message signing` : ''}, but the chain has used ${usedLeaves}. A pending signed UserOp may not have mined yet — resend it, or re-check after it lands.`
        : `The chain has used ${usedLeaves} leaves, but this browser only recorded ${spentCount - messageLeaves} corresponding transaction leaves. Restore a backup that includes the used-key record.`,
      action: extraLocal ? 'refresh' : 'restore',
    };
  }

  return {
    ...base,
    status: 'in-sync',
    code: 'in-sync',
    tone: 'green',
    title: 'In sync',
    message:
      'On-chain Merkle root, epoch, and used-leaf count match this browser’s Winternitz OTS ledger.',
    action: local.backupConfirmed ? null : 'backup',
  };
}
