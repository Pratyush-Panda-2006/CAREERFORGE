import test from 'node:test';
import assert from 'node:assert/strict';
import { EdtechAcademyPasswordMeter } from './password-strength.js';

test('EdtechAcademyPasswordMeter computes entropy, detects weak patterns, estimates crack time', () => {
  const meter = new EdtechAcademyPasswordMeter();
  assert.equal(meter.computeEntropyBits(''), 0);
  assert.ok(meter.computeEntropyBits('Tr0ub4dor&3!xYz') > meter.computeEntropyBits('password'));

  const weak = meter.detectWeakPatterns('password');
  assert.ok(weak.length >= 1);
  assert.ok(meter.detectWeakPatterns('aaa1234').length >= 2);

  assert.equal(meter.estimateCrackTime(0), 'Instant');
  assert.equal(meter.estimateCrackTime(100), 'Centuries+');
});
