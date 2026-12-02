import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FintechVaultHyperLogLog,
  hash64,
  hash32,
  getAlphaConstant,
} from './hyperloglog.js';

test('hashing uniformity distributes sequential stream items evenly across 64 buckets and 64 bits', () => {
  const bucketCount = 64;
  const sampleSize = 6400;
  const buckets = new Array(bucketCount).fill(0);
  const bitOnes = new Array(64).fill(0);

  for (let i = 0; i < sampleSize; i++) {
    const h = hash64(`TXN-UNIFORM-${i}`);
    const bucketIndex = Number(h >> 58n);
    buckets[bucketIndex] += 1;

    for (let b = 0; b < 64; b++) {
      if ((h >> BigInt(b)) & 1n) {
        bitOnes[b] += 1;
      }
    }
  }

  const expected = sampleSize / bucketCount; // 100 per bucket
  let chiSquared = 0;
  for (const count of buckets) {
    assert.ok(count > 0, `Expected every bucket to receive hits, got ${count}`);
    chiSquared += ((count - expected) ** 2) / expected;
  }

  // With df = 63, chi-squared critical value at p < 0.001 is ~103.4; uniform hashes stay well below 110
  assert.ok(
    chiSquared < 110,
    `Bucket distribution chi-squared ${chiSquared.toFixed(2)} exceeded uniformity threshold`
  );

  // Every bit position should be ~50% ones (within 46%-54% over 6400 samples)
  for (let b = 0; b < 64; b++) {
    const ratio = bitOnes[b] / sampleSize;
    assert.ok(
      ratio >= 0.46 && ratio <= 0.54,
      `Bit ${b} balance ${ratio.toFixed(4)} deviated from expected 0.5`
    );
  }

  // Type distinction, canonical object hashing, and circular reference guard
  assert.notEqual(hash64(42), hash64('42'));
  assert.equal(hash64({ b: 2, a: 1 }), hash64({ a: 1, b: 2 }));
  assert.ok(Number.isInteger(hash32('fintech-vault')) && hash32('fintech-vault') >= 0);

  const circular = {};
  circular.self = circular;
  assert.throws(() => hash64(circular), TypeError);
});

test('countLeadingZeros handles 32-bit numbers, 64-bit BigInts, and custom bit widths accurately', () => {
  const hll = new FintechVaultHyperLogLog(6);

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

  // Custom remainder bit width (e.g. 58 bits for p = 6)
  assert.equal(hll.countLeadingZeros(1n << 57n, 58), 0);
  assert.equal(hll.countLeadingZeros(1n << 50n, 58), 7);
  assert.equal(hll.countLeadingZeros(1n, 58), 57);
  assert.equal(hll.countLeadingZeros(0n, 58), 58);

  assert.throws(() => hll.countLeadingZeros(NaN), TypeError);
  assert.throws(() => hll.countLeadingZeros('0x01'), TypeError);
  assert.throws(() => hll.countLeadingZeros(1n, 65), RangeError);
});

test('register maximum preservation ignores smaller incoming ranks and duplicate replays', () => {
  // Find two distinct keys mapping to the same bucket in p=6 with different rho values
  const probe = new FintechVaultHyperLogLog(6);
  const byBucket = new Map();
  let pair = null;

  for (let i = 0; i < 2000 && !pair; i++) {
    const key = `PROBE-${i}`;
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

  const hllHighFirst = new FintechVaultHyperLogLog(6);
  hllHighFirst.add(pair.high.key);
  assert.equal(hllHighFirst.getRegisters()[pair.bucket], pair.high.rho);

  // Ingesting the lower-rho collision must preserve the higher register maximum
  hllHighFirst.add(pair.low.key);
  assert.equal(hllHighFirst.getRegisters()[pair.bucket], pair.high.rho);

  // Order invariance: low first then high converges to identical register state
  const hllLowFirst = new FintechVaultHyperLogLog(6);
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

test('known stream cardinality accuracy stays within 5% error bounds across scales and duplicates', () => {
  const empty = new FintechVaultHyperLogLog();
  assert.equal(empty.estimateCardinality(), 0);

  const testCases = [
    { uniqueCount: 1000, duplicateFactor: 3, prefix: 'ACCT-1K' },
    { uniqueCount: 5000, duplicateFactor: 2, prefix: 'WIRE-5K' },
    { uniqueCount: 10000, duplicateFactor: 2, prefix: 'LEDGER-10K' },
    { uniqueCount: 25000, duplicateFactor: 1, prefix: 'SETTLE-25K' },
  ];

  for (const { uniqueCount, duplicateFactor, prefix } of testCases) {
    const hll = new FintechVaultHyperLogLog(); // default precision 12 (m = 4096)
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

test('register merge is idempotent, commutative, and matches unified ingestion', () => {
  const hllA = new FintechVaultHyperLogLog(12);
  const hllB = new FintechVaultHyperLogLog(12);
  const hllUnion = new FintechVaultHyperLogLog(12);

  // Partition A: [0 .. 2999]
  for (let i = 0; i < 3000; i++) {
    const id = `SHARD-ITEM-${i}`;
    hllA.add(id);
    hllUnion.add(id);
  }

  // Partition B: [2000 .. 5999] (1000 overlapping + 3000 disjoint)
  for (let i = 2000; i < 6000; i++) {
    const id = `SHARD-ITEM-${i}`;
    hllB.add(id);
    hllUnion.add(id);
  }

  // Self-merge idempotency
  const preSelfRegs = hllA.getRegisters();
  hllA.mergeRegisters(hllA);
  assert.deepEqual(hllA.getRegisters(), preSelfRegs);

  // Merge B into A, then merge B into A a second time (must be idempotent)
  const cloneBFirst = new FintechVaultHyperLogLog(12).mergeRegisters(hllB);
  hllA.mergeRegisters(hllB);
  const afterFirstMergeRegs = hllA.getRegisters();
  const afterFirstMergeEst = hllA.estimateCardinality();

  hllA.mergeRegisters(hllB);
  assert.deepEqual(hllA.getRegisters(), afterFirstMergeRegs);
  assert.equal(hllA.estimateCardinality(), afterFirstMergeEst);

  // Commutativity: B merged with original A matches A merged with B, and both match single-sketch union
  const hllAOrig = new FintechVaultHyperLogLog(12);
  for (let i = 0; i < 3000; i++) {
    hllAOrig.add(`SHARD-ITEM-${i}`);
  }
  cloneBFirst.mergeRegisters(hllAOrig);

  assert.deepEqual(afterFirstMergeRegs, hllUnion.getRegisters());
  assert.deepEqual(cloneBFirst.getRegisters(), hllUnion.getRegisters());

  const unionError = Math.abs(afterFirstMergeEst - 6000) / 6000;
  assert.ok(unionError <= 0.05, `Merged estimate ${afterFirstMergeEst} exceeded 5% bound from 6000`);

  // Precision mismatch and invalid argument guards
  const mismatched = new FintechVaultHyperLogLog(6);
  assert.throws(() => hllA.mergeRegisters(mismatched), RangeError);
  assert.throws(() => hllA.mergeRegisters({ registers: [] }), TypeError);
});

test('validates constructor precision, alpha constants, and bucket matrix summary', () => {
  assert.throws(() => new FintechVaultHyperLogLog(3), RangeError);
  assert.throws(() => new FintechVaultHyperLogLog(17), RangeError);
  assert.throws(() => new FintechVaultHyperLogLog(6.5), RangeError);

  assert.equal(getAlphaConstant(16), 0.673);
  assert.equal(getAlphaConstant(32), 0.697);
  assert.equal(getAlphaConstant(64), 0.709);

  const hll6 = new FintechVaultHyperLogLog({ precision: 6 });
  assert.equal(hll6.registerCount, 64);
  assert.equal(hll6.getBucketMatrix(64).length, 64);

  const hll12 = new FintechVaultHyperLogLog(12);
  const matrix = hll12.getBucketMatrix(64);
  assert.equal(matrix.length, 64);
  assert.equal(matrix[0].totalRegisters, 64);
  assert.equal(matrix[63].endRegister, 4095);

  assert.throws(() => hll12.add(null), TypeError);
  assert.throws(() => hll12.add(undefined), TypeError);
  assert.throws(() => hll12.add(Number.NaN), TypeError);
});
