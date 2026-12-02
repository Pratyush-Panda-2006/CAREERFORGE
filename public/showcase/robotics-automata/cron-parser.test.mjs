import test from 'node:test';
import assert from 'node:assert/strict';
import { RoboticsAutomataCronParser } from './cron-parser.js';

test('RoboticsAutomataCronParser - parseExpression parses standard 5-field cron syntax', () => {
  const parser = new RoboticsAutomataCronParser();
  const parsed = parser.parseExpression('*/15 0-2 * * 1-5');

  assert.deepEqual(parsed.minutes, [0, 15, 30, 45]);
  assert.deepEqual(parsed.hours, [0, 1, 2]);
  assert.equal(parsed.daysOfMonth.length, 31);
  assert.equal(parsed.months.length, 12);
  assert.deepEqual(parsed.daysOfWeek, [1, 2, 3, 4, 5]);
});

test('RoboticsAutomataCronParser - parseExpression throws on invalid input', () => {
  const parser = new RoboticsAutomataCronParser();
  assert.throws(() => parser.parseExpression('0 6 * *'), /Expected exactly 5 cron fields/);
  assert.throws(() => parser.parseExpression('65 * * * *'), /Value 65 out of range/);
  assert.throws(() => parser.parseExpression(12345), TypeError);
});

test('RoboticsAutomataCronParser - toHumanReadable generates readable translations', () => {
  const parser = new RoboticsAutomataCronParser();
  assert.equal(parser.toHumanReadable('* * * * *'), 'Every minute of every day');
  assert.equal(parser.toHumanReadable('0 * * * *'), 'Every hour, at minute 0');
  assert.equal(parser.toHumanReadable('*/15 * * * *'), 'Every 15 minutes');
  assert.equal(parser.toHumanReadable('0 6 * * *'), 'At 06:00 every day');
});

test('RoboticsAutomataCronParser - getNextExecutionDates accurately forecasts upcoming runs', () => {
  const parser = new RoboticsAutomataCronParser();
  const from = new Date(2026, 0, 1, 12, 0, 0);
  const runs = parser.getNextExecutionDates('0 * * * *', 3, from);

  assert.equal(runs.length, 3);
  assert.equal(runs[0].getMinutes(), 0);
  assert.equal(runs[0].getHours(), 13);
  assert.equal(runs[1].getHours(), 14);
  assert.equal(runs[2].getHours(), 15);
});

test('robotics-automata actuator calibration schedule parsing & next-run forecasting (#3454)', () => {
  const parser = new RoboticsAutomataCronParser();
  const expr = '0 */4 * * 1-5';
  const parsed = parser.parseExpression(expr);

  assert.deepEqual(parsed.minutes, [0]);
  assert.deepEqual(parsed.hours, [0, 4, 8, 12, 16, 20]);
  assert.deepEqual(parsed.daysOfWeek, [1, 2, 3, 4, 5]);

  const human = parser.toHumanReadable(expr);
  assert.equal(typeof human, 'string');
  assert.ok(human.length > 0);

  const from = new Date(2026, 0, 1, 7, 0, 0);
  const runs = parser.getNextExecutionDates(expr, 2, from);
  assert.equal(runs.length, 2);
  assert.equal(runs[0].getMinutes(), 0);
  assert.equal(runs[0].getHours(), 8);
});
