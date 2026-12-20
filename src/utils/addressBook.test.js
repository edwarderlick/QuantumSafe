import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';
import {
  addContact,
  deleteContact,
  findContactByAddress,
  findLookalikeContact,
  isSavedAddress,
  listContacts,
  mergeContactsFromBackup,
  renameContact,
  setAddressBookStorage,
} from './addressBook.js';

class MemoryStorage {
  constructor() {
    this.m = new Map();
  }
  getItem(k) {
    return this.m.has(k) ? this.m.get(k) : null;
  }
  setItem(k, v) {
    this.m.set(k, String(v));
  }
  removeItem(k) {
    this.m.delete(k);
  }
}

const ADDR_A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const ADDR_B = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const ACCOUNT_A = '0x1111111111111111111111111111111111111111';
const ACCOUNT_B = '0x2222222222222222222222222222222222222222';

describe('address book', () => {
  beforeEach(() => {
    setAddressBookStorage(new MemoryStorage());
  });

  it('adds a checksummed contact and trims the name', () => {
    const entry = addContact({ name: '  Alice  Labs  ', address: ADDR_A }, ACCOUNT_A);
    assert.equal(entry.name, 'Alice Labs');
    assert.equal(entry.address, '0xaAaAaAaaAaAaAaaAaAAAAAAAAaaaAaAaAaaAaaAa');
    assert.equal(listContacts(ACCOUNT_A).length, 1);
    assert.equal(isSavedAddress(ADDR_A, ACCOUNT_A), true);
  });

  it('rejects an invalid address and an empty name', () => {
    assert.throws(() => addContact({ name: 'Bob', address: '0x123' }, ACCOUNT_A), /not a valid/);
    assert.throws(() => addContact({ name: '   ', address: ADDR_A }, ACCOUNT_A), /Enter a name/);
  });

  it('rejects a duplicate address', () => {
    addContact({ name: 'Alice', address: ADDR_A }, ACCOUNT_A);
    assert.throws(
      () => addContact({ name: 'Alice 2', address: '0xaAaAaAaaAaAaAaaAaAAAAAAAAaaaAaAaAaaAaaAa' }, ACCOUNT_A),
      /already in your contacts/
    );
  });

  it('renames and deletes a contact', () => {
    const a = addContact({ name: 'Alice', address: ADDR_A }, ACCOUNT_A);
    addContact({ name: 'Bob', address: ADDR_B }, ACCOUNT_A);
    const renamed = renameContact(a.id, '  Alicia  ', ACCOUNT_A);
    assert.equal(renamed.name, 'Alicia');
    assert.equal(findContactByAddress(ADDR_A, ACCOUNT_A).name, 'Alicia');
    deleteContact(a.id, ACCOUNT_A);
    assert.equal(listContacts(ACCOUNT_A).length, 1);
    assert.equal(listContacts(ACCOUNT_A)[0].name, 'Bob');
    assert.equal(isSavedAddress(ADDR_A, ACCOUNT_A), false);
  });

  it('flags a lookalike address with the same first and last 4 hex chars', () => {
    addContact({ name: 'Alice', address: ADDR_A }, ACCOUNT_A);
    const poison = '0xaaaabbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbaaaa';
    const hit = findLookalikeContact(poison, ACCOUNT_A);
    assert.equal(hit.name, 'Alice');
    assert.equal(findLookalikeContact(ADDR_A, ACCOUNT_A), null);
    const other = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    assert.equal(findLookalikeContact(other, ACCOUNT_A), null);
  });

  it('merges address-book entries from a backup without overwriting locals', () => {
    addContact({ name: 'Alice', address: ADDR_A }, ACCOUNT_A);
    const stats = mergeContactsFromBackup(
      [
        { name: 'Alice clone', address: ADDR_A },
        { name: 'Bob', address: ADDR_B },
        { name: 'Bad', address: '0x123' },
      ],
      ACCOUNT_A
    );
    assert.equal(stats.added, 1);
    assert.equal(stats.skipped, 2);
    assert.equal(findContactByAddress(ADDR_A, ACCOUNT_A).name, 'Alice');
    assert.equal(findContactByAddress(ADDR_B, ACCOUNT_A).name, 'Bob');
  });

  it('scopes contacts strictly per smart account and never leaks when account is missing', () => {
    assert.deepEqual(listContacts(), []);
    assert.equal(findContactByAddress(ADDR_A), null);
    assert.equal(findLookalikeContact(ADDR_A), null);
    assert.throws(() => addContact({ name: 'Alice', address: ADDR_A }), /smart account/i);

    const a = addContact({ name: 'Alice A', address: ADDR_A }, ACCOUNT_A);
    assert.equal(listContacts(ACCOUNT_A).length, 1);
    assert.deepEqual(listContacts(ACCOUNT_B), []);
    assert.equal(findContactByAddress(ADDR_A, ACCOUNT_B), null);
    assert.equal(findLookalikeContact('0xaaaabbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbaaaa', ACCOUNT_B), null);

    // Same address can be added independently on Account B with a different name.
    addContact({ name: 'Alice B', address: ADDR_A }, ACCOUNT_B);
    assert.equal(findContactByAddress(ADDR_A, ACCOUNT_A).name, 'Alice A');
    assert.equal(findContactByAddress(ADDR_A, ACCOUNT_B).name, 'Alice B');

    // Deleting on Account A does not touch Account B.
    deleteContact(a.id, ACCOUNT_A);
    assert.equal(listContacts(ACCOUNT_A).length, 0);
    assert.equal(listContacts(ACCOUNT_B).length, 1);
  });
});
