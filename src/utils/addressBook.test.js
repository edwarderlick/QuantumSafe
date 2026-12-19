import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';
import {
  addContact,
  deleteContact,
  findContactByAddress,
  isSavedAddress,
  listContacts,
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

describe('address book', () => {
  beforeEach(() => {
    setAddressBookStorage(new MemoryStorage());
  });

  it('adds a checksummed contact and trims the name', () => {
    const entry = addContact({ name: '  Alice  Labs  ', address: ADDR_A });
    assert.equal(entry.name, 'Alice Labs');
    assert.equal(entry.address, '0xaAaAaAaaAaAaAaaAaAAAAAAAAaaaAaAaAaaAaaAa');
    assert.equal(listContacts().length, 1);
    assert.equal(isSavedAddress(ADDR_A), true);
  });

  it('rejects an invalid address and an empty name', () => {
    assert.throws(() => addContact({ name: 'Bob', address: '0x123' }), /not a valid/);
    assert.throws(() => addContact({ name: '   ', address: ADDR_A }), /Enter a name/);
  });

  it('rejects a duplicate address', () => {
    addContact({ name: 'Alice', address: ADDR_A });
    assert.throws(
      () => addContact({ name: 'Alice 2', address: '0xaAaAaAaaAaAaAaaAaAAAAAAAAaaaAaAaAaaAaaAa' }),
      /already in your contacts/
    );
  });

  it('renames and deletes a contact', () => {
    const a = addContact({ name: 'Alice', address: ADDR_A });
    addContact({ name: 'Bob', address: ADDR_B });
    const renamed = renameContact(a.id, '  Alicia  ');
    assert.equal(renamed.name, 'Alicia');
    assert.equal(findContactByAddress(ADDR_A).name, 'Alicia');
    deleteContact(a.id);
    assert.equal(listContacts().length, 1);
    assert.equal(listContacts()[0].name, 'Bob');
    assert.equal(isSavedAddress(ADDR_A), false);
  });
});
