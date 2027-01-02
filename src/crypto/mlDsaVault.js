import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js';
import { bytesToHex, hexToBytes } from 'viem';
import { encryptBytes, decryptBytes } from './seedVault.js';
import { readMlDsaRecords, writeMlDsaRecord } from './seedStore.js';
import { generateMlDsaKey, mlDsaKeyHash, signMlDsa } from './mlDsa.js';

const badBackup = () => Object.assign(new Error('This ML-DSA backup does not match its public key.'), {code:'BAD_BACKUP'});

export async function createEncryptedMlDsaKey({account,chainId,passphrase,iterations}) {
  const {publicKey,secretKey} = generateMlDsaKey();
  try {
    const record = {algorithm:'ML-DSA-44',publicKey:bytesToHex(publicKey),keyHash:mlDsaKeyHash(publicKey),enc:await encryptBytes(secretKey,passphrase,{iterations})};
    writeMlDsaRecord(account,chainId,record);
    return record;
  } finally { secretKey.fill(0); }
}

export function exportMlDsaRecords(ids,chainId) {
  return [...new Set(ids.filter(Boolean).map(id=>id.toLowerCase()))].flatMap(account=>readMlDsaRecords(account,chainId).map(record=>({account,...record})));
}

export function copyMlDsaRecords(from,to,chainId) {
  for(const record of readMlDsaRecords(from,chainId)) writeMlDsaRecord(to,chainId,record);
}

export async function validateMlDsaRecord(record,passphrase) {
  const secretKey = await decryptBytes(record?.enc,passphrase);
  try {
    const publicKey = ml_dsa44.getPublicKey(secretKey);
    if(record.algorithm!=='ML-DSA-44' || bytesToHex(publicKey)!==record.publicKey || mlDsaKeyHash(publicKey)!==record.keyHash) throw badBackup();
    return true;
  } finally { secretKey.fill(0); }
}

export async function prepareMlDsaPassphraseChange({ids,chainId,currentPassphrase,newPassphrase,iterations}) {
  const changed=[];
  for (const {account,...record} of exportMlDsaRecords(ids,chainId)) {
    await validateMlDsaRecord(record,currentPassphrase);
    const secretKey=await decryptBytes(record.enc,currentPassphrase);
    try { changed.push({account,...record,enc:await encryptBytes(secretKey,newPassphrase,{iterations})}); }
    finally {secretKey.fill(0);}
  }
  return changed;
}

export async function signFromMlDsaVault({account,chainId,keyHash,digest,passphrase}) {
  if(!passphrase) throw Object.assign(new Error('Unlock your encrypted signing vault first.'),{code:'SEED_LOCKED'});
  const record = readMlDsaRecords(account,chainId).find(r=>r.keyHash.toLowerCase()===keyHash.toLowerCase());
  if(!record) throw Object.assign(new Error('Restore the ML-DSA backup matching this account key.'),{code:'WOTS_SEED_MISSING'});
  const secretKey = await decryptBytes(record.enc,passphrase);
  try {
    if(bytesToHex(ml_dsa44.getPublicKey(secretKey))!==record.publicKey || mlDsaKeyHash(hexToBytes(record.publicKey))!==keyHash.toLowerCase()) throw badBackup();
    return signMlDsa(digest,secretKey);
  } finally { secretKey.fill(0); }
}
