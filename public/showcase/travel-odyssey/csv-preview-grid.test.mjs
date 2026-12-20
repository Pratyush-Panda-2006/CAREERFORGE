import test from 'node:test';
import assert from 'node:assert/strict';
import { TravelOdysseyCsvParser } from './csv-preview-grid.js';

test('TravelOdysseyCsvParser detects delimiters and parses quoted commas', () => {
  const parser = new TravelOdysseyCsvParser();
  assert.equal(parser.detectDelimiter('a;b\n1;2'), ';');
  const res = parser.parseCsv('city,km,direct\n"Tokyo, JP",8290,true');
  assert.equal(res.rows[0][0], 'Tokyo, JP');
  assert.equal(res.rows[0][1], '8290');
});

test('TravelOdysseyCsvParser infers column types accurately', () => {
  const parser = new TravelOdysseyCsvParser();
  assert.deepEqual(
    parser.inferColumnTypes([['Paris', '8950', 'true', '2026-12-14']]),
    ['string', 'number', 'boolean', 'date']
  );
});
