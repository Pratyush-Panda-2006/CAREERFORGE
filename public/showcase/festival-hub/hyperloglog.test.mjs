import test from 'node:test';
import assert from 'node:assert/strict';
import { FestivalHubHyperLogLog } from './hyperloglog.js';

test('constructor validates precision and hashBits and reset restores zero state', () => {
  assert.throws(() => new FestivalHubHyperLogLog({ precision: 3 }), RangeError);
  assert.throws(() => new FestivalHubHyperLogLog({ precision: 17 }), RangeError);
  assert.throws(() => new FestivalHubHyperLogLog({ precision: 8.5 }), RangeError);
  assert.throws(() => new FestivalHubHyperLogLog({ hashBits: 16 }), RangeError);

  const hll = new FestivalHubHyperLogLog(6);
  assert.equal(hll.precision, 6);
  assert.equal(hll.registerCount, 64);
  assert.equal(hll.hashBits, 64);
  assert.ok(Math.abs(hll.theoreticalStandardError() - 1.04 / 8) < 1e-12);

  hll.add('rfid-wristband-001');
  assert.equal(hll.totalEvents, 1);
  assert.ok(hll.lastUpdate !== null);

  hll.reset();
  assert.equal(hll.totalEvents, 0);
  assert.equal(hll.lastUpdate, null);
  assert.equal(hll.estimateCardinality(), 0);
  assert.ok(hll.registers.every(v => v === 0));
});

test('countLeadingZeros handles 32-bit numbers, 64-bit BigInts, and rejects invalid inputs', () => {
  const hll = new FestivalHubHyperLogLog();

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

  assert.throws(() => hll.countLeadingZeros('not-a-hash'), TypeError);
  assert.throws(() => hll.countLeadingZeros(Number.NaN), TypeError);
  assert.throws(() => hll.countLeadingZeros(Number.POSITIVE_INFINITY), TypeError);
});

test('hashing uniformity distributes items evenly across 64 buckets for 64-bit and 32-bit hashers', () => {
  for (const hashBits of [64, 32]) {
    const hll = new FestivalHubHyperLogLog({ precision: 6, hashBits });
    const buckets = new Uint32Array(64);
    const sampleSize = 12800; // Expected 200 hits per bucket
    const shift64 = BigInt(64 - 6);

    for (let i = 0; i < sampleSize; i++) {
      const token = `festival-stage-ping-${i}`;
      if (hashBits === 64) {
        const h = hll.hash64(token);
        buckets[Number(h >> shift64)] += 1;
      } else {
        const h = hll.hash32(token);
        buckets[h >>> (32 - 6)] += 1;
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

    assert.ok(minCount > 130, `${hashBits}-bit min bucket count (${minCount}) too low`);
    assert.ok(maxCount < 270, `${hashBits}-bit max bucket count (${maxCount}) too high`);
    assert.ok(
      chiSquared < 105,
      `${hashBits}-bit chi-squared (${chiSquared.toFixed(2)}) exceeds uniformity threshold`
    );
  }

  const hll = new FestivalHubHyperLogLog();
  assert.notEqual(hll.hash64(42), hll.hash64('42'));
  assert.notEqual(hll.hash64(null), hll.hash64(undefined));
  assert.equal(hll.hash64(-0), hll.hash64(0));
});

test('register maximum preservation is monotonic and duplicate stream items are idempotent', () => {
  const hll = new FestivalHubHyperLogLog({ precision: 6 });
  let prevSnapshot = new Uint8Array(hll.registers);

  for (let i = 0; i < 600; i++) {
    const result = hll.add(`wristband-gate-${i}`);
    assert.ok(result.rank >= 1, 'Rank ρ(w) must be at least 1');

    for (let r = 0; r < hll.registerCount; r++) {
      assert.ok(
        hll.registers[r] >= prevSnapshot[r],
        `Register ${r} regressed from ${prevSnapshot[r]} to ${hll.registers[r]}`
      );
    }
    prevSnapshot = new Uint8Array(hll.registers);
  }

  const estimateBeforeDuplicates = hll.estimateCardinality();

  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < 600; i++) {
      const result = hll.add(`wristband-gate-${i}`);
      assert.equal(result.updated, false, 'Duplicate item must never raise a register');
    }
  }

  assert.deepEqual(hll.registers, prevSnapshot);
  assert.equal(hll.estimateCardinality(), estimateBeforeDuplicates);
});

test('known stream cardinality accuracy stays within 5% error bounds', () => {
  const empty = new FestivalHubHyperLogLog();
  assert.equal(empty.estimateCardinality(), 0);

  for (const hashBits of [64, 32]) {
    for (const targetCardinality of [500, 2500, 10000, 25000]) {
      const hll = new FestivalHubHyperLogLog({ precision: 12, hashBits });
      for (let i = 0; i < targetCardinality; i++) {
        hll.add(`pulse-wave-${hashBits}-${targetCardinality}-${i}`);
      }

      const estimated = hll.estimateCardinality();
      const relativeError = Math.abs(estimated - targetCardinality) / targetCardinality;
      assert.ok(
        relativeError <= 0.05,
        `Expected <= 5% error for N=${targetCardinality} (${hashBits}-bit), got est=${estimated} (${(relativeError * 100).toFixed(2)}%)`
      );
    }
  }

  // Heavy duplicate stream: 20,000 gate pings across 5,000 unique wristbands
  const dupHll = new FestivalHubHyperLogLog();
  for (let eventIdx = 0; eventIdx < 20000; eventIdx++) {
    dupHll.add(`main-stage-rfid-${eventIdx % 5000}`);
  }
  const dupEst = dupHll.estimateCardinality();
  const dupError = Math.abs(dupEst - 5000) / 5000;
  assert.equal(dupHll.totalEvents, 20000);
  assert.ok(
    dupError <= 0.05,
    `Duplicate-heavy stream error exceeded 5%: est=${dupEst} (${(dupError * 100).toFixed(2)}%)`
  );
});

test('register merge is idempotent, commutative, matches union sketch, and rejects incompatible sketches', () => {
  const sketchA = new FestivalHubHyperLogLog({ precision: 10 });
  const sketchB = new FestivalHubHyperLogLog({ precision: 10 });
  const unionReference = new FestivalHubHyperLogLog({ precision: 10 });

  for (let i = 0; i < 3000; i++) {
    const item = `vip-lounge-${i}`;
    sketchA.add(item);
    unionReference.add(item);
  }
  for (let i = 2000; i < 6000; i++) {
    const item = `vip-lounge-${i}`;
    sketchB.add(item);
    unionReference.add(item);
  }

  // Self-merge idempotency
  const beforeSelf = new Uint8Array(sketchA.registers);
  const estimateBeforeSelf = sketchA.estimateCardinality();
  sketchA.mergeRegisters(sketchA);
  assert.deepEqual(sketchA.registers, beforeSelf);
  assert.equal(sketchA.estimateCardinality(), estimateBeforeSelf);

  // Commutative merge matches single-pass union
  const mergedAB = new FestivalHubHyperLogLog({ precision: 10 })
    .mergeRegisters(sketchA)
    .mergeRegisters(sketchB);
  const mergedBA = new FestivalHubHyperLogLog({ precision: 10 })
    .mergeRegisters(sketchB)
    .mergeRegisters(sketchA);

  assert.deepEqual(mergedAB.registers, unionReference.registers);
  assert.deepEqual(mergedBA.registers, unionReference.registers);
  assert.equal(mergedAB.estimateCardinality(), unionReference.estimateCardinality());
  assert.equal(mergedBA.estimateCardinality(), unionReference.estimateCardinality());

  // Re-merging B is idempotent
  mergedAB.mergeRegisters(sketchB);
  assert.deepEqual(mergedAB.registers, unionReference.registers);

  // Validation guards
  assert.throws(() => sketchA.mergeRegisters(null), TypeError);
  assert.throws(
    () => sketchA.mergeRegisters(new FestivalHubHyperLogLog({ precision: 6 })),
    RangeError
  );
  assert.throws(
    () => sketchA.mergeRegisters(new FestivalHubHyperLogLog({ precision: 10, hashBits: 32 })),
    RangeError
  );
});
