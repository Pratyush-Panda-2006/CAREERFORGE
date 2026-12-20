import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthVitalityCsvParser } from './csv-preview-grid.js';

test('HealthVitalityCsvParser detects delimiters and parses quoted commas', () => {
  const parser = new HealthVitalityCsvParser();
  assert.equal(parser.detectDelimiter('a;b\n1;2'), ';');
  const res = parser.parseCsv('patient,hr,alert\n"Doe, John",74,false');
  assert.equal(res.rows[0][0], 'Doe, John');
  assert.equal(res.rows[0][1], '74');
});

test('HealthVitalityCsvParser infers column types accurately', () => {
  const parser = new HealthVitalityCsvParser();
  assert.deepEqual(
    parser.inferColumnTypes([['John', '74', 'false', '2026-12-01']]),
    ['string', 'number', 'boolean', 'date']
  );
});
