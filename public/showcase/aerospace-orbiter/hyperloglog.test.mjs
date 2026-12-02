import test from 'node:test';
import assert from 'node:assert/strict';
import { AerospaceOrbiterHyperLogLog } from './hyperloglog.js';

test('countLeadingZeros handles 32-bit numbers and 64-bit BigInts accurately', () => {
  const hll = new AerospaceOrbiterHyperLogLog();

  // 32-bit unsigned numbers
  assert.equal(hll.countLeadingZeros(0), 32);
  assert.equal(hll.countLeadingZeros(1), 31);
  assert.equal(hll.countLeadingZeros(0x80000000), 0);
  assert.equal(hll.countLeadingZeros(0x0000ffff), 16);
  assert.equal(hll.countLeadingZeros(0x00800000), 8);

  // 64-bit unsigned BigInts
  assert.equal(hll.countLeadingZeros(0n), 64);
  assert.equal(hll.countLeadingZeros(1n), 63);
  assert.equal(hll.countLeadingZeros(1n << 63n), 0);
  assert.equal(hll.countLeadingZeros(0x00ff000000000000n), 8);
});

test('hashing exhibits uniformity across 64 buckets and bit positions', () => {
  const hll = new AerospaceOrbiterHyperLogLog(6);
  assert.equal(hll.registerCount, 64);

  // Determinism check
  assert.equal(hll.hash64('ORBITER-TELEMETRY-42'), hll.hash64('ORBITER-TELEMETRY-42'));
  assert.equal(hll.hash32('ORBITER-TELEMETRY-42'), hll.hash32('ORBITER-TELEMETRY-42'));

  const bucketCounts = new Array(64).fill(0);
  const bitOneCounts = new Array(64).fill(0);
  const sampleSize = 6400;

  for (let i = 0; i < sampleSize; i += 1) {
    const h = hll.hash64(`orbiter-frame-${i}`);
    const bucket = Number(h >> 58n);
    bucketCounts[bucket] += 1;

    for (let bit = 0; bit < 64; bit += 1) {
      if ((h >> BigInt(bit)) & 1n) {
        bitOneCounts[bit] += 1;
      }
    }
  }

  // Chi-square uniformity across 64 buckets (expected = 100 per bucket, df = 63; < 110 is well within p > 0.0002)
  const expected = sampleSize / 64;
  let chiSquare = 0;
  for (const count of bucketCounts) {
    assert.ok(count > 0, 'Every bucket must receive samples');
    chiSquare += ((count - expected) ** 2) / expected;
  }
  assert.ok(chiSquare < 115, `Bucket chi-square ${chiSquare.toFixed(2)} exceeded uniformity threshold`);

  // Every bit position in the 64-bit hash should be ~50% ones (within 45%-55%)
  for (let bit = 0; bit < 64; bit += 1) {
    const ratio = bitOneCounts[bit] / sampleSize;
    assert.ok(
      ratio >= 0.45 && ratio <= 0.55,
      `Bit ${bit} ones ratio ${ratio.toFixed(4)} fell outside [0.45, 0.55]`
    );
  }
});

test('preserves register maximum values monotonically across duplicates and collisions', () => {
  const hll = new AerospaceOrbiterHyperLogLog(6);

  assert.equal(hll.estimateCardinality(), 0);

  // Repeating identical item must preserve exact register state
  const first = hll.add('APOLLO-SAT-001');
  const snapshotAfterFirst = hll.getRegisters();
  for (let i = 0; i < 500; i += 1) {
    const repeat = hll.add('APOLLO-SAT-001');
    assert.equal(repeat.bucketIndex, first.bucketIndex);
    assert.equal(repeat.updated, false);
  }
  assert.deepEqual(hll.getRegisters(), snapshotAfterFirst);
  assert.equal(hll.estimateCardinality(), 1);

  // Find two items landing in the same bucket with different rho values, then add higher before lower
  const probeHll = new AerospaceOrbiterHyperLogLog(6);
  const byBucket = new Map();
  let highItem = null;
  let lowItem = null;

  for (let i = 0; i < 4000; i += 1) {
    const candidate = `collision-probe-${i}`;
    const info = probeHll.add(candidate);
    const existing = byBucket.get(info.bucketIndex);
    if (!existing) {
      byBucket.set(info.bucketIndex, { item: candidate, rho: info.rho });
    } else if (existing.rho !== info.rho) {
      if (existing.rho > info.rho) {
        highItem = existing;
        lowItem = { item: candidate, rho: info.rho };
      } else {
        highItem = { item: candidate, rho: info.rho };
        lowItem = existing;
      }
      break;
    }
  }

  assert.ok(highItem && lowItem, 'Expected to find same-bucket items with distinct rho values');

  const collisionHll = new AerospaceOrbiterHyperLogLog(6);
  const highRes = collisionHll.add(highItem.item);
  assert.equal(highRes.updated, true);

  const lowRes = collisionHll.add(lowItem.item);
  assert.equal(lowRes.bucketIndex, highRes.bucketIndex);
  assert.equal(lowRes.updated, false);
  assert.equal(collisionHll.getRegisters()[highRes.bucketIndex], highItem.rho);
});

test('estimates known stream cardinalities within 5% error bounds', () => {
  const streams = [
    { uniqueCount: 500, duplicatesMultiplier: 3 },
    { uniqueCount: 5000, duplicatesMultiplier: 2 },
    { uniqueCount: 25000, duplicatesMultiplier: 2 }
  ];

  for (const { uniqueCount, duplicatesMultiplier } of streams) {
    const hll = new AerospaceOrbiterHyperLogLog({ precision: 12 }); // 4096 registers, std error ~1.625%
    const exact = new Set();

    for (let round = 0; round < duplicatesMultiplier; round += 1) {
      for (let i = 0; i < uniqueCount; i += 1) {
        const key = `telemetry-${uniqueCount}-id-${i}`;
        exact.add(key);
        hll.add(key);
      }
    }

    const estimate = hll.estimateCardinality();
    const relError = Math.abs(estimate - exact.size) / exact.size;
    assert.ok(
      relError <= 0.05,
      `Stream size ${exact.size}: estimate ${estimate} exceeded 5% error (${(relError * 100).toFixed(2)}%)`
    );
  }
});

test('mergeRegisters combines distributed sketches accurately and is idempotent', () => {
  const hllA = new AerospaceOrbiterHyperLogLog(10);
  const hllB = new AerospaceOrbiterHyperLogLog(10);
  const combinedDirect = new AerospaceOrbiterHyperLogLog(10);

  // Overlapping streams across two orbital ground stations
  for (let i = 0; i < 3000; i += 1) {
    const item = `dsn-alpha-${i}`;
    hllA.add(item);
    combinedDirect.add(item);
  }
  for (let i = 1500; i < 5000; i += 1) {
    const item = `dsn-alpha-${i}`;
    hllB.add(item);
    combinedDirect.add(item);
  }

  hllA.mergeRegisters(hllB);
  const registersAfterFirstMerge = hllA.getRegisters();
  const estimateAfterFirstMerge = hllA.estimateCardinality();

  // Merged sketch must match direct ingestion of the union
  assert.deepEqual(registersAfterFirstMerge, combinedDirect.getRegisters());
  assert.equal(estimateAfterFirstMerge, combinedDirect.estimateCardinality());

  // Idempotency: merging the same sketch again or merging self leaves registers unchanged
  hllA.mergeRegisters(hllB);
  assert.deepEqual(hllA.getRegisters(), registersAfterFirstMerge);
  assert.equal(hllA.estimateCardinality(), estimateAfterFirstMerge);

  hllA.mergeRegisters(hllA);
  assert.deepEqual(hllA.getRegisters(), registersAfterFirstMerge);
  assert.equal(hllA.estimateCardinality(), estimateAfterFirstMerge);

  // Guard against mismatched register sizes or invalid merge targets
  const mismatched = new AerospaceOrbiterHyperLogLog(6);
  assert.throws(() => hllA.mergeRegisters(mismatched), RangeError);
  assert.throws(() => hllA.mergeRegisters(null), TypeError);
});
