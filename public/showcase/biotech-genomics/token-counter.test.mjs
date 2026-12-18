import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BiotechGenomicsTokenAnalyzer } from './token-counter.js';

const analyzer = new BiotechGenomicsTokenAnalyzer();

test('empty text counts as zero across all metrics', () => {
  assert.equal(analyzer.estimateTokens(''), 0);
  assert.equal(analyzer.getWordCount(''), 0);
  assert.equal(analyzer.getCharacterCount(''), 0);
  assert.equal(analyzer.calculateByteSize(''), 0);
  assert.deepEqual(analyzer.getTokenDensity(''), { charsPerToken: 0, bytesPerToken: 0 });
});

test('tokenizes text into reversible BPE-like chunks and measures UTF-8 bytes', () => {
  const sample = 'CRISPR-Cas9 sequencing run #12 🚀';
  assert.equal(analyzer.tokenize(sample).join(''), sample);
  assert.equal(analyzer.getCharacterCount('é🧬'), 2);
  assert.equal(analyzer.calculateByteSize('é🧬'), 6);
  assert.equal(analyzer.getWordCount('BRCA1 variant, 2 samples!'), 4);
});

test('computes character frequency, token density, and budget status', () => {
  assert.deepEqual(analyzer.getCharacterFrequency('Aa b a', 2), [['a', 3], ['b', 1]]);
  assert.equal(analyzer.getTokenDensity('Hello world').charsPerToken, 5.5);
  assert.equal(analyzer.getBudgetStatus('one two three four five', 10).level, 'ok');
  assert.equal(analyzer.getBudgetStatus('one two three four five', 6).level, 'near');
  assert.equal(analyzer.getBudgetStatus('one two three four five', 4).level, 'over');
});
