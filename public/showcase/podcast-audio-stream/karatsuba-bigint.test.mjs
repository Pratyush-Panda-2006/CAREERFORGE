import test from 'node:test';
import assert from 'node:assert/strict';
import { PodcastAudioStreamKaratsubaEngine } from './karatsuba-bigint.js';

test('PodcastAudioStreamKaratsubaEngine matches native BigInt for zero, negative, and large integers', () => {
  const e = new PodcastAudioStreamKaratsubaEngine();
  assert.equal(e.multiplyKaratsuba('0', '999999999999'), '0');
  assert.equal(e.multiplyKaratsuba('-12345678901234567890', '9876543210987654321'), (BigInt('-12345678901234567890') * BigInt('9876543210987654321')).toString());
  const a = '31415926535897932384626433832795028841971693993751';
  const b = '27182818284590452353602874713526624977572470936999';
  assert.equal(e.multiplyKaratsuba(a, b), (BigInt(a) * BigInt(b)).toString());
  assert.ok(e.getMetrics().calls > 0);
});
