import test from 'node:test';
import assert from 'node:assert/strict';
import { FitnessCrossfitProHyperLogLog } from './hyperloglog.js';

test('Constructor validates precision and hashBits options', () => {
  const defaultHll = new FitnessCrossfitProHyperLogLog();
  assert.equal(defaultHll.precision, 12);
  assert.equal(defaultHll.hashBits, 64);
  assert.equal(defaultHll.registerCount, 4096);

  const numericPrecision = new FitnessCrossfitProHyperLogLog(6);
  assert.equal(numericPrecision.precision, 6);
  assert.equal(numericPrecision.registerCount, 64);

  assert.throws(() => new FitnessCrossfitProHyperLogLog({ precision: 3 }), RangeError);
  assert.throws(() => new FitnessCrossfitProHyperLogLog({ precision: 17 }), RangeError);
  assert.throws(() => new FitnessCrossfitProHyperLogLog({ precision: 8.5 }), RangeError);
  assert.throws(() => new FitnessCrossfitProHyperLogLog({ hashBits: 128 }), RangeError);
});

test('countLeadingZeros handles both 32-bit numbers and 64-bit BigInts', () => {
  const hll = new FitnessCrossfitProHyperLogLog();

  // 32-bit unsigned integers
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
    const hll = new FitnessCrossfitProHyperLogLog({ precision: 6, hashBits });
    const buckets = new Uint32Array(64);
    const sampleSize = 12800; // Expected 200 per bucket
    const shift64 = BigInt(64 - 6);

    for (let i = 0; i < sampleSize; i++) {
      const key = `wod-athlete-sensor-${i}`;
      if (hashBits === 64) {
        const h = hll.hash64(key);
        const bucket = Number(h >> shift64);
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
    assert.ok(
      chiSquared < 105,
      `${hashBits}-bit chi-squared (${chiSquared.toFixed(2)}) exceeds uniformity bound`
    );
  }

  // Distinct JS types do not collide
  const hll = new FitnessCrossfitProHyperLogLog();
  assert.notEqual(hll.hash64(42), hll.hash64('42'));
  assert.notEqual(hll.hash32(42), hll.hash32('42'));
});

test('Register maximum preservation and duplicate idempotency', () => {
  const hll = new FitnessCrossfitProHyperLogLog({ precision: 6 });
  let snapshot = new Uint8Array(hll.registers);

  for (let i = 0; i < 500; i++) {
    const res = hll.add(`emom-hr-zone-${i}`);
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
      const res = hll.add(`emom-hr-zone-${i}`);
      assert.equal(res.updated, false, 'Duplicate item must not increase register rank');
    }
  }

  assert.deepEqual(hll.registers, snapshot);
  assert.equal(hll.estimateCardinality(), estimateBeforeDuplicates);
});

test('Known stream cardinality accuracy stays within 5% error bounds', () => {
  const empty = new FitnessCrossfitProHyperLogLog();
  assert.equal(empty.estimateCardinality(), 0);

  for (const hashBits of [64, 32]) {
    for (const targetCardinality of [500, 2500, 10000, 25000, 50000]) {
      const hll = new FitnessCrossfitProHyperLogLog({ precision: 14, hashBits });
      for (let i = 0; i < targetCardinality; i++) {
        hll.add(`crossfit-box-stream-${hashBits}-${targetCardinality}-${i}`);
      }

      const estimated = hll.estimateCardinality();
      const relativeError = Math.abs(estimated - targetCardinality) / targetCardinality;
      assert.ok(
        relativeError <= 0.05,
        `Expected <= 5% error for N=${targetCardinality} (${hashBits}-bit), got est=${estimated} (${(relativeError * 100).toFixed(2)}%)`
      );
    }
  }

  // Duplicate-heavy stream: 20,000 events with 5,000 unique items
  const dupHll = new FitnessCrossfitProHyperLogLog();
  for (let eventIdx = 0; eventIdx < 20000; eventIdx++) {
    dupHll.add(`tabata-round-${eventIdx % 5000}`);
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
  const sketchA = new FitnessCrossfitProHyperLogLog({ precision: 10 });
  const sketchB = new FitnessCrossfitProHyperLogLog({ precision: 10 });
  const unionReference = new FitnessCrossfitProHyperLogLog({ precision: 10 });

  // Overlapping streams: A has [0..2999], B has [2000..5999]
  for (let i = 0; i < 3000; i++) {
    const item = `affiliate-athlete-${i}`;
    sketchA.add(item);
    unionReference.add(item);
  }
  for (let i = 2000; i < 6000; i++) {
    const item = `affiliate-athlete-${i}`;
    sketchB.add(item);
    unionReference.add(item);
  }

  // Self-merge idempotency
  const beforeSelf = new Uint8Array(sketchA.registers);
  const estBeforeSelf = sketchA.estimateCardinality();
  sketchA.mergeRegisters(sketchA);
  assert.deepEqual(sketchA.registers, beforeSelf);
  assert.equal(sketchA.estimateCardinality(), estBeforeSelf);

  // Merge A <- B and B <- A match single-pass union
  const mergedAB = new FitnessCrossfitProHyperLogLog({ precision: 10 })
    .mergeRegisters(sketchA)
    .mergeRegisters(sketchB);
  const mergedBA = new FitnessCrossfitProHyperLogLog({ precision: 10 })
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

  // Incompatible sketch configurations and invalid args throw
  assert.throws(() => mergedAB.mergeRegisters(null), TypeError);
  assert.throws(
    () => mergedAB.mergeRegisters(new FitnessCrossfitProHyperLogLog({ precision: 8 })),
    RangeError
  );
  assert.throws(
    () => mergedAB.mergeRegisters(new FitnessCrossfitProHyperLogLog({ precision: 10, hashBits: 32 })),
    RangeError
  );
});

test('getRegisterMatrix and reset maintain consistent state', () => {
  const hll = new FitnessCrossfitProHyperLogLog({ precision: 12 });
  for (let i = 0; i < 250; i++) {
    hll.add(`wod-checkin-${i}`);
  }

  const matrix = hll.getRegisterMatrix(64);
  assert.equal(matrix.length, 64);
  assert.equal(matrix[0].groupSize, 64);
  assert.ok(hll.getStats().nonZeroRegisters > 0);

  hll.reset();
  assert.equal(hll.totalEvents, 0);
  assert.equal(hll.lastUpdate, null);
  assert.equal(hll.estimateCardinality(), 0);
  assert.equal(hll.getStats().nonZeroRegisters, 0);
});
