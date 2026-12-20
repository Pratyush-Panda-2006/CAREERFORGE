import test from 'node:test';
import assert from 'node:assert/strict';
import { PodcastAudioStreamCsvParser } from './csv-preview-grid.js';

test('PodcastAudioStreamCsvParser detects delimiters, handles RFC-4180 quotes, and infers types', () => {
  const parser = new PodcastAudioStreamCsvParser();
  assert.equal(parser.detectDelimiter('a;b;c\n1;2;3'), ';');
  assert.equal(parser.detectDelimiter('a\tb\tc\n1\t2\t3'), '\t');

  const raw = 'name,count,active,date\n"Band, A",120,true,2026-06-01\nBand B,45,false,2026-06-02';
  const parsed = parser.parseCsv(raw);
  assert.equal(parsed.delimiter, ',');
  assert.equal(parsed.rows[0][0], 'Band, A');
  assert.deepEqual(parser.inferColumnTypes(parsed.rows), ['string', 'number', 'boolean', 'date']);
});
