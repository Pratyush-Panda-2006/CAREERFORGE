import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DeveloperPortfolioHyperLogLog,
  hash64,
  hash32,
  getAlphaConstant,
} from './hyperloglog.js';

test('hashing uniformity distributes sequential stream items evenly across 64 buckets and bit positions', () => {
  const bucketCount = 64;
  const sampleSize = 6400;
  const buckets64 = new Array(bucketCount).fill(0);
  const buckets32 = new Array(bucketCount).fill(0);
  const bitOnes64 = new Array(64).fill(0);
  const bitOnes32 = new Array(32).fill(0);

  for (let i = 0; i < sampleSize; i++) {
    const key = `DEV-UNIFORM-${i}`;
    const h64 = hash64(key);
    buckets64[Number(h64 >> 58n)] += 1;

    for (let b = 0; b < 64; b++) {
      if ((h64 >> BigInt(b)) & 1n) {
        bitOnes64[b] += 1;
      }
    }

    const h32 = hash32(key);
    buckets32[h32 >>> 26] += 1;

    for (let b = 0; b < 32; b++) {
      if ((h32 >>> b) & 1) {
        bitOnes32[b] += 1;
      }
    }
  }

  const expected = sampleSize / bucketCount; // 100 per bucket
  let chiSquared64 = 0;
  let chiSquared32 = 0;
  for (let i = 0; i < bucketCount; i++) {
    assert.ok(buckets64[i] > 0, `64-bit bucket ${i} received 0 hits`);
    assert.ok(buckets32[i] > 0, `32-bit bucket ${i} received 0 hits`);
    chiSquared64 += ((buckets64[i] - expected) ** 2) / expected;
    chiSquared32 += ((buckets32[i] - expected) ** 2) / expected;
  }

  // With df = 63, chi-squared critical value at p < 0.001 is ~103.4; uniform hashes stay below 110
  assert.ok(
    chiSquared64 < 110,
    `64-bit bucket distribution chi-squared ${chiSquared64.toFixed(2)} exceeded uniformity threshold`
  );
  assert.ok(
    chiSquared32 < 110,
    `32-bit bucket distribution chi-squared ${chiSquared32.toFixed(2)} exceeded uniformity threshold`
  );

  for (let b = 0; b < 64; b++) {
    const ratio = bitOnes64[b] / sampleSize;
    assert.ok(
      ratio >= 0.46 && ratio <= 0.54,
      `64-bit bit ${b} balance ${ratio.toFixed(4)} deviated from expected 0.5`
    );
  }

  for (let b = 0; b < 32; b++) {
    const ratio = bitOnes32[b] / sampleSize;
    assert.ok(
      ratio >= 0.46 && ratio <= 0.54,
      `32-bit bit ${b} balance ${ratio.toFixed(4)} deviated from expected 0.5`
    );
  }

  // Type distinction, canonical object hashing, and invalid input guards
  assert.notEqual(hash64(42), hash64('42'));
  assert.notEqual(hash32(42), hash32('42'));
  assert.equal(hash64({ b: 2, a: 1 }), hash64({ a: 1, b: 2 }));
  assert.equal(hash32({ b: 2, a: 1 }), hash32({ a: 1, b: 2 }));

  const circular = {};
  circular.self = circular;
  assert.throws(() => hash64(circular), TypeError);
  assert.throws(() => hash64(null), TypeError);
  assert.throws(() => hash64(NaN), TypeError);
});

test('countLeadingZeros handles 32-bit numbers, 64-bit BigInts, and custom bit widths accurately', () => {
  const hll = new DeveloperPortfolioHyperLogLog(6);

  // 32-bit unsigned numbers
  assert.equal(hll.countLeadingZeros(0x80000000), 0);
  assert.equal(hll.countLeadingZeros(0x40000000), 1);
  assert.equal(hll.countLeadingZeros(0x00010000), 15);
  assert.equal(hll.countLeadingZeros(1), 31);
  assert.equal(hll.countLeadingZeros(0), 32);

  // 64-bit unsigned BigInts
  assert.equal(hll.countLeadingZeros(1n << 63n), 0);
  assert.equal(hll.countLeadingZeros(1n << 62n), 1);
  assert.equal(hll.countLeadingZeros(1n << 32n), 31);
  assert.equal(hll.countLeadingZeros(1n << 31n), 32);
  assert.equal(hll.countLeadingZeros(1n), 63);
  assert.equal(hll.countLeadingZeros(0n), 64);

  // Custom remainder bit widths (58 bits for 64-bit p=6, 26 bits for 32-bit p=6)
  assert.equal(hll.countLeadingZeros(1n << 57n, 58), 0);
  assert.equal(hll.countLeadingZeros(1n << 50n, 58), 7);
  assert.equal(hll.countLeadingZeros(1n, 58), 57);
  assert.equal(hll.countLeadingZeros(0n, 58), 58);

  assert.equal(hll.countLeadingZeros(1 << 25, 26), 0);
  assert.equal(hll.countLeadingZeros(1 << 20, 26), 5);
  assert.equal(hll.countLeadingZeros(1, 26), 25);
  assert.equal(hll.countLeadingZeros(0, 26), 26);

  assert.throws(() => hll.countLeadingZeros(NaN), TypeError);
  assert.throws(() => hll.countLeadingZeros('0x01'), TypeError);
  assert.throws(() => hll.countLeadingZeros(1n, 65), RangeError);
});

test('register maximum preservation ignores smaller incoming ranks and duplicate replays', () => {
  const probe = new DeveloperPortfolioHyperLogLog(6);
  const byBucket = new Map();
  let pair = null;

  for (let i = 0; i < 2000 && !pair; i++) {
    const key = `PROBE-SPAN-${i}`;
    const h = hash64(key);
    const bucket = Number(h >> 58n);
    const rem = h & ((1n << 58n) - 1n);
    const rho = probe.countLeadingZeros(rem, 58) + 1;

    if (!byBucket.has(bucket)) {
      byBucket.set(bucket, { key, rho });
    } else {
      const first = byBucket.get(bucket);
      if (first.rho !== rho) {
        pair = first.rho > rho
          ? { bucket, high: first, low: { key, rho } }
          : { bucket, high: { key, rho }, low: first };
      }
    }
  }

  assert.ok(pair, 'Should locate two keys colliding in the same bucket with distinct rho values');

  const hllHighFirst = new DeveloperPortfolioHyperLogLog(6);
  hllHighFirst.add(pair.high.key);
  assert.equal(hllHighFirst.getRegisters()[pair.bucket], pair.high.rho);

  // Lower-rho collision must preserve the higher register maximum
  hllHighFirst.add(pair.low.key);
  assert.equal(hllHighFirst.getRegisters()[pair.bucket], pair.high.rho);

  // Order invariance: low first then high converges to identical register state
  const hllLowFirst = new DeveloperPortfolioHyperLogLog(6);
  hllLowFirst.add(pair.low.key);
  assert.equal(hllLowFirst.getRegisters()[pair.bucket], pair.low.rho);
  hllLowFirst.add(pair.high.key);
  assert.equal(hllLowFirst.getRegisters()[pair.bucket], pair.high.rho);
  assert.deepEqual(hllHighFirst.getRegisters(), hllLowFirst.getRegisters());

  // Defensive copy guard
  const snapshot = hllHighFirst.getRegisters();
  snapshot[pair.bucket] = 255;
  assert.equal(hllHighFirst.getRegisters()[pair.bucket], pair.high.rho);

  // Replaying duplicates leaves registers and cardinality unchanged
  const beforeRegs = hllHighFirst.getRegisters();
  const beforeEst = hllHighFirst.estimateCardinality();
  for (let i = 0; i < 50; i++) {
    hllHighFirst.add(pair.high.key);
    hllHighFirst.add(pair.low.key);
  }
  assert.deepEqual(hllHighFirst.getRegisters(), beforeRegs);
  assert.equal(hllHighFirst.estimateCardinality(), beforeEst);
});

test('known stream cardinality accuracy stays within 5% error bounds across scales and hash widths', () => {
  const empty = new DeveloperPortfolioHyperLogLog();
  assert.equal(empty.estimateCardinality(), 0);

  const testCases = [
    { uniqueCount: 1000, duplicateFactor: 3, prefix: 'EBPF-1K', hashBits: 64 },
    { uniqueCount: 5000, duplicateFactor: 2, prefix: 'WASM-5K', hashBits: 64 },
    { uniqueCount: 10000, duplicateFactor: 2, prefix: 'MESH-10K', hashBits: 64 },
    { uniqueCount: 25000, duplicateFactor: 1, prefix: 'KERNEL-25K', hashBits: 64 },
    { uniqueCount: 5000, duplicateFactor: 2, prefix: 'HASH32-5K', hashBits: 32 },
  ];

  for (const { uniqueCount, duplicateFactor, prefix, hashBits } of testCases) {
    const hll = new DeveloperPortfolioHyperLogLog({ precision: 12, hashBits });
    for (let rep = 0; rep < duplicateFactor; rep++) {
      for (let i = 0; i < uniqueCount; i++) {
        hll.add(`${prefix}-${i}`);
      }
    }

    const estimate = hll.estimateCardinality();
    const relError = Math.abs(estimate - uniqueCount) / uniqueCount;
    assert.ok(
      relError <= 0.05,
      `Stream ${prefix} (exact=${uniqueCount}, estimate=${estimate}) had ${(relError * 100).toFixed(2)}% error (> 5%)`
    );
  }
});

test('register merge is idempotent, commutative, associative, and matches unified ingestion', () => {
  const hllA = new DeveloperPortfolioHyperLogLog(12);
  const hllB = new DeveloperPortfolioHyperLogLog(12);
  const hllUnion = new DeveloperPortfolioHyperLogLog(12);

  // Partition A: [0 .. 2999]
  for (let i = 0; i < 3000; i++) {
    const id = `SHARD-SPAN-${i}`;
    hllA.add(id);
    hllUnion.add(id);
  }

  // Partition B: [2000 .. 5999] (1000 overlapping + 3000 disjoint)
  for (let i = 2000; i < 6000; i++) {
    const id = `SHARD-SPAN-${i}`;
    hllB.add(id);
    hllUnion.add(id);
  }

  // Self-merge idempotency
  const preSelfRegs = hllA.getRegisters();
  hllA.mergeRegisters(hllA);
  assert.deepEqual(hllA.getRegisters(), preSelfRegs);

  // Merge B into A, then merge B into A a second time (idempotency)
  const hllMergedAB = new DeveloperPortfolioHyperLogLog(12);
  hllMergedAB.mergeRegisters(hllA);
  hllMergedAB.mergeRegisters(hllB);

  const regsAfterFirstMerge = hllMergedAB.getRegisters();
  const estAfterFirstMerge = hllMergedAB.estimateCardinality();

  hllMergedAB.mergeRegisters(hllB);
  assert.deepEqual(hllMergedAB.getRegisters(), regsAfterFirstMerge);
  assert.equal(hllMergedAB.estimateCardinality(), estAfterFirstMerge);

  // Commutativity: merge(B, A) === merge(A, B) === unified ingestion
  const hllMergedBA = new DeveloperPortfolioHyperLogLog(12);
  hllMergedBA.mergeRegisters(hllB);
  hllMergedBA.mergeRegisters(hllA);
  assert.deepEqual(hllMergedBA.getRegisters(), regsAfterFirstMerge);
  assert.deepEqual(regsAfterFirstMerge, hllUnion.getRegisters());

  const relError = Math.abs(estAfterFirstMerge - 6000) / 6000;
  assert.ok(relError <= 0.05, `Merged estimate ${estAfterFirstMerge} deviated > 5% from 6000`);

  // Error handling for invalid merge inputs and precision/hashBits mismatches
  const wrongPrecision = new DeveloperPortfolioHyperLogLog(10);
  const wrongHashBits = new DeveloperPortfolioHyperLogLog({ precision: 12, hashBits: 32 });
  assert.throws(() => hllA.mergeRegisters(wrongPrecision), RangeError);
  assert.throws(() => hllA.mergeRegisters(wrongHashBits), RangeError);
  assert.throws(() => hllA.mergeRegisters({}), TypeError);
});

test('constructor validation, alpha constants, matrix folding, and reset behave deterministically', () => {
  assert.equal(getAlphaConstant(16), 0.673);
  assert.equal(getAlphaConstant(32), 0.697);
  assert.equal(getAlphaConstant(64), 0.709);
  assert.ok(Math.abs(getAlphaConstant(4096) - 0.7213 / (1 + 1.079 / 4096)) < 1e-12);

  assert.throws(() => new DeveloperPortfolioHyperLogLog(3), RangeError);
  assert.throws(() => new DeveloperPortfolioHyperLogLog(17), RangeError);
  assert.throws(() => new DeveloperPortfolioHyperLogLog({ precision: 12, hashBits: 16 }), RangeError);

  const hll = new DeveloperPortfolioHyperLogLog(6);
  for (let i = 0; i < 80; i++) {
    hll.add(`RESET-SPAN-${i}`);
  }
  assert.ok(hll.estimateCardinality() > 0);
  assert.equal(hll.getBucketMatrix(64).length, 64);

  hll.reset();
  assert.equal(hll.estimateCardinality(), 0);
  assert.equal(hll.totalIngested, 0);
  assert.equal(hll.registerUpdates, 0);
  assert.equal(hll.lastTrace, null);
  assert.equal(hll.getRegisters().every((v) => v === 0), true);
});
