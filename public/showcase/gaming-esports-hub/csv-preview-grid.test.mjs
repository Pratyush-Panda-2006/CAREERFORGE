import test from 'node:test';
import assert from 'node:assert/strict';
import { GamingEsportsHubCsvParser } from './csv-preview-grid.js';

test('GamingEsportsHubCsvParser detects delimiters and parses quoted commas', () => {
  const parser = new GamingEsportsHubCsvParser();
  assert.equal(parser.detectDelimiter('a;b;c\n1;2;3'), ';');
  assert.equal(parser.detectDelimiter('a\tb\tc\n1\t2\t3'), '\t');

  const csv = 'name,score,active\n"Doe, Jane",42,true\n"Alex ""Pro""",99,false';
  const res = parser.parseCsv(csv);
  assert.deepEqual(res.headers, ['name', 'score', 'active']);
  assert.equal(res.rows[0][0], 'Doe, Jane');
  assert.equal(res.rows[1][0], 'Alex "Pro"');
});

test('GamingEsportsHubCsvParser infers column types accurately', () => {
  const parser = new GamingEsportsHubCsvParser();
  const types = parser.inferColumnTypes([
    ['Vega', '100', 'true', '2026-12-01'],
    ['Pulse', '250', 'false', '2026-12-02'],
  ]);
  assert.deepEqual(types, ['string', 'number', 'boolean', 'date']);
});
