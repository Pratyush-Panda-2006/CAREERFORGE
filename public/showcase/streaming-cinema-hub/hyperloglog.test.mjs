import test from 'node:test';
import assert from 'node:assert/strict';
import { StreamingCinemaHubHyperLogLog } from './hyperloglog.js';

test('countLeadingZeros handles 32-bit numbers, 64-bit BigInts, and rejects invalid inputs', () => {
  const hll = new StreamingCinemaHubHyperLogLog();

  // 32-bit unsigned integers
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

  // Invalid inputs
  assert.throws(() => hll.countLeadingZeros('123'), TypeError);
  assert.throws(() => hll.countLeadingZeros(Number.NaN), TypeError);
});

test('constructor validates precision bounds and reset clears state cleanly', () => {
  assert.throws(() => new StreamingCinemaHubHyperLogLog(3), RangeError);
  assert.throws(() => new StreamingCinemaHubHyperLogLog(17), RangeError);
  assert.throws(() => new StreamingCinemaHubHyperLogLog({ precision: 2.5 }), RangeError);

  const hll = new StreamingCinemaHubHyperLogLog({ precision: 6 });
  assert.equal(hll.registerCount, 64);
  hll.add('VIEWER-ALPHA-1');
  hll.add('VIEWER-ALPHA-2');
  assert.ok(hll.estimateCardinality() > 0);

  hll.reset();
  assert.equal(hll.estimateCardinality(), 0);
  assert.equal(hll.totalAdditions, 0);
  assert.equal(hll.lastUpdate, null);
  assert.ok(hll.getRegisters().every((v) => v === 0));
});

test('hashing exhibits uniformity across 64 buckets and all 64 bit positions', () => {
  const hll = new StreamingCinemaHubHyperLogLog(6);
  assert.equal(hll.registerCount, 64);

  // Determinism check for both 64-bit and 32-bit hash methods
  assert.equal(hll.hash64('CINE-STREAM-4K-ROOM-7'), hll.hash64('CINE-STREAM-4K-ROOM-7'));
  assert.equal(hll.hash32('CINE-STREAM-4K-ROOM-7'), hll.hash32('CINE-STREAM-4K-ROOM-7'));

  const bucketCounts = new Array(64).fill(0);
  const bitOneCounts = new Array(64).fill(0);
  const sampleSize = 6400;

  for (let i = 0; i < sampleSize; i += 1) {
    const h = hll.hash64(`cinema-viewer-frame-${i}`);
    const bucket = Number(h >> 58n);
    bucketCounts[bucket] += 1;

    for (let bit = 0; bit < 64; bit += 1) {
      if ((h >> BigInt(bit)) & 1n) {
        bitOneCounts[bit] += 1;
      }
    }
  }

  // Chi-square uniformity across 64 buckets (expected = 100 per bucket, df = 63)
  const expected = sampleSize / 64;
  let chiSquare = 0;
  for (const count of bucketCounts) {
    assert.ok(count > 0, 'Every bucket must receive samples');
    chiSquare += ((count - expected) ** 2) / expected;
  }
  assert.ok(chiSquare < 115, `Bucket chi-square ${chiSquare.toFixed(2)} exceeded uniformity threshold`);

  // Every bit position in the 64-bit hash should be ~50% ones (within [0.45, 0.55])
  for (let bit = 0; bit < 64; bit += 1) {
    const ratio = bitOneCounts[bit] / sampleSize;
    assert.ok(
      ratio >= 0.45 && ratio <= 0.55,
      `Bit ${bit} ones ratio ${ratio.toFixed(4)} fell outside [0.45, 0.55]`
    );
  }
});

test('preserves register maximum values monotonically across duplicates and collisions', () => {
  const hll = new StreamingCinemaHubHyperLogLog(6);

  assert.equal(hll.estimateCardinality(), 0);

  // Repeating identical item must preserve exact register state
  const first = hll.add('WATCH-PARTY-HOST-001');
  const snapshotAfterFirst = hll.getRegisters();
  for (let i = 0; i < 500; i += 1) {
    const repeat = hll.add('WATCH-PARTY-HOST-001');
    assert.equal(repeat.bucketIndex, first.bucketIndex);
    assert.equal(repeat.updated, false);
  }
  assert.deepEqual(hll.getRegisters(), snapshotAfterFirst);
  assert.equal(hll.estimateCardinality(), 1);

  // Find two items mapping to the same bucket with distinct rho values; insert higher before lower
  const probeHll = new StreamingCinemaHubHyperLogLog(6);
  const byBucket = new Map();
  let highItem = null;
  let lowItem = null;

  for (let i = 0; i < 4000; i += 1) {
    const candidate = `stream-collision-probe-${i}`;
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

  const collisionHll = new StreamingCinemaHubHyperLogLog(6);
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
    const hll = new StreamingCinemaHubHyperLogLog({ precision: 12 }); // 4096 registers, std error ~1.625%
    const exact = new Set();

    for (let round = 0; round < duplicatesMultiplier; round += 1) {
      for (let i = 0; i < uniqueCount; i += 1) {
        const key = `cinema-stream-${uniqueCount}-viewer-${i}`;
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

    const metrics = hll.getMetrics(exact.size);
    assert.equal(metrics.exactCount, exact.size);
    assert.ok(metrics.actualErrorPct <= 5);
  }
});

test('mergeRegisters combines distributed edge sketches accurately and is idempotent', () => {
  const hllA = new StreamingCinemaHubHyperLogLog(10);
  const hllB = new StreamingCinemaHubHyperLogLog(10);
  const combinedDirect = new StreamingCinemaHubHyperLogLog(10);

  // Overlapping viewer sessions across two regional CDN edge nodes
  for (let i = 0; i < 3000; i += 1) {
    const item = `cdn-viewer-${i}`;
    hllA.add(item);
    combinedDirect.add(item);
  }
  for (let i = 1500; i < 5000; i += 1) {
    const item = `cdn-viewer-${i}`;
    hllB.add(item);
    combinedDirect.add(item);
  }

  hllA.mergeRegisters(hllB);
  const registersAfterFirstMerge = hllA.getRegisters();
  const estimateAfterFirstMerge = hllA.estimateCardinality();

  // Merged sketch must match direct ingestion of the union
  assert.deepEqual(registersAfterFirstMerge, combinedDirect.getRegisters());
  assert.equal(estimateAfterFirstMerge, combinedDirect.estimateCardinality());

  // Idempotency: re-merging the same sketch or self-merging leaves registers and estimate unchanged
  hllA.mergeRegisters(hllB);
  assert.deepEqual(hllA.getRegisters(), registersAfterFirstMerge);
  assert.equal(hllA.estimateCardinality(), estimateAfterFirstMerge);

  hllA.mergeRegisters(hllA);
  assert.deepEqual(hllA.getRegisters(), registersAfterFirstMerge);
  assert.equal(hllA.estimateCardinality(), estimateAfterFirstMerge);

  // Guard against mismatched register counts or invalid merge targets
  const mismatched = new StreamingCinemaHubHyperLogLog(6);
  assert.throws(() => hllA.mergeRegisters(mismatched), RangeError);
  assert.throws(() => hllA.mergeRegisters(null), TypeError);
});
