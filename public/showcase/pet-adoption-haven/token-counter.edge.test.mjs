import test from 'node:test';
import assert from 'node:assert/strict';
import { PetAdoptionHavenTokenAnalyzer } from './token-counter.js';

test('Issue #3509 - UTF-8 byte size accurately reflects ASCII vs multi-byte characters', () => {
  const analyzer = new PetAdoptionHavenTokenAnalyzer();
  assert.equal(analyzer.calculateByteSize(''), 0);
  assert.equal(analyzer.calculateByteSize('Adopt a rescue dog'), 18);
  assert.equal(analyzer.calculateByteSize('🐶'), 4);
  assert.equal(analyzer.calculateByteSize('Café 🐾'), 10);
});

test('Issue #3509 - analyze returns consistent token, word, and byte telemetry', () => {
  const analyzer = new PetAdoptionHavenTokenAnalyzer();
  const sample = 'Golden Retriever (vaccinated, microchipped) ready for adoption!';
  const result = analyzer.analyze(sample);

  assert.equal(result.wordCount, analyzer.getWordCount(sample));
  assert.equal(result.byteSize, analyzer.calculateByteSize(sample));
  assert.ok(result.tokenCount > 0);
  assert.ok(result.byteSize >= sample.length);
});
