import test from 'node:test';
import assert from 'node:assert/strict';
import { FitnessCrossfitProKaratsubaEngine } from './karatsuba-bigint.js';

test('zero, negative, and asymmetric-length multiplication parity with BigInt', () => {
  const eng = new FitnessCrossfitProKaratsubaEngine();
  assert.equal(eng.multiplyKaratsuba('0', '987654321987654321'), '0');
  assert.equal(eng.multiplyKaratsuba('-12345678901234567890', '987654321'), String(-12345678901234567890n * 987654321n));
  assert.equal(eng.multiplyKaratsuba('-99999999999999999999', '-88888888888888888888'), String(99999999999999999999n * 88888888888888888888n));
});

test('200-digit multiplication matches native BigInt exactly', () => {
  const eng = new FitnessCrossfitProKaratsubaEngine();
  const a = '7'.repeat(200);
  const b = '9'.repeat(195) + '12345';
  assert.equal(eng.multiplyKaratsuba(a, b), String(BigInt(a) * BigInt(b)));
  assert.ok(eng.getMetrics().karatsubaCalls > 1);
});

test('addStrings and subStrings handle signs properly', () => {
  const eng = new FitnessCrossfitProKaratsubaEngine();
  assert.equal(eng.addStrings('1000', '-250'), '750');
  assert.equal(eng.subStrings('250', '1000'), '-750');
});
