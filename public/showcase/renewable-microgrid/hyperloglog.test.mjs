import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RenewableMicrogridHyperLogLog } from './hyperloglog.js';

test('countLeadingZeros handles 32-bit integers and 64-bit BigInts accurately', () => {
  const hll = new RenewableMicrogridHyperLogLog(6);

  // 32-bit integer inputs
  assert.equal(hll.countLeadingZeros(0x80000000), 0);
  assert.equal(hll.countLeadingZeros(0x00800000), 8);
  assert.equal(hll.countLeadingZeros(1), 31);
  assert.equal(hll.countLeadingZeros(0), 32);

  // 64-bit BigInt inputs
  assert.equal(hll.countLeadingZeros(1n << 63n), 0);
  assert.equal(hll.countLeadingZeros(1n << 55n), 8);
  assert.equal(hll.countLeadingZeros(1n), 63);
  assert.equal(hll.countLeadingZeros(0n), 64);

  // Custom bit-width masking (e.g. 58-bit remainder for p = 6)
  assert.equal(hll.countLeadingZeros(1n, 58), 57);
  assert.equal(hll.countLeadingZeros(0n, 58), 58);
});

test('hashing distributes sequential microgrid IDs uniformly across buckets', () => {
  const hll = new RenewableMicrogridHyperLogLog(6);
  const bucketCounts = new Array(hll.m).fill(0);
  const sampleSize = 6400; // Expected 100 items per bucket

  for (let i = 0; i < sampleSize; i += 1) {
    const hash = hll.hash64(`SOLAR-INVERTER-${i}`);
    const bucket = Number(hash >> BigInt(64 - hll.precision));
    bucketCounts[bucket] += 1;
  }

  const expected = sampleSize / hll.m;
  let chiSquared = 0;
  for (const count of bucketCounts) {
    assert.ok(count > 0, 'Every bucket should receive hits under uniform hashing');
    chiSquared += ((count - expected) ** 2) / expected;
  }

  // With df = 63, chi-squared > 105 occurs with p < 0.001 under a uniform distribution.
  assert.ok(
    chiSquared < 105,
    `Expected uniform bucket distribution (chiSquared=${chiSquared.toFixed(2)} < 105)`
  );
});

test('register maximum preservation is monotonic and invariant under duplicates', () => {
  const hll = new RenewableMicrogridHyperLogLog(6);
  const items = Array.from({ length: 400 }, (_, idx) => `BESS-NODE-${idx}`);

  let prevSnapshot = Array.from(hll.registers);
  for (const item of items) {
    hll.add(item);
    for (let b = 0; b < hll.m; b += 1) {
      assert.ok(
        hll.registers[b] >= prevSnapshot[b],
        `Register ${b} decreased from ${prevSnapshot[b]} to ${hll.registers[b]}`
      );
    }
    prevSnapshot = Array.from(hll.registers);
  }

  const estimateAfterUnique = hll.estimateCardinality();
  // Re-ingesting the exact same stream multiple times must not mutate registers.
  for (let round = 0; round < 3; round += 1) {
    for (const item of items) {
      hll.add(item);
    }
  }

  assert.deepEqual(Array.from(hll.registers), prevSnapshot);
  assert.equal(hll.estimateCardinality(), estimateAfterUnique);
});

test('estimates known stream cardinality within 5% error bounds', () => {
  // Precision p = 12 (m = 4096 registers) yields theoretical SE ~ 1.625%, well within 5%.
  const hll = new RenewableMicrogridHyperLogLog(12);
  assert.equal(hll.estimateCardinality(), 0);

  const testCheckpoints = [1000, 5000, 20000];
  let inserted = 0;

  for (const targetUnique of testCheckpoints) {
    while (inserted < targetUnique) {
      const id = `MICROGRID-TELEMETRY-${inserted}`;
      hll.add(id);
      // Inject duplicates to confirm deduplication does not inflate cardinality.
      if (inserted % 3 === 0) {
        hll.add(id);
      }
      inserted += 1;
    }

    const estimate = hll.estimateCardinality();
    const relativeError = Math.abs(estimate - targetUnique) / targetUnique;
    assert.ok(
      relativeError <= 0.05,
      `At exact=${targetUnique}, estimate=${estimate} had ${(relativeError * 100).toFixed(2)}% error (> 5%)`
    );
  }
});

test('default 64-register sketch stays within bounded theoretical error', () => {
  const hll = new RenewableMicrogridHyperLogLog(); // defaults to p=6, m=64
  assert.equal(hll.m, 64);
  assert.equal(hll.registers.length, 64);

  const exactCount = 2500;
  for (let i = 0; i < exactCount; i += 1) {
    hll.add(`DER-METER-${i}`);
  }

  const estimate = hll.estimateCardinality();
  const relError = Math.abs(estimate - exactCount) / exactCount;
  // Within 2x standard error (~26% for m=64)
  assert.ok(
    relError <= hll.getStandardError() * 2,
    `64-register estimate=${estimate} vs exact=${exactCount} exceeded 2*SE bound`
  );
});

test('mergeRegisters computes union maxima and is idempotent', () => {
  const substationA = new RenewableMicrogridHyperLogLog(10);
  const substationB = new RenewableMicrogridHyperLogLog(10);

  // Overlapping ranges: [0..2999] and [1500..4499] => 4500 unique items
  for (let i = 0; i < 3000; i += 1) substationA.add(`GRID-FEEDER-${i}`);
  for (let i = 1500; i < 4500; i += 1) substationB.add(`GRID-FEEDER-${i}`);

  substationA.mergeRegisters(substationB);
  const mergedRegistersFirst = Array.from(substationA.registers);
  const mergedEstimateFirst = substationA.estimateCardinality();

  // Merging the same sketch again and self-merging must be idempotent.
  substationA.mergeRegisters(substationB);
  substationA.mergeRegisters(substationA);

  assert.deepEqual(Array.from(substationA.registers), mergedRegistersFirst);
  assert.equal(substationA.estimateCardinality(), mergedEstimateFirst);

  const unionError = Math.abs(mergedEstimateFirst - 4500) / 4500;
  assert.ok(
    unionError <= 0.05,
    `Merged union estimate=${mergedEstimateFirst} vs 4500 exceeded 5% error (${(unionError * 100).toFixed(2)}%)`
  );

  // Mismatched precision must throw.
  const mismatched = new RenewableMicrogridHyperLogLog(6);
  assert.throws(() => substationA.mergeRegisters(mismatched), RangeError);
});
