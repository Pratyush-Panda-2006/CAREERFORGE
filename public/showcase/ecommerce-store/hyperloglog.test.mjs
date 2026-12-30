import test from 'node:test';
import assert from 'node:assert/strict';
import { EcommerceStoreHyperLogLog as HLL } from './hyperloglog.js';

test('leading zero count handles zero and word boundaries', () => {
  const hll = new HLL();
  assert.equal(hll.countLeadingZeros(0n), 64);
  assert.equal(hll.countLeadingZeros(1n), 63);
  assert.equal(hll.countLeadingZeros(1n << 63n), 0);
  assert.equal(hll.countLeadingZeros(1n << 32n), 31);
});

test('same item is idempotent and sketch preserves the maximum register rank', () => {
  const hll = new HLL();
  hll.add('visitor-1');
  const once = Array.from(hll.registers);
  for (let i = 0; i < 8; i++) hll.add('visitor-1');
  assert.deepEqual(Array.from(hll.registers), once);
  const index = once.findIndex(value => value > 0);
  assert.ok(index >= 0);
  assert.equal(once[index], Math.max(...once));
});

test('hash buckets distribute varied input across most registers', () => {
  const hll = new HLL();
  for (let i = 0; i < 5000; i++) hll.add('customer-' + i);
  const occupied = [...hll.registers].filter(value => value > 0).length;
  assert.ok(occupied >= 63, 'expected broad occupancy, got ' + occupied + '/64');
});

test('known cardinality is within five percent for a deterministic stream', () => {
  const hll = new HLL();
  for (let i = 0; i < 10000; i++) hll.add('sku-view-' + i);
  const error = Math.abs(hll.estimateCardinality() - 10000) / 10000;
  assert.ok(error <= 0.05, 'relative error was ' + (error * 100).toFixed(2) + '%');
});

test('merge is idempotent and retains register-wise maxima', () => {
  const left = new HLL();
  const right = new HLL();
  for (let i = 0; i < 3000; i++) left.add('left-' + i);
  for (let i = 1500; i < 4500; i++) right.add('right-' + i);
  const expected = left.registers.map((value, i) => Math.max(value, right.registers[i]));
  left.mergeRegisters(right);
  assert.deepEqual(left.registers, expected);
  const merged = Array.from(left.registers);
  left.mergeRegisters(right);
  assert.deepEqual(Array.from(left.registers), merged);
  assert.throws(() => left.mergeRegisters(new HLL(7)), TypeError);
});

test('validates precision and rejects impossible items', () => {
  assert.throws(() => new HLL(3), RangeError);
  assert.throws(() => new HLL(17), RangeError);
  const hll = new HLL();
  assert.throws(() => hll.add(undefined), TypeError);
});
