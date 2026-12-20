/**
 * Saved send contacts. Stored in localStorage, strictly scoped per smart account.
 */

import { getAddress, isAddress } from 'viem';

export const ADDRESS_BOOK_KEY = 'quantumsafe_address_book';

let storageOverride = null;

export function setAddressBookStorage(storage) {
  storageOverride = storage || null;
}

function store() {
  if (storageOverride) return storageOverride;
  if (typeof localStorage === 'undefined') return null;
  return localStorage;
}

function bookError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function normAccount(account) {
  const raw = String(account || '').trim();
  if (!raw || !isAddress(raw, { strict: false })) return '';
  return raw.toLowerCase();
}

export function addressBookKey(account) {
  const acc = normAccount(account);
  if (!acc) return '';
  return `${ADDRESS_BOOK_KEY}_${acc}`;
}

function requireAccountKey(account) {
  const key = addressBookKey(account);
  if (!key) {
    throw bookError('ACCOUNT_REQUIRED', 'Create or connect a smart account before managing contacts.');
  }
  return key;
}

function readList(account) {
  const s = store();
  const key = addressBookKey(account);
  if (!s || !key) return [];
  try {
    const raw = s.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeList(account, items) {
  const s = store();
  const key = addressBookKey(account);
  if (!s || !key) return;
  try {
    s.setItem(key, JSON.stringify(items));
  } catch {
    /* quota */
  }
}

export function listContacts(account) {
  if (!addressBookKey(account)) return [];
  return readList(account)
    .filter((c) => c && c.address)
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')) || String(a.address).localeCompare(String(b.address)));
}

export function findContactByAddress(address, account) {
  if (!addressBookKey(account)) return null;
  let checksum;
  try {
    checksum = normalizeAddress(address);
  } catch {
    return null;
  }
  const key = checksum.toLowerCase();
  return listContacts(account).find((c) => String(c.address).toLowerCase() === key) || null;
}

function normalizeName(name) {
  const trimmed = String(name || '').trim().replace(/\s+/g, ' ');
  if (!trimmed) throw bookError('INVALID_NAME', 'Enter a name for this contact.');
  if (trimmed.length > 48) throw bookError('INVALID_NAME', 'Keep the contact name under 48 characters.');
  return trimmed;
}

function normalizeAddress(address) {
  const raw = String(address || '').trim().replace(/^0X/, '0x');
  if (!raw || !isAddress(raw, { strict: false })) {
    throw bookError('INVALID_ADDRESS', `"${address || ''}" is not a valid 42-character 0x address.`);
  }
  return getAddress(raw);
}

function newId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function addContact(entryInput, accountArg) {
  const acc = accountArg ?? entryInput?.account;
  requireAccountKey(acc);
  const trimmedName = normalizeName(entryInput?.name);
  const checksum = normalizeAddress(entryInput?.address);
  if (findContactByAddress(checksum, acc)) {
    throw bookError('DUPLICATE_ADDRESS', 'That address is already in your contacts.');
  }
  const entry = {
    id: newId(),
    name: trimmedName,
    address: checksum,
    createdAt: Date.now(),
  };
  writeList(acc, [...readList(acc), entry]);
  return entry;
}

export function renameContact(id, name, account) {
  requireAccountKey(account);
  const trimmedName = normalizeName(name);
  const items = readList(account);
  const idx = items.findIndex((c) => c && c.id === id);
  if (idx < 0) throw bookError('NOT_FOUND', 'That contact is not in your address book.');
  const next = { ...items[idx], name: trimmedName };
  items[idx] = next;
  writeList(account, items);
  return next;
}

export function deleteContact(id, account) {
  requireAccountKey(account);
  const items = readList(account);
  const next = items.filter((c) => c && c.id !== id);
  if (next.length === items.length) throw bookError('NOT_FOUND', 'That contact is not in your address book.');
  writeList(account, next);
  return next;
}

export function isSavedAddress(address, account) {
  return !!findContactByAddress(address, account);
}

export function mergeContactsFromBackup(entries, account) {
  if (!Array.isArray(entries) || !addressBookKey(account)) return { added: 0, skipped: 0 };
  let added = 0;
  let skipped = 0;
  for (const item of entries) {
    try {
      if (findContactByAddress(item?.address, account)) {
        skipped += 1;
        continue;
      }
      addContact({ name: item?.name, address: item?.address }, account);
      added += 1;
    } catch {
      skipped += 1;
    }
  }
  return { added, skipped };
}

/** Same first 4 and last 4 hex chars as a saved contact, different middle. */
export function findLookalikeContact(address, contactsOrAccount, maybeAccount) {
  let contacts = null;
  let account = maybeAccount;
  if (Array.isArray(contactsOrAccount)) {
    contacts = contactsOrAccount;
  } else if (typeof contactsOrAccount === 'string') {
    account = contactsOrAccount;
    contacts = listContacts(account);
  } else {
    return null;
  }
  let checksum;
  try {
    checksum = normalizeAddress(address);
  } catch {
    return null;
  }
  const hex = checksum.slice(2).toLowerCase();
  if (account && findContactByAddress(checksum, account)) return null;
  if (contacts.some((c) => {
    try {
      return normalizeAddress(c?.address).slice(2).toLowerCase() === hex;
    } catch {
      return false;
    }
  })) {
    return null;
  }
  const prefix = hex.slice(0, 4);
  const suffix = hex.slice(-4);
  for (const contact of contacts) {
    let other;
    try {
      other = normalizeAddress(contact.address).slice(2).toLowerCase();
    } catch {
      continue;
    }
    if (other === hex) continue;
    if (other.slice(0, 4) === prefix && other.slice(-4) === suffix) return contact;
  }
  return null;
}
