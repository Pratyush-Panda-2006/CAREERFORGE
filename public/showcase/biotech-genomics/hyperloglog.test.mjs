import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BiotechGenomicsHyperLogLog,
  getAlphaM,
  hashItem32,
  hashItem64
} from './hyperloglog.js';

test('hashItem64 and hashItem32 produce deterministic, uniform bucket distributions', () => {
  const bucketCount = 64;
  const totalKeys = 6400;
  const counts64 = new Array(bucketCount).fill(0);
  const counts32 = new Array(bucketCount).fill(0);

  for (let i = 0; i < totalKeys; i++) {
    const key = `GENOMIC-KMER-${i}`;
    const h64 = hashItem64(key);
    const h32 = hashItem32(key);

    assert.equal(h64, hashItem64(key), '64-bit hash must be deterministic');
    assert.equal(h32, hashItem32(key), '32-bit hash must be deterministic');

    const bucket64 = Number(h64 >> 58n);
    const bucket32 = h32 >>> 26;
    counts64[bucket64] += 1;
    counts32[bucket32] += 1;
  }

  // Chi-squared goodness-of-fit against uniform expected=100 per bucket (df=63, critical p=0.001 is ~103.4)
  const expected = totalKeys / bucketCount;
  let chiSq64 = 0;
  let chiSq32 = 0;
  for (let b = 0; b < bucketCount; b++) {
    assert.ok(counts64[b] > 0, `64-bit bucket ${b} should not be empty`);
    assert.ok(counts32[b] > 0, `32-bit bucket ${b} should not be empty`);
    chiSq64 += (counts64[b] - expected) ** 2 / expected;
    chiSq32 += (counts32[b] - expected) ** 2 / expected;
  }

  assert.ok(chiSq64 < 110, `64-bit bucket distribution chi-squared too high: ${chiSq64.toFixed(2)}`);
  assert.ok(chiSq32 < 110, `32-bit bucket distribution chi-squared too high: ${chiSq32.toFixed(2)}`);

  // Avalanche check: single-character change should flip a substantial fraction of bits
  const diffBits = (hashItem64('BRCA1-VARIANT-A') ^ hashItem64('BRCA1-VARIANT-B'))
    .toString(2)
    .replace(/0/g, '').length;
  assert.ok(diffBits >= 16, `Expected strong avalanche bit diffusion, got ${diffBits} differing bits`);
});

test('countLeadingZeros handles 32-bit numbers, 64-bit BigInts, and custom bit widths', () => {
  const hll = new BiotechGenomicsHyperLogLog(6);

  // 32-bit numbers
  assert.equal(hll.countLeadingZeros(0), 32);
  assert.equal(hll.countLeadingZeros(0x80000000), 0);
  assert.equal(hll.countLeadingZeros(0x40000000), 1);
  assert.equal(hll.countLeadingZeros(0x00800000), 8);
  assert.equal(hll.countLeadingZeros(1), 31);

  // 64-bit BigInts
  assert.equal(hll.countLeadingZeros(0n), 64);
  assert.equal(hll.countLeadingZeros(1n << 63n), 0);
  assert.equal(hll.countLeadingZeros(1n << 62n), 1);
  assert.equal(hll.countLeadingZeros(1n << 32n), 31);
  assert.equal(hll.countLeadingZeros(1n), 63);

  // Custom bitWidth (e.g. 58-bit remainder when p = 6)
  assert.equal(hll.countLeadingZeros(0n, 58), 58);
  assert.equal(hll.countLeadingZeros(1n << 57n, 58), 0);
  assert.equal(hll.countLeadingZeros(1n << 50n, 58), 7);

  // Hex string input
  assert.equal(hll.countLeadingZeros('0x00ff000000000000'), 8);
});

test('registers are monotonically non-decreasing and preserve maximum rank across duplicates', () => {
  const hll = new BiotechGenomicsHyperLogLog(6);
  assert.equal(hll.registers.length, 64);
  assert.equal(hll.estimateCardinality(), 0);

  const items = Array.from({ length: 500 }, (_, i) => `TP53-READ-${i}`);
  const snapshots = new Uint8Array(64);

  for (const item of items) {
    const res = hll.add(item);
    assert.ok(res.bucket >= 0 && res.bucket < 64);
    assert.ok(res.rank >= 1 && res.rank <= 59);
    assert.ok(hll.registers[res.bucket] >= snapshots[res.bucket]);
    snapshots.set(hll.registers);
  }

  const estimateBeforeDupes = hll.estimateCardinality();
  const registersBeforeDupes = hll.getRegisters();

  // Re-adding existing items must never reduce or alter any register
  for (const item of items) {
    const res = hll.add(item);
    assert.equal(res.updated, false);
  }

  assert.deepEqual(hll.getRegisters(), registersBeforeDupes);
  assert.equal(hll.estimateCardinality(), estimateBeforeDupes);
});

test('estimates known stream cardinalities within 5% relative error bounds', () => {
  const cases = [
    { unique: 5000, duplicates: 2000, precision: 12, hashBits: 64 },
    { unique: 15000, duplicates: 5000, precision: 12, hashBits: 64 },
    { unique: 25000, duplicates: 10000, precision: 12, hashBits: 64 },
    { unique: 10000, duplicates: 3000, precision: 12, hashBits: 32 }
  ];

  for (const { unique, duplicates, precision, hashBits } of cases) {
    const hll = new BiotechGenomicsHyperLogLog({ precision, hashBits });

    for (let i = 0; i < unique; i++) {
      hll.add(`ALLELE-${hashBits}-${i}`);
    }
    for (let j = 0; j < duplicates; j++) {
      hll.add(`ALLELE-${hashBits}-${j % unique}`);
    }

    const estimate = hll.estimateCardinality();
    const relError = Math.abs(estimate - unique) / unique;

    assert.ok(
      relError <= 0.05,
      `Expected <= 5% error for unique=${unique} (${hashBits}-bit, p=${precision}), got estimate=${estimate} (error=${(relError * 100).toFixed(2)}%)`
    );
  }
});

test('default 64-register sketch handles empty, small linear-counting, and reset states cleanly', () => {
  const hll = new BiotechGenomicsHyperLogLog();
  assert.equal(hll.precision, 6);
  assert.equal(hll.m, 64);
  assert.equal(getAlphaM(64), 0.709);
  assert.equal(hll.estimateCardinality(), 0);

  for (let i = 0; i < 12; i++) {
    hll.add(`CRISPR-GUIDE-${i}`);
  }
  const smallEst = hll.estimateCardinality();
  assert.ok(Math.abs(smallEst - 12) <= 3, `Expected small-range linear count near 12, got ${smallEst}`);

  hll.reset();
  assert.equal(hll.totalProcessed, 0);
  assert.equal(hll.estimateCardinality(), 0);
  assert.ok(hll.registers.every((r) => r === 0));
});

test('mergeRegisters is accurate, commutative, and strictly idempotent', () => {
  const hllA = new BiotechGenomicsHyperLogLog(12);
  const hllB = new BiotechGenomicsHyperLogLog(12);

  // Overlapping sets: A has [0, 6000), B has [4000, 10000) -> union is 10000 unique
  for (let i = 0; i < 6000; i++) {
    hllA.add(`TAXON-${i}`);
  }
  for (let i = 4000; i < 10000; i++) {
    hllB.add(`TAXON-${i}`);
  }

  const hllACopy = new BiotechGenomicsHyperLogLog(12);
  const hllBCopy = new BiotechGenomicsHyperLogLog(12);
  hllACopy.mergeRegisters(hllA);
  hllBCopy.mergeRegisters(hllB);

  // Merge B into A
  hllA.mergeRegisters(hllB);
  const mergedRegisters = hllA.getRegisters();
  const mergedEstimate = hllA.estimateCardinality();

  // Union cardinality must stay within 5% of exact 10,000
  const unionError = Math.abs(mergedEstimate - 10000) / 10000;
  assert.ok(
    unionError <= 0.05,
    `Expected merged union estimate within 5% of 10000, got ${mergedEstimate} (${(unionError * 100).toFixed(2)}%)`
  );

  // Idempotency: repeated merges with B and self-merge must not mutate registers
  hllA.mergeRegisters(hllB);
  hllA.mergeRegisters(hllB);
  hllA.mergeRegisters(hllA);
  assert.deepEqual(hllA.getRegisters(), mergedRegisters);
  assert.equal(hllA.estimateCardinality(), mergedEstimate);

  // Commutativity: B.merge(A_orig) equals A_orig.merge(B_orig)
  hllBCopy.mergeRegisters(hllACopy);
  assert.deepEqual(hllBCopy.getRegisters(), mergedRegisters);
});

test('validates constructor bounds, invalid items, and incompatible merges', () => {
  assert.throws(() => new BiotechGenomicsHyperLogLog(3), RangeError);
  assert.throws(() => new BiotechGenomicsHyperLogLog(17), RangeError);
  assert.throws(() => new BiotechGenomicsHyperLogLog({ precision: 6, hashBits: 128 }), RangeError);

  const hll6 = new BiotechGenomicsHyperLogLog(6);
  const hll10 = new BiotechGenomicsHyperLogLog(10);
  const hll32 = new BiotechGenomicsHyperLogLog({ precision: 6, hashBits: 32 });

  assert.throws(() => hll6.add(null), TypeError);
  assert.throws(() => hll6.add(undefined), TypeError);
  assert.throws(() => hll6.mergeRegisters(null), TypeError);
  assert.throws(() => hll6.mergeRegisters(hll10), RangeError);
  assert.throws(() => hll6.mergeRegisters(hll32), RangeError);
});
