import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CharityMicroloansHyperLogLog } from './hyperloglog.js';

test('CharityMicroloansHyperLogLog - empty estimator returns zero cardinality and validates precision', () => {
  const hll = new CharityMicroloansHyperLogLog();
  assert.strictEqual(hll.precision, 12);
  assert.strictEqual(hll.registerCount, 4096);
  assert.strictEqual(hll.estimateCardinality(), 0);

  assert.throws(() => new CharityMicroloansHyperLogLog(3), RangeError);
  assert.throws(() => new CharityMicroloansHyperLogLog(17), RangeError);
  assert.throws(() => new CharityMicroloansHyperLogLog(8.5), RangeError);
});

test('CharityMicroloansHyperLogLog - countLeadingZeros handles 32-bit numbers and 64-bit BigInts', () => {
  const hll = new CharityMicroloansHyperLogLog(6);

  // 32-bit unsigned integer checks
  assert.strictEqual(hll.countLeadingZeros(0), 32);
  assert.strictEqual(hll.countLeadingZeros(1), 31);
  assert.strictEqual(hll.countLeadingZeros(0x0000ffff), 16);
  assert.strictEqual(hll.countLeadingZeros(0x80000000), 0);

  // 64-bit BigInt checks
  assert.strictEqual(hll.countLeadingZeros(0n), 64);
  assert.strictEqual(hll.countLeadingZeros(1n), 63);
  assert.strictEqual(hll.countLeadingZeros(0x0000ffffffffffffn), 16);
  assert.strictEqual(hll.countLeadingZeros(0x0000000080000000n), 32);
  assert.strictEqual(hll.countLeadingZeros(0x8000000000000000n), 0);

  // Invalid inputs throw appropriately
  assert.throws(() => hll.countLeadingZeros(-1), RangeError);
  assert.throws(() => hll.countLeadingZeros(-1n), RangeError);
  assert.throws(() => hll.countLeadingZeros(0x100000000), RangeError);
  assert.throws(() => hll.countLeadingZeros('0x123'), TypeError);
});

test('CharityMicroloansHyperLogLog - hashing uniformity across 64 buckets and 32/64-bit hashes', () => {
  const hll = new CharityMicroloansHyperLogLog(6);
  const bucketHits = new Array(64).fill(0);
  const hashes64 = new Set();
  const hashes32 = new Set();
  const sampleCount = 6400; // Expected 100 hits per bucket

  for (let i = 0; i < sampleCount; i++) {
    const token = `microloan-tranche-${i}`;
    hashes64.add(hll.hash64(token));
    hashes32.add(hll.hash32(token));
    const { bucketIndex } = hll.add(token);
    bucketHits[bucketIndex] += 1;
  }

  // Zero collisions across 6,400 distinct tokens in 64-bit and 32-bit spaces
  assert.strictEqual(hashes64.size, sampleCount);
  assert.strictEqual(hashes32.size, sampleCount);

  // Chi-squared goodness-of-fit test (df = 63, expected = 100 per bucket)
  const expected = sampleCount / 64;
  let chiSquared = 0;
  for (const observed of bucketHits) {
    assert.ok(observed > 0, 'Every bucket should receive hits');
    chiSquared += (observed - expected) ** 2 / expected;
  }

  // Upper tail critical threshold around df=63 (p < 0.0001 is ~112); well-mixed hash should be < 110
  assert.ok(
    chiSquared < 110,
    `Expected uniform bucket distribution (chiSquared=${chiSquared.toFixed(2)} < 110)`
  );
});

test('CharityMicroloansHyperLogLog - register maximum preservation and duplicate invariance', () => {
  const hll = new CharityMicroloansHyperLogLog(6);

  const first = hll.add('LENDER-KENYA-402');
  const snapshotAfterFirst = Uint8Array.from(hll.registers);
  assert.strictEqual(snapshotAfterFirst[first.bucketIndex], first.rho);

  // Re-adding identical item must not alter any register or inflate cardinality
  for (let i = 0; i < 50; i++) {
    hll.add('LENDER-KENYA-402');
  }
  assert.deepStrictEqual(hll.registers, snapshotAfterFirst);
  assert.strictEqual(hll.estimateCardinality(), 1);

  // Registers are strictly monotonically non-decreasing over subsequent additions
  for (let i = 0; i < 500; i++) {
    const prev = Uint8Array.from(hll.registers);
    hll.add(`repayment-ping-${i}`);
    for (let b = 0; b < hll.registerCount; b++) {
      assert.ok(
        hll.registers[b] >= prev[b],
        `Register ${b} decreased from ${prev[b]} to ${hll.registers[b]}`
      );
    }
  }
});

test('CharityMicroloansHyperLogLog - known stream cardinality accuracy within 5% error bounds', () => {
  const sizes = [1000, 10000, 40000];

  for (const exactSize of sizes) {
    const hll = new CharityMicroloansHyperLogLog(12); // default precision p=12 (4096 registers)
    for (let i = 0; i < exactSize; i++) {
      hll.add(`lender:${i}:micro-impact`);
    }

    const estimated = hll.estimateCardinality();
    const relativeError = Math.abs(estimated - exactSize) / exactSize;

    assert.ok(
      relativeError <= 0.05,
      `Expected <= 5% relative error for N=${exactSize}, got est=${estimated} (${(relativeError * 100).toFixed(2)}%)`
    );
  }

  // Duplicate-heavy stream: 20,000 events with 5,000 unique elements
  const dupHll = new CharityMicroloansHyperLogLog();
  for (let i = 0; i < 20000; i++) {
    dupHll.add(`borrower-${i % 5000}`);
  }
  const dupEst = dupHll.estimateCardinality();
  const dupError = Math.abs(dupEst - 5000) / 5000;
  assert.ok(
    dupError <= 0.05,
    `Expected <= 5% error on duplicate-heavy stream, got est=${dupEst} (${(dupError * 100).toFixed(2)}%)`
  );
});

test('CharityMicroloansHyperLogLog - register merge idempotency, commutativity, and union equivalence', () => {
  const hllA = new CharityMicroloansHyperLogLog(12);
  const hllB = new CharityMicroloansHyperLogLog(12);
  const hllUnionDirect = new CharityMicroloansHyperLogLog(12);

  // Overlapping streams: A has [0..3499], B has [2500..5999] -> union is 6,000 unique
  for (let i = 0; i < 3500; i++) {
    const item = `loan-disbursement-${i}`;
    hllA.add(item);
    hllUnionDirect.add(item);
  }
  for (let i = 2500; i < 6000; i++) {
    const item = `loan-disbursement-${i}`;
    hllB.add(item);
    hllUnionDirect.add(item);
  }

  // Merge B into A once
  hllA.mergeRegisters(hllB);
  const afterFirstMerge = Uint8Array.from(hllA.registers);
  const estimateAfterFirstMerge = hllA.estimateCardinality();

  // Union equivalence with single instance
  assert.deepStrictEqual(afterFirstMerge, hllUnionDirect.registers);
  assert.strictEqual(estimateAfterFirstMerge, hllUnionDirect.estimateCardinality());

  // Idempotency: merging B again and merging A into itself leaves state identical
  hllA.mergeRegisters(hllB);
  hllA.mergeRegisters(hllA);
  assert.deepStrictEqual(hllA.registers, afterFirstMerge);
  assert.strictEqual(hllA.estimateCardinality(), estimateAfterFirstMerge);

  // Commutativity: merging original A into B yields same registers
  const hllAOrig = new CharityMicroloansHyperLogLog(12);
  for (let i = 0; i < 3500; i++) hllAOrig.add(`loan-disbursement-${i}`);
  hllB.mergeRegisters(hllAOrig);
  assert.deepStrictEqual(hllB.registers, afterFirstMerge);

  // Merged cardinality accuracy within 5% of exact union (6,000)
  const unionError = Math.abs(estimateAfterFirstMerge - 6000) / 6000;
  assert.ok(unionError <= 0.05, `Union error ${(unionError * 100).toFixed(2)}% exceeded 5%`);

  // Precision mismatch and invalid argument throw appropriately
  const hllDifferentPrecision = new CharityMicroloansHyperLogLog(6);
  assert.throws(() => hllA.mergeRegisters(hllDifferentPrecision), RangeError);
  assert.throws(() => hllA.mergeRegisters(null), TypeError);
});

test('CharityMicroloansHyperLogLog - type separation and reset behavior', () => {
  const hll = new CharityMicroloansHyperLogLog(6);
  hll.add(42);
  hll.add('42');
  hll.add(true);
  hll.add(null);
  hll.add({ region: 'East Africa', trancheUsd: 250 });

  const statsBeforeReset = hll.getStats();
  assert.strictEqual(statsBeforeReset.totalEvents, 5);
  assert.ok(statsBeforeReset.estimate >= 4);

  hll.reset();
  assert.strictEqual(hll.estimateCardinality(), 0);
  assert.strictEqual(hll.totalEvents, 0);
  assert.strictEqual(hll.getStats().nonZeroRegisters, 0);
});
