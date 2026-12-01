import test from 'node:test';
import assert from 'node:assert/strict';
import { LuxuryRealmsHyperLogLog } from './hyperloglog.js';

test('constructor validates precision and hashBits configuration', () => {
  const defaultHll = new LuxuryRealmsHyperLogLog();
  assert.equal(defaultHll.precision, 12);
  assert.equal(defaultHll.hashBits, 64);
  assert.equal(defaultHll.registerCount, 4096);

  const shorthandHll = new LuxuryRealmsHyperLogLog(6);
  assert.equal(shorthandHll.precision, 6);
  assert.equal(shorthandHll.registerCount, 64);

  assert.throws(() => new LuxuryRealmsHyperLogLog({ precision: 3 }), RangeError);
  assert.throws(() => new LuxuryRealmsHyperLogLog({ precision: 17 }), RangeError);
  assert.throws(() => new LuxuryRealmsHyperLogLog({ precision: 8.5 }), RangeError);
  assert.throws(() => new LuxuryRealmsHyperLogLog({ hashBits: 128 }), RangeError);
});

test('countLeadingZeros handles 32-bit numbers, 64-bit BigInts, and rejects invalid inputs', () => {
  const hll = new LuxuryRealmsHyperLogLog();

  assert.equal(hll.countLeadingZeros(0), 32);
  assert.equal(hll.countLeadingZeros(1), 31);
  assert.equal(hll.countLeadingZeros(0x80000000), 0);
  assert.equal(hll.countLeadingZeros(0x40000000), 1);
  assert.equal(hll.countLeadingZeros(0x00f00000), 8);
  assert.equal(hll.countLeadingZeros(0x000000ff), 24);

  assert.equal(hll.countLeadingZeros(0n), 64);
  assert.equal(hll.countLeadingZeros(1n), 63);
  assert.equal(hll.countLeadingZeros(1n << 63n), 0);
  assert.equal(hll.countLeadingZeros(1n << 32n), 31);
  assert.equal(hll.countLeadingZeros(1n << 31n), 32);
  assert.equal(hll.countLeadingZeros(0x0000ffff00000000n), 16);

  assert.throws(() => hll.countLeadingZeros('0x1234'), TypeError);
  assert.throws(() => hll.countLeadingZeros(Number.NaN), TypeError);
  assert.throws(() => hll.countLeadingZeros(null), TypeError);
});

test('hashing uniformity across 64 buckets for both 64-bit and 32-bit hashers', () => {
  for (const hashBits of [64, 32]) {
    const hll = new LuxuryRealmsHyperLogLog({ precision: 6, hashBits });
    const buckets = new Uint32Array(64);
    const sampleSize = 12800; // Expected 200 items per bucket
    const shift64 = BigInt(64 - 6);

    for (let i = 0; i < sampleSize; i++) {
      const key = `charter-concierge-session-${i}`;
      const bucket =
        hashBits === 64
          ? Number(hll.hash64(key) >> shift64)
          : hll.hash32(key) >>> (32 - 6);
      buckets[bucket] += 1;
    }

    const expected = sampleSize / 64;
    let chiSquared = 0;
    let minCount = Infinity;
    let maxCount = 0;

    for (let b = 0; b < 64; b++) {
      const count = buckets[b];
      if (count < minCount) minCount = count;
      if (count > maxCount) maxCount = count;
      chiSquared += ((count - expected) ** 2) / expected;
    }

    assert.ok(minCount > 130, `${hashBits}-bit min bucket count (${minCount}) too low`);
    assert.ok(maxCount < 270, `${hashBits}-bit max bucket count (${maxCount}) too high`);
    assert.ok(
      chiSquared < 105,
      `${hashBits}-bit chi-squared (${chiSquared.toFixed(2)}) exceeds uniformity bound`
    );
  }

  const hll = new LuxuryRealmsHyperLogLog();
  assert.notEqual(hll.hash64(42), hll.hash64('42'));
  assert.notEqual(hll.hash32(null), hll.hash32('null'));
});

test('register maximum preservation and duplicate stream idempotency', () => {
  const hll = new LuxuryRealmsHyperLogLog({ precision: 6 });
  let snapshot = new Uint8Array(hll.registers);

  for (let i = 0; i < 500; i++) {
    const res = hll.add(`vip-guest-token-${i}`);
    assert.ok(res.rank >= 1, 'Rank rho(w) must be at least 1');

    for (let r = 0; r < hll.registerCount; r++) {
      assert.ok(
        hll.registers[r] >= snapshot[r],
        `Register ${r} decreased from ${snapshot[r]} to ${hll.registers[r]}`
      );
    }
    snapshot = new Uint8Array(hll.registers);
  }

  const estimateBeforeDuplicates = hll.estimateCardinality();

  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < 500; i++) {
      const res = hll.add(`vip-guest-token-${i}`);
      assert.equal(res.updated, false, 'Duplicate token must never lower or alter register');
    }
  }

  assert.deepEqual(hll.registers, snapshot);
  assert.equal(hll.estimateCardinality(), estimateBeforeDuplicates);
});

test('known stream cardinality accuracy stays within 5% error bounds', () => {
  const empty = new LuxuryRealmsHyperLogLog();
  assert.equal(empty.estimateCardinality(), 0);

  for (const hashBits of [64, 32]) {
    for (const targetCardinality of [500, 2500, 10000, 25000]) {
      const hll = new LuxuryRealmsHyperLogLog({ precision: 12, hashBits });
      for (let i = 0; i < targetCardinality; i++) {
        hll.add(`aura-realm-${hashBits}-${targetCardinality}-${i}`);
      }

      const estimated = hll.estimateCardinality();
      const relativeError = Math.abs(estimated - targetCardinality) / targetCardinality;
      assert.ok(
        relativeError <= 0.05,
        `Expected <= 5% error for N=${targetCardinality} (${hashBits}-bit), got est=${estimated} (${(relativeError * 100).toFixed(2)}%)`
      );
    }
  }

  // Heavy duplicate stream: 20,000 events with 5,000 unique concierge IDs
  const dupHll = new LuxuryRealmsHyperLogLog({ precision: 12, hashBits: 64 });
  for (let i = 0; i < 20000; i++) {
    dupHll.add(`jet-charter-id-${i % 5000}`);
  }
  const dupEstimate = dupHll.estimateCardinality();
  const dupError = Math.abs(dupEstimate - 5000) / 5000;
  assert.ok(
    dupError <= 0.05,
    `Duplicate-heavy stream error ${(dupError * 100).toFixed(2)}% exceeded 5% (est=${dupEstimate})`
  );
});

test('mergeRegisters preserves element-wise max, idempotency, and commutativity', () => {
  const sketchA = new LuxuryRealmsHyperLogLog({ precision: 12, hashBits: 64 });
  const sketchB = new LuxuryRealmsHyperLogLog({ precision: 12, hashBits: 64 });
  const unionReference = new LuxuryRealmsHyperLogLog({ precision: 12, hashBits: 64 });

  for (let i = 0; i < 3000; i++) {
    const item = `shared-or-a-${i}`;
    sketchA.add(item);
    unionReference.add(item);
  }
  for (let i = 2000; i < 6000; i++) {
    const item = `shared-or-a-${i}`;
    sketchB.add(item);
    unionReference.add(item);
  }

  const mergedAB = new LuxuryRealmsHyperLogLog({ precision: 12, hashBits: 64 })
    .mergeRegisters(sketchA)
    .mergeRegisters(sketchB);
  const mergedBA = new LuxuryRealmsHyperLogLog({ precision: 12, hashBits: 64 })
    .mergeRegisters(sketchB)
    .mergeRegisters(sketchA);

  assert.deepEqual(mergedAB.registers, unionReference.registers);
  assert.deepEqual(mergedBA.registers, unionReference.registers);

  // Merge idempotency: merging same sketch repeatedly leaves registers & estimate unchanged
  const snapshot = new Uint8Array(mergedAB.registers);
  const estBefore = mergedAB.estimateCardinality();
  mergedAB.mergeRegisters(sketchA);
  mergedAB.mergeRegisters(sketchB);
  mergedAB.mergeRegisters(mergedAB);

  assert.deepEqual(mergedAB.registers, snapshot);
  assert.equal(mergedAB.estimateCardinality(), estBefore);
  assert.ok(Math.abs(estBefore - 6000) / 6000 <= 0.05);

  // Incompatible sketch validation
  const diffPrecision = new LuxuryRealmsHyperLogLog({ precision: 10, hashBits: 64 });
  const diffHashBits = new LuxuryRealmsHyperLogLog({ precision: 12, hashBits: 32 });
  assert.throws(() => mergedAB.mergeRegisters(diffPrecision), RangeError);
  assert.throws(() => mergedAB.mergeRegisters(diffHashBits), RangeError);
  assert.throws(() => mergedAB.mergeRegisters(null), TypeError);
});
