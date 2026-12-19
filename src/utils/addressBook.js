/**
 * Saved send contacts. Stored in localStorage (not scoped by chain).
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

function readList() {
  const s = store();
  if (!s) return [];
  try {
    const raw = s.getItem(ADDRESS_BOOK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeList(items) {
  const s = store();
  if (!s) return;
  try {
    s.setItem(ADDRESS_BOOK_KEY, JSON.stringify(items));
  } catch {
    /* quota */
  }
}

export function listContacts() {
  return readList()
    .filter((c) => c && c.address)
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')) || String(a.address).localeCompare(String(b.address)));
}

export function findContactByAddress(address) {
  let checksum;
  try {
    checksum = normalizeAddress(address);
  } catch {
    return null;
  }
  const key = checksum.toLowerCase();
  return listContacts().find((c) => String(c.address).toLowerCase() === key) || null;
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

export function addContact({ name, address }) {
  const trimmedName = normalizeName(name);
  const checksum = normalizeAddress(address);
  if (findContactByAddress(checksum)) {
    throw bookError('DUPLICATE_ADDRESS', 'That address is already in your contacts.');
  }
  const entry = {
    id: newId(),
    name: trimmedName,
    address: checksum,
    createdAt: Date.now(),
  };
  writeList([...readList(), entry]);
  return entry;
}

export function renameContact(id, name) {
  const trimmedName = normalizeName(name);
  const items = readList();
  const idx = items.findIndex((c) => c && c.id === id);
  if (idx < 0) throw bookError('NOT_FOUND', 'That contact is not in your address book.');
  const next = { ...items[idx], name: trimmedName };
  items[idx] = next;
  writeList(items);
  return next;
}

export function deleteContact(id) {
  const items = readList();
  const next = items.filter((c) => c && c.id !== id);
  if (next.length === items.length) throw bookError('NOT_FOUND', 'That contact is not in your address book.');
  writeList(next);
  return next;
}

export function isSavedAddress(address) {
  return !!findContactByAddress(address);
}
