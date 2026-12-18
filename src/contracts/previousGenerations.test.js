import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ARBITRUM_SEPOLIA_CHAIN_ID,
  BASE_SEPOLIA_CHAIN_ID,
  CHAINS_CONFIG,
  FINDING_1_4_GENERATION,
  FINDING_5_GENERATION,
  FIRST_GENERATION_CONTRACTS,
  LEGACY_ENTRY_POINT,
  QMS_CHAIN_ID,
  getPreviousGenerationByEntryPoint,
  getPreviousGenerations,
  isKnownHashValidator,
  lookupPreviousGeneration,
} from './addresses.js';

const CHAINS = [QMS_CHAIN_ID, BASE_SEPOLIA_CHAIN_ID, ARBITRUM_SEPOLIA_CHAIN_ID];

describe('previous generations', () => {
  it('keeps the first-generation EntryPoint in the catalog on every chain', () => {
    for (const id of CHAINS) {
      const hit = lookupPreviousGeneration(LEGACY_ENTRY_POINT, id);
      assert.equal(hit.entryPoint.toLowerCase(), LEGACY_ENTRY_POINT.toLowerCase());
      assert.equal(hit.hashBasedValidator, FIRST_GENERATION_CONTRACTS.hashBasedValidator);
    }
  });

  it('does not treat the live CHAINS_CONFIG EntryPoint as retired', () => {
    for (const id of CHAINS) {
      const currentEp = CHAINS_CONFIG[id].contracts.entryPoint;
      const gens = getPreviousGenerations(id);
      assert.ok(gens.every((g) => g.entryPoint.toLowerCase() !== currentEp.toLowerCase()));
      assert.equal(getPreviousGenerationByEntryPoint(currentEp, id), null);
      assert.ok(gens.some((g) => g.entryPoint.toLowerCase() === LEGACY_ENTRY_POINT.toLowerCase()));
    }
  });

  it('matches a first-generation account to the first-generation validators', () => {
    const gen = getPreviousGenerationByEntryPoint(LEGACY_ENTRY_POINT, QMS_CHAIN_ID);
    assert.ok(gen);
    assert.equal(gen.ecdsaValidator, FIRST_GENERATION_CONTRACTS.ecdsaValidator);
    assert.equal(gen.hashBasedValidator, FIRST_GENERATION_CONTRACTS.hashBasedValidator);
    assert.equal(gen.accountFactory, FIRST_GENERATION_CONTRACTS.accountFactory);
  });

  it('catalogs the Finding 1/4 QMS and L2 addresses', () => {
    const qms = lookupPreviousGeneration(FINDING_1_4_GENERATION[QMS_CHAIN_ID].entryPoint, QMS_CHAIN_ID);
    assert.equal(qms.hashBasedValidator, '0x0ecfEf1baFDE2aDD35Eb64a753daa78d1CfE73D7');
    assert.equal(qms.entryPoint, '0xB284D272fCF50BC9CEDe0dCEA41bB7FD95298608');

    const base = lookupPreviousGeneration(
      FINDING_1_4_GENERATION[BASE_SEPOLIA_CHAIN_ID].entryPoint,
      BASE_SEPOLIA_CHAIN_ID
    );
    const arb = lookupPreviousGeneration(
      FINDING_1_4_GENERATION[ARBITRUM_SEPOLIA_CHAIN_ID].entryPoint,
      ARBITRUM_SEPOLIA_CHAIN_ID
    );
    assert.equal(base.hashBasedValidator, '0x2F1fb0fd90950FdB120542F7c5b5eB702632b889');
    assert.equal(arb.entryPoint, base.entryPoint);
  });

  it('treats Finding 5 as retired on QMS, Base Sepolia, and Arbitrum', () => {
    const qmsF5 = getPreviousGenerationByEntryPoint(FINDING_5_GENERATION[QMS_CHAIN_ID].entryPoint, QMS_CHAIN_ID);
    assert.ok(qmsF5);
    assert.equal(qmsF5.hashBasedValidator, FINDING_5_GENERATION[QMS_CHAIN_ID].hashBasedValidator);

    const arbF5 = getPreviousGenerationByEntryPoint(
      FINDING_5_GENERATION[ARBITRUM_SEPOLIA_CHAIN_ID].entryPoint,
      ARBITRUM_SEPOLIA_CHAIN_ID
    );
    assert.ok(arbF5);
    assert.equal(arbF5.entryPoint, FINDING_5_GENERATION[ARBITRUM_SEPOLIA_CHAIN_ID].entryPoint);

    const baseF5 = getPreviousGenerationByEntryPoint(
      FINDING_5_GENERATION[BASE_SEPOLIA_CHAIN_ID].entryPoint,
      BASE_SEPOLIA_CHAIN_ID
    );
    assert.ok(baseF5);
    assert.equal(baseF5.hashBasedValidator, FINDING_5_GENERATION[BASE_SEPOLIA_CHAIN_ID].hashBasedValidator);
    assert.notEqual(
      FINDING_5_GENERATION[BASE_SEPOLIA_CHAIN_ID].entryPoint.toLowerCase(),
      CHAINS_CONFIG[BASE_SEPOLIA_CHAIN_ID].contracts.entryPoint.toLowerCase()
    );
    const baseGens = getPreviousGenerations(BASE_SEPOLIA_CHAIN_ID);
    assert.equal(baseGens.length, 3);
  });

  it('recognizes hash validators from the current deploy and previous generations', () => {
    assert.equal(isKnownHashValidator(CHAINS_CONFIG[QMS_CHAIN_ID].contracts.hashBasedValidator, QMS_CHAIN_ID), true);
    assert.equal(isKnownHashValidator(FIRST_GENERATION_CONTRACTS.hashBasedValidator, QMS_CHAIN_ID), true);
    assert.equal(
      isKnownHashValidator(FINDING_1_4_GENERATION[QMS_CHAIN_ID].hashBasedValidator, QMS_CHAIN_ID),
      true
    );
    assert.equal(
      isKnownHashValidator(FINDING_5_GENERATION[QMS_CHAIN_ID].hashBasedValidator, QMS_CHAIN_ID),
      true
    );
    assert.equal(isKnownHashValidator('0x0000000000000000000000000000000000000001', QMS_CHAIN_ID), false);
  });
});
