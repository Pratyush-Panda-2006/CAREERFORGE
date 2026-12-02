import test from 'node:test';
import assert from 'node:assert/strict';
import { PetAdoptionHavenHyperLogLog } from './hyperloglog.js';

test('constructor validates precision and hashBits parameters', () => {
  assert.throws(() => new PetAdoptionHavenHyperLogLog({ precision: 3 }), RangeError);
  assert.throws(() => new PetAdoptionHavenHyperLogLog({ precision: 17 }), RangeError);
  assert.throws(() => new PetAdoptionHavenHyperLogLog({ precision: 10.5 }), RangeError);
  assert.throws(() => new PetAdoptionHavenHyperLogLog({ hashBits: 128 }), RangeError);

  const defaultHll = new PetAdoptionHavenHyperLogLog();
  assert.equal(defaultHll.precision, 12);
  assert.equal(defaultHll.hashBits, 64);
  assert.equal(defaultHll.registerCount, 4096);
});

test('countLeadingZeros handles 32-bit numbers, 64-bit BigInts, and rejects invalid inputs', () => {
  const hll = new PetAdoptionHavenHyperLogLog();

  // 32-bit unsigned numbers
  assert.equal(hll.countLeadingZeros(0), 32);
  assert.equal(hll.countLeadingZeros(1), 31);
  assert.equal(hll.countLeadingZeros(0x80000000), 0);
  assert.equal(hll.countLeadingZeros(0x40000000), 1);
  assert.equal(hll.countLeadingZeros(0x00f00000), 8);
  assert.equal(hll.countLeadingZeros(0x000000ff), 24);

  // 64-bit unsigned BigInts
  assert.equal(hll.countLeadingZeros(0n), 64);
  assert.equal(hll.countLeadingZeros(1n), 63);
  assert.equal(hll.countLeadingZeros(1n << 63n), 0);
  assert.equal(hll.countLeadingZeros(1n << 32n), 31);
  assert.equal(hll.countLeadingZeros(1n << 31n), 32);
  assert.equal(hll.countLeadingZeros(0x0000ffff00000000n), 16);

  assert.throws(() => hll.countLeadingZeros('invalid'), TypeError);
  assert.throws(() => hll.countLeadingZeros(Number.NaN), TypeError);
});

test('Hashing uniformity across 64 buckets for 64-bit and 32-bit hashers', () => {
  for (const hashBits of [64, 32]) {
    const hll = new PetAdoptionHavenHyperLogLog({ precision: 6, hashBits });
    const buckets = new Uint32Array(64);
    const sampleSize = 12800; // Expected 200 per bucket
    const shift = BigInt(64 - 6);

    for (let i = 0; i < sampleSize; i++) {
      const key = `microchip-haven-${i}`;
      if (hashBits === 64) {
        const h = hll.hash64(key);
        const bucket = Number(h >> shift);
        buckets[bucket] += 1;
      } else {
        const h = hll.hash32(key);
        const bucket = h >>> (32 - 6);
        buckets[bucket] += 1;
      }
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

    // With df = 63, chi-squared critical value at p=0.001 is ~103.4
    assert.ok(minCount > 130, `${hashBits}-bit min bucket count (${minCount}) too low`);
    assert.ok(maxCount < 270, `${hashBits}-bit max bucket count (${maxCount}) too high`);
    assert.ok(chiSquared < 105, `${hashBits}-bit chi-squared (${chiSquared.toFixed(2)}) exceeds uniformity bound`);
  }

  // Distinct JS types produce independent hashes; -0 normalizes to 0
  const hll = new PetAdoptionHavenHyperLogLog();
  assert.notEqual(hll.hash64(42), hll.hash64('42'));
  assert.equal(hll.hash64(-0), hll.hash64(0));
});

test('Register maximum preservation and duplicate idempotency', () => {
  const hll = new PetAdoptionHavenHyperLogLog({ precision: 6 });
  let snapshot = new Uint8Array(hll.registers);

  for (let i = 0; i < 500; i++) {
    const res = hll.add(`rescue-pet-${i}`);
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

  // Re-ingesting already seen items must never alter registers or cardinality estimate
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < 500; i++) {
      const res = hll.add(`rescue-pet-${i}`);
      assert.equal(res.updated, false, 'Duplicate item should not increase register rank');
    }
  }

  assert.deepEqual(hll.registers, snapshot);
  assert.equal(hll.estimateCardinality(), estimateBeforeDuplicates);
});

test('Known stream cardinality accuracy stays within 5% error bounds', () => {
  const empty = new PetAdoptionHavenHyperLogLog();
  assert.equal(empty.estimateCardinality(), 0);

  // Test multiple stream sizes across LinearCounting and harmonic-mean regimes
  for (const hashBits of [64, 32]) {
    for (const targetCardinality of [500, 2500, 10000, 25000]) {
      const hll = new PetAdoptionHavenHyperLogLog({ precision: 12, hashBits });
      for (let i = 0; i < targetCardinality; i++) {
        hll.add(`intake-${hashBits}-${targetCardinality}-${i}`);
      }

      const estimated = hll.estimateCardinality();
      const relativeError = Math.abs(estimated - targetCardinality) / targetCardinality;
      assert.ok(
        relativeError <= 0.05,
        `Expected <= 5% error for N=${targetCardinality} (${hashBits}-bit), got est=${estimated} (${(relativeError * 100).toFixed(2)}%)`
      );
    }
  }

  // Heavy duplicate stream: 20,000 events with only 5,000 unique items
  const dupHll = new PetAdoptionHavenHyperLogLog();
  for (let eventIdx = 0; eventIdx < 20000; eventIdx++) {
    dupHll.add(`foster-app-${eventIdx % 5000}`);
  }
  const dupEst = dupHll.estimateCardinality();
  const dupError = Math.abs(dupEst - 5000) / 5000;
  assert.equal(dupHll.totalEvents, 20000);
  assert.ok(
    dupError <= 0.05,
    `Duplicate-heavy stream error exceeded 5%: est=${dupEst} (${(dupError * 100).toFixed(2)}%)`
  );
});

test('Register merge is idempotent, commutative, and matches union sketch', () => {
  const sketchA = new PetAdoptionHavenHyperLogLog({ precision: 12 });
  const sketchB = new PetAdoptionHavenHyperLogLog({ precision: 12 });
  const unionReference = new PetAdoptionHavenHyperLogLog({ precision: 12 });

  // Overlapping streams: A has [0..2999], B has [2000..5999]
  for (let i = 0; i < 3000; i++) {
    const item = `shelter-animal-${i}`;
    sketchA.add(item);
    unionReference.add(item);
  }
  for (let i = 2000; i < 6000; i++) {
    const item = `shelter-animal-${i}`;
    sketchB.add(item);
    unionReference.add(item);
  }

  // Self-merge idempotency
  const beforeSelf = new Uint8Array(sketchA.registers);
  const estBeforeSelf = sketchA.estimateCardinality();
  sketchA.mergeRegisters(sketchA);
  assert.deepEqual(sketchA.registers, beforeSelf);
  assert.equal(sketchA.estimateCardinality(), estBeforeSelf);

  // Merge A <- B and B <- A match single-pass union exactly
  const mergedAB = new PetAdoptionHavenHyperLogLog({ precision: 12 })
    .mergeRegisters(sketchA)
    .mergeRegisters(sketchB);
  const mergedBA = new PetAdoptionHavenHyperLogLog({ precision: 12 })
    .mergeRegisters(sketchB)
    .mergeRegisters(sketchA);

  assert.deepEqual(mergedAB.registers, unionReference.registers);
  assert.deepEqual(mergedBA.registers, unionReference.registers);

  // Second merge with B is strictly idempotent
  const afterFirstMerge = new Uint8Array(mergedAB.registers);
  const estAfterFirstMerge = mergedAB.estimateCardinality();
  mergedAB.mergeRegisters(sketchB);
  assert.deepEqual(mergedAB.registers, afterFirstMerge);
  assert.equal(mergedAB.estimateCardinality(), estAfterFirstMerge);

  // Merged union accuracy check (6,000 distinct items)
  const relErr = Math.abs(mergedAB.estimateCardinality() - 6000) / 6000;
  assert.ok(relErr <= 0.05, `Merged sketch error exceeded 5%: ${(relErr * 100).toFixed(2)}%`);

  // Incompatible or invalid sketch configurations throw
  assert.throws(() => mergedAB.mergeRegisters(null), TypeError);
  const mismatchedPrecision = new PetAdoptionHavenHyperLogLog({ precision: 8 });
  assert.throws(() => mergedAB.mergeRegisters(mismatchedPrecision), RangeError);

  const mismatchedHashBits = new PetAdoptionHavenHyperLogLog({ precision: 12, hashBits: 32 });
  assert.throws(() => mergedAB.mergeRegisters(mismatchedHashBits), RangeError);
});

test('getRegisterMatrix, getStats, and reset report accurate telemetry', () => {
  const hll = new PetAdoptionHavenHyperLogLog({ precision: 10, hashBits: 32 });
  for (let i = 0; i < 200; i++) {
    hll.add(`collar-tag-${i}`);
  }

  const matrix = hll.getRegisterMatrix(64);
  assert.equal(matrix.length, 64);
  assert.equal(matrix[0].groupSize, 16);

  const stats = hll.getStats();
  assert.equal(stats.totalEvents, 200);
  assert.equal(stats.memoryBytes, 1024);
  assert.ok(stats.nonZeroRegisters > 0);

  hll.reset();
  assert.equal(hll.totalEvents, 0);
  assert.equal(hll.estimateCardinality(), 0);
  assert.equal(hll.lastUpdate, null);
});
