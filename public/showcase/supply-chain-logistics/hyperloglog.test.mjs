import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { SupplyChainLogisticsHyperLogLog } from './hyperloglog.js';

describe('SupplyChainLogisticsHyperLogLog', () => {
  test('counts leading zeros accurately for 64-bit BigInt and 32-bit numbers', () => {
    const hll = new SupplyChainLogisticsHyperLogLog(6);

    assert.equal(hll.countLeadingZeros(0n), 64);
    assert.equal(hll.countLeadingZeros(1n << 63n), 0);
    assert.equal(hll.countLeadingZeros(1n << 60n), 3);
    assert.equal(hll.countLeadingZeros(1n), 63);
    assert.equal(hll.countLeadingZeros(0x0001000000000000n), 15);

    assert.equal(hll.countLeadingZeros(0), 32);
    assert.equal(hll.countLeadingZeros(0x80000000), 0);
    assert.equal(hll.countLeadingZeros(0x00010000), 15);
    assert.equal(hll.countLeadingZeros(1), 31);

    assert.throws(() => hll.countLeadingZeros('not-a-hash'), TypeError);
  });

  test('hashes stream items with uniform bucket distribution and bit balance', () => {
    const hll = new SupplyChainLogisticsHyperLogLog(6); // 64 buckets
    const bucketCounts = new Array(64).fill(0);
    const totalSamples = 6400;
    let bitOnes = 0;

    for (let i = 0; i < totalSamples; i += 1) {
      const h = hll.hash64(`CARGO-SKU-${i}`);
      const bucket = Number(h >> 58n);
      bucketCounts[bucket] += 1;
      // Check lowest bit uniformity as well
      if ((h & 1n) === 1n) {
        bitOnes += 1;
      }
    }

    const expectedPerBucket = totalSamples / 64; // 100
    // Chi-square statistic across 64 buckets (df = 63, critical value p=0.001 is ~103.4)
    let chiSquare = 0;
    for (const count of bucketCounts) {
      assert.ok(count > 0, 'Every bucket should receive hits under uniform hashing');
      chiSquare += ((count - expectedPerBucket) ** 2) / expectedPerBucket;
    }

    assert.ok(
      chiSquare < 105,
      `Bucket distribution chi-square (${chiSquare.toFixed(2)}) exceeds uniformity threshold`
    );

    const bitOneRatio = bitOnes / totalSamples;
    assert.ok(
      bitOneRatio > 0.45 && bitOneRatio < 0.55,
      `Expected ~0.50 LSB balance, got ${bitOneRatio.toFixed(4)}`
    );
  });

  test('preserves maximum rank per register and ignores duplicates', () => {
    const hll = new SupplyChainLogisticsHyperLogLog(6);
    const sample = 'MSCU-904821-7';

    const first = hll.add(sample);
    assert.equal(first.updated, true);
    assert.equal(hll.registers[first.bucketIndex], first.rho);

    // Repeating the same element must preserve the register value
    const repeat = hll.add(sample);
    assert.equal(repeat.updated, false);
    assert.equal(hll.registers[first.bucketIndex], first.rho);

    // Manually pre-seed a higher rank in a target bucket and verify lower-rank items never overwrite it
    let lowerItem = null;
    for (let i = 0; i < 500; i += 1) {
      const candidate = `PROBE-${i}`;
      const h = hll.hash64(candidate);
      const bucket = Number(h >> 58n);
      if (bucket === first.bucketIndex) {
        const lz = Math.min(hll.countLeadingZeros(BigInt.asUintN(64, h << 6n)), 58);
        if (lz + 1 < 12) {
          lowerItem = candidate;
          break;
        }
      }
    }
    assert.ok(lowerItem !== null, 'Found probe item colliding in target bucket with rank < 12');

    hll.registers[first.bucketIndex] = 12;
    const afterLower = hll.add(lowerItem);
    assert.equal(afterLower.updated, false);
    assert.equal(hll.registers[first.bucketIndex], 12);
  });

  test('estimates known stream cardinalities within 5% error bounds', () => {
    const testSizes = [500, 2500, 10000, 25000];

    for (const exact of testSizes) {
      const hll = new SupplyChainLogisticsHyperLogLog(12); // 4096 registers (sigma ~ 1.625%)

      for (let i = 0; i < exact; i += 1) {
        hll.add(`WAYBILL-${i}`);
        // Inject repeated duplicates to verify frequency independence
        if (i % 3 === 0) {
          hll.add(`WAYBILL-${i}`);
        }
      }

      const estimate = hll.estimateCardinality();
      const relativeError = Math.abs(estimate - exact) / exact;

      assert.ok(
        relativeError <= 0.05,
        `Exact=${exact}, Estimate=${estimate}, RelativeError=${(relativeError * 100).toFixed(2)}% (> 5%)`
      );
    }
  });

  test('estimates accurately with 32-bit hashing mode as well', () => {
    const hll = new SupplyChainLogisticsHyperLogLog({ precision: 12, hashBits: 32 });
    const exact = 5000;

    for (let i = 0; i < exact; i += 1) {
      hll.add(`CONTAINER-32B-${i}`);
    }

    const estimate = hll.estimateCardinality();
    const relativeError = Math.abs(estimate - exact) / exact;
    assert.ok(
      relativeError <= 0.05,
      `32-bit mode Exact=${exact}, Estimate=${estimate}, Error=${(relativeError * 100).toFixed(2)}%`
    );
  });

  test('supports idempotent, commutative register merging across distributed HLLs', () => {
    const hllWest = new SupplyChainLogisticsHyperLogLog(12);
    const hllEast = new SupplyChainLogisticsHyperLogLog(12);
    const hllCombinedDirect = new SupplyChainLogisticsHyperLogLog(12);

    // Overlap: 1000 shared + 1500 west-only + 1500 east-only = 4000 distinct
    for (let i = 0; i < 2500; i += 1) {
      const id = `SHIPMENT-${i}`;
      hllWest.add(id);
      hllCombinedDirect.add(id);
    }
    for (let i = 1000; i < 4000; i += 1) {
      const id = `SHIPMENT-${i}`;
      hllEast.add(id);
      hllCombinedDirect.add(id);
    }

    hllWest.mergeRegisters(hllEast);
    assert.deepEqual(hllWest.registers, hllCombinedDirect.registers);

    const firstEstimate = hllWest.estimateCardinality();
    const afterFirstMerge = new Uint8Array(hllWest.registers);

    // Merging the same HLL again (and merging with self) must be strictly idempotent
    hllWest.mergeRegisters(hllEast);
    hllWest.mergeRegisters(hllWest);
    assert.deepEqual(hllWest.registers, afterFirstMerge);
    assert.equal(hllWest.estimateCardinality(), firstEstimate);

    const relError = Math.abs(firstEstimate - 4000) / 4000;
    assert.ok(relError <= 0.05, `Merged estimate ${firstEstimate} exceeded 5% bound of 4000`);

    // Mismatched register counts must throw
    const incompatible = new SupplyChainLogisticsHyperLogLog(6);
    assert.throws(() => hllWest.mergeRegisters(incompatible), RangeError);
  });

  test('handles empty state, reset, and 64-cell heatmap rollup', () => {
    const hll = new SupplyChainLogisticsHyperLogLog(6);
    assert.equal(hll.estimateCardinality(), 0);

    const cells = hll.getHeatmapBuckets(64);
    assert.equal(cells.length, 64);
    assert.ok(cells.every((cell) => cell.maxRho === 0 && cell.span === 1));

    hll.add('PORT-SGP-01');
    assert.ok(hll.estimateCardinality() >= 1);

    hll.reset();
    assert.equal(hll.estimateCardinality(), 0);
    assert.ok(hll.registers.every((val) => val === 0));
  });
});
