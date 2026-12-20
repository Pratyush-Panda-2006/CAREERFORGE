import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgencyStudioTokenAnalyzer } from './token-counter.js';

const analyzer = new AgencyStudioTokenAnalyzer();

test('empty text counts as nothing', () => {
  assert.equal(analyzer.estimateTokens(''), 0);
  assert.equal(analyzer.getWordCount(''), 0);
  assert.equal(analyzer.calculateByteSize(''), 0);
});

test('keeps leading spaces and splits punctuation and long numbers', () => {
  assert.deepEqual(analyzer.tokenize('Draft 12 is approved.'), ['Draft', ' 12', ' is', ' appr', 'oved', '.']);
});

test('splits long words into chunks', () => {
  assert.deepEqual(analyzer.tokenize('a storyboard'), ['a', ' stor', 'yboa', 'rd']);
});

test('tokens always rebuild the original text', () => {
  for (const text of ['  two  spaces\n\nand lines ', "it's 3.14 — ok?", 'こんにちは世界 🚀', 'naïve café']) {
    assert.equal(analyzer.tokenize(text).join(''), text);
  }
});

test('counts characters, words and UTF-8 bytes', () => {
  assert.equal(analyzer.getCharacterCount('é🚀'), 2);
  assert.equal(analyzer.calculateByteSize('é🚀'), 6);
  assert.equal(analyzer.getWordCount('client\'s on-brand deck, 2 rounds done!'), 6);
});

test('ranks character frequency ignoring case and whitespace', () => {
  assert.deepEqual(analyzer.getCharacterFrequency('Aa b a', 2), [['a', 3], ['b', 1]]);
});

test('agency-studio creative brief tokenization & byte telemetry (#3540)', () => {
  const brief = 'Launch global rebrand campaign Q3 \u{1F680}';
  const tokens = analyzer.estimateTokens(brief);

  assert.ok(tokens >= 6);
  assert.equal(analyzer.getWordCount(brief), 5);
  assert.ok(analyzer.calculateByteSize(brief) > brief.length);
});
