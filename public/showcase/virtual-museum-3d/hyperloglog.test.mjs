/**
 * Virtual Museum 3D — HyperLogLog Unit Tests
 * Tests hashing uniformity, leading zero counting, register maximum preservation,
 * known stream cardinality accuracy within 5% error bounds, and register merge idempotency.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { VirtualMuseum3dHyperLogLog } from './hyperloglog.js';

describe('VirtualMuseum3dHyperLogLog', () => {
  describe('Configuration & Validation', () => {
    it('initializes with default precision 12 (4096 registers)', () => {
      const hll = new VirtualMuseum3dHyperLogLog();
      assert.equal(hll.precision, 12);
      assert.equal(hll.registerCount, 4096);
      assert.equal(hll.registers.length, 4096);
      assert.equal(hll.estimateCardinality(), 0);
    });

    it('supports custom precision and options object (including 64-register mode p=6)', () => {
      const hll6 = new VirtualMuseum3dHyperLogLog(6);
      assert.equal(hll6.registerCount, 64);

      const hllOpts = new VirtualMuseum3dHyperLogLog({ precision: 10 });
      assert.equal(hllOpts.precision, 10);
      assert.equal(hllOpts.registerCount, 1024);
    });

    it('rejects invalid precision values', () => {
      assert.throws(() => new VirtualMuseum3dHyperLogLog(3), RangeError);
      assert.throws(() => new VirtualMuseum3dHyperLogLog(17), RangeError);
      assert.throws(() => new VirtualMuseum3dHyperLogLog(8.5), RangeError);
    });
  });

  describe('Leading Zero Counting (countLeadingZeros)', () => {
    it('counts leading zeros accurately for 32-bit unsigned integers', () => {
      const hll = new VirtualMuseum3dHyperLogLog();
      assert.equal(hll.countLeadingZeros(0), 32);
      assert.equal(hll.countLeadingZeros(0x80000000), 0);
      assert.equal(hll.countLeadingZeros(0x00000001), 31);
      assert.equal(hll.countLeadingZeros(0x00100000), 11);
      assert.equal(hll.countLeadingZeros(0x000f0000), 12);
    });

    it('counts leading zeros accurately for 64-bit BigInt hashes', () => {
      const hll = new VirtualMuseum3dHyperLogLog();
      assert.equal(hll.countLeadingZeros(0n), 64);
      assert.equal(hll.countLeadingZeros(1n << 63n), 0);
      assert.equal(hll.countLeadingZeros(1n), 63);
      assert.equal(hll.countLeadingZeros(1n << 40n), 23);
      assert.equal(hll.countLeadingZeros(0x0000000080000000n), 32);
    });

    it('rejects out-of-range or invalid hash inputs', () => {
      const hll = new VirtualMuseum3dHyperLogLog();
      assert.throws(() => hll.countLeadingZeros(-1n), RangeError);
      assert.throws(() => hll.countLeadingZeros(1n << 64n), RangeError);
      assert.throws(() => hll.countLeadingZeros(-5), RangeError);
      assert.throws(() => hll.countLeadingZeros('1010'), TypeError);
    });
  });

  describe('Hashing Uniformity', () => {
    it('distributes hashed elements uniformly across 64 buckets (chi-square check)', () => {
      const hll = new VirtualMuseum3dHyperLogLog(6);
      const sampleCount = 6400; // Expected mean = 100 per bucket
      const bucketCounts = new Array(64).fill(0);

      for (let i = 0; i < sampleCount; i++) {
        const res = hll.add(`museum-artifact-${i}`);
        bucketCounts[res.bucketIndex] += 1;
      }

      const expected = sampleCount / 64;
      let chiSquare = 0;
      for (const count of bucketCounts) {
        assert.ok(count > 0, 'Every bucket should receive hashed items');
        chiSquare += ((count - expected) ** 2) / expected;
      }

      // For df = 63, critical value at p = 0.001 is ~103.4; uniform hash stays well below 105
      assert.ok(
        chiSquare < 105,
        `Expected uniform bucket chi-square < 105, got ${chiSquare.toFixed(2)}`
      );
    });

    it('exhibits balanced 0/1 bit distribution across 64-bit hashes', () => {
      const hll = new VirtualMuseum3dHyperLogLog();
      let setBits = 0;
      const samples = 500;

      for (let i = 0; i < samples; i++) {
        let h = hll.hash64(`gallery-telemetry-${i}`);
        while (h > 0n) {
          setBits += Number(h & 1n);
          h >>= 1n;
        }
      }

      const bitRatio = setBits / (samples * 64);
      assert.ok(
        bitRatio > 0.47 && bitRatio < 0.53,
        `Expected ~50% set bits in 64-bit hash, got ${(bitRatio * 100).toFixed(2)}%`
      );
    });
  });

  describe('Register Maximum Preservation', () => {
    it('preserves the maximum rho per bucket and never decreases on smaller rho', () => {
      const hll = new VirtualMuseum3dHyperLogLog(6);
      let sawLowerRhoIgnored = false;
      let sawHigherRhoApplied = false;

      // Track observed max per bucket independently and compare after each add
      const expectedMax = new Uint8Array(64);
      for (let i = 0; i < 600; i++) {
        const res = hll.add(`visitor-pass-${i}`);
        const prev = expectedMax[res.bucketIndex];

        if (prev > 0 && res.rho < prev) {
          assert.equal(res.updated, false);
          assert.equal(hll.registers[res.bucketIndex], prev);
          sawLowerRhoIgnored = true;
        }
        if (res.rho > prev) {
          assert.equal(res.updated, true);
          expectedMax[res.bucketIndex] = res.rho;
          assert.equal(hll.registers[res.bucketIndex], res.rho);
          if (prev > 0) sawHigherRhoApplied = true;
        }
      }

      assert.ok(sawLowerRhoIgnored, 'Expected lower-rho collisions to preserve existing max');
      assert.ok(sawHigherRhoApplied, 'Expected higher-rho collisions to raise bucket max');
      assert.deepEqual(hll.registers, expectedMax);
    });

    it('is invariant to duplicate insertions', () => {
      const hll = new VirtualMuseum3dHyperLogLog();
      for (let i = 0; i < 500; i++) {
        hll.add(`curated-relic-${i}`);
      }
      const snapshot = new Uint8Array(hll.registers);
      const beforeEstimate = hll.estimateCardinality();

      for (let round = 0; round < 3; round++) {
        for (let i = 0; i < 500; i++) {
          const res = hll.add(`curated-relic-${i}`);
          assert.equal(res.updated, false);
        }
      }

      assert.deepEqual(hll.registers, snapshot);
      assert.equal(hll.estimateCardinality(), beforeEstimate);
    });
  });

  describe('Known Stream Cardinality Accuracy (Within 5% Error Bounds)', () => {
    for (const exactCount of [500, 5000, 25000]) {
      it(`estimates ${exactCount.toLocaleString()} unique items within 5% relative error`, () => {
        const hll = new VirtualMuseum3dHyperLogLog();
        for (let i = 0; i < exactCount; i++) {
          hll.add(`exhibit-session-${i}`);
        }

        const estimated = hll.estimateCardinality();
        const relativeError = Math.abs(estimated - exactCount) / exactCount;
        assert.ok(
          relativeError <= 0.05,
          `Exact=${exactCount}, Estimated=${estimated}, RelError=${(relativeError * 100).toFixed(2)}% (> 5%)`
        );
      });
    }

    it('accurately estimates distinct cardinality under heavy stream duplication', () => {
      const hll = new VirtualMuseum3dHyperLogLog();
      const uniqueCount = 12000;
      const repeats = 4;

      for (let r = 0; r < repeats; r++) {
        for (let i = 0; i < uniqueCount; i++) {
          hll.add(`ticket-${i}`);
        }
      }

      assert.equal(hll.totalEvents, uniqueCount * repeats);
      const estimated = hll.estimateCardinality();
      const relativeError = Math.abs(estimated - uniqueCount) / uniqueCount;
      assert.ok(
        relativeError <= 0.05,
        `Exact=${uniqueCount}, Estimated=${estimated}, RelError=${(relativeError * 100).toFixed(2)}% (> 5%)`
      );
    });
  });

  describe('Register Merge Idempotency', () => {
    it('merges two sketches accurately and remains idempotent on repeated merges', () => {
      const wingA = new VirtualMuseum3dHyperLogLog();
      const wingB = new VirtualMuseum3dHyperLogLog();

      // Wing A: 0..5999, Wing B: 3000..11999 => Union = 12,000 unique elements
      for (let i = 0; i < 6000; i++) wingA.add(`guest-${i}`);
      for (let i = 3000; i < 12000; i++) wingB.add(`guest-${i}`);

      wingA.mergeRegisters(wingB);
      const afterFirstMerge = new Uint8Array(wingA.registers);
      const firstEstimate = wingA.estimateCardinality();

      const relativeError = Math.abs(firstEstimate - 12000) / 12000;
      assert.ok(
        relativeError <= 0.05,
        `Merged estimate=${firstEstimate} vs 12000, RelError=${(relativeError * 100).toFixed(2)}%`
      );

      // Idempotency: repeated merge with same sketch or self does not change registers or estimate
      wingA.mergeRegisters(wingB);
      wingA.mergeRegisters(wingB);
      wingA.mergeRegisters(wingA);

      assert.deepEqual(wingA.registers, afterFirstMerge);
      assert.equal(wingA.estimateCardinality(), firstEstimate);
    });

    it('is commutative across merge order', () => {
      const a1 = new VirtualMuseum3dHyperLogLog();
      const b1 = new VirtualMuseum3dHyperLogLog();
      const a2 = new VirtualMuseum3dHyperLogLog();
      const b2 = new VirtualMuseum3dHyperLogLog();

      for (let i = 0; i < 2000; i++) {
        a1.add(`node-a-${i}`);
        a2.add(`node-a-${i}`);
      }
      for (let i = 0; i < 2500; i++) {
        b1.add(`node-b-${i}`);
        b2.add(`node-b-${i}`);
      }

      a1.mergeRegisters(b1);
      b2.mergeRegisters(a2);

      assert.deepEqual(a1.registers, b2.registers);
      assert.equal(a1.estimateCardinality(), b2.estimateCardinality());
    });

    it('rejects invalid merge arguments and mismatched register lengths', () => {
      const hll12 = new VirtualMuseum3dHyperLogLog(12);
      const hll6 = new VirtualMuseum3dHyperLogLog(6);

      assert.throws(() => hll12.mergeRegisters(hll6), RangeError);
      assert.throws(() => hll12.mergeRegisters(null), TypeError);
      assert.throws(() => hll12.mergeRegisters({}), TypeError);
    });
  });
});
