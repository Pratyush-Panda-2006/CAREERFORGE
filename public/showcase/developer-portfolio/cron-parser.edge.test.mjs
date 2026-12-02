import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeveloperPortfolioCronParser } from './cron-parser.js';

test('Issue #3564 - parses weekday and month ranges and generates monotonic next dates', () => {
  const parser = new DeveloperPortfolioCronParser();
  const parsed = parser.parseExpression('15 8 * jan,jun mon-fri');
  assert.deepEqual(parsed.minute, [15]);
  assert.deepEqual(parsed.hour, [8]);
  assert.deepEqual(parsed.month, [1, 6]);
  assert.deepEqual(parsed.dayOfWeek, [1, 2, 3, 4, 5]);

  const start = new Date(2026, 0, 1, 0, 0);
  const runs = parser.getNextExecutionDates('15 8 * * mon-fri', 5, start);
  assert.equal(runs.length, 5);
  for (let i = 1; i < runs.length; i++) {
    assert.ok(runs[i].getTime() > runs[i - 1].getTime());
  }
});

test('Issue #3564 - throws on out-of-range cron fields', () => {
  const parser = new DeveloperPortfolioCronParser();
  assert.throws(() => parser.parseExpression('0 25 * * *'), Error);
  assert.throws(() => parser.parseExpression('0 0 32 * *'), Error);
});
