import test from 'node:test';
import assert from 'node:assert/strict';
import { BiotechGenomicsCronParser, escapeHtml } from './cron-parser.js';

test('escapeHtml encodes special HTML characters safely', () => {
    assert.equal(
        escapeHtml(`<img src=x onerror="alert('xss')" &>`),
        '&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot; &amp;&gt;'
    );
});

test('parseExpression handles steps, ranges, aliases, and weekday 7 normalization', () => {
    const parser = new BiotechGenomicsCronParser();
    const parsed = parser.parseExpression('*/15 9-17 1,15 jan,jun mon-fri');

    assert.deepEqual(parsed.minute.values, [0, 15, 30, 45]);
    assert.deepEqual(parsed.hour.values, [9, 10, 11, 12, 13, 14, 15, 16, 17]);
    assert.deepEqual(parsed.dayOfMonth.values, [1, 15]);
    assert.deepEqual(parsed.month.values, [1, 6]);
    assert.deepEqual(parsed.dayOfWeek.values, [1, 2, 3, 4, 5]);

    const sundaySeven = parser.parseExpression('0 0 * * 7');
    assert.deepEqual(sundaySeven.dayOfWeek.values, [0]);
});

test('parseExpression rejects malformed field counts and out-of-range values', () => {
    const parser = new BiotechGenomicsCronParser();
    assert.throws(() => parser.parseExpression('* * *'), /Expected 5 cron fields/);
    assert.throws(() => parser.parseExpression('60 * * * *'), RangeError);
    assert.throws(() => parser.parseExpression('0 10-5 * * *'), /Range start > end/);
});

test('toHumanReadable generates clear natural language explanations', () => {
    const parser = new BiotechGenomicsCronParser();
    assert.equal(parser.toHumanReadable('*/15 * * * *'), 'Every 15 minutes.');
    assert.equal(
        parser.toHumanReadable('0 2 * * 1-5'),
        'At 02:00 on Monday, Tuesday, Wednesday, Thursday, Friday.'
    );
});

test('getNextExecutionDates returns chronological future timestamps matching the cron spec', () => {
    const parser = new BiotechGenomicsCronParser();
    const from = new Date(2026, 0, 1, 0, 0, 0, 0);
    const runs = parser.getNextExecutionDates('*/30 * * * *', 3, from);

    assert.equal(runs.length, 3);
    assert.equal(runs[0].getMinutes(), 30);
    assert.equal(runs[1].getHours(), 1);
    assert.equal(runs[1].getMinutes(), 0);
    assert.equal(runs[2].getHours(), 1);
    assert.equal(runs[2].getMinutes(), 30);
});
