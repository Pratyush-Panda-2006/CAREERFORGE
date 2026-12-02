import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EcommerceStoreTokenAnalyzer } from './token-counter.js';

const analyzer = new EcommerceStoreTokenAnalyzer();

test('empty text counts as nothing', () => {
  assert.equal(analyzer.estimateTokens(''), 0);
  assert.equal(analyzer.getWordCount(''), 0);
  assert.equal(analyzer.calculateByteSize(''), 0);
});

test('keeps leading spaces and splits punctuation and long numbers', () => {
  assert.deepEqual(analyzer.tokenize('Order 48213 has shipped.'), ['Order', ' 482', '13', ' has', ' shipped', '.']);
});

test('splits long words into chunks', () => {
  assert.deepEqual(analyzer.tokenize('a waterproof'), ['a', ' wate', 'rpro', 'of']);
});

test('tokens always rebuild the original text', () => {
  for (const text of ['  two  spaces\n\nand lines ', "it's 3.14 — ok?", 'こんにちは世界 🚀', 'naïve café']) {
    assert.equal(analyzer.tokenize(text).join(''), text);
  }
});

test('counts characters, words and UTF-8 bytes', () => {
  assert.equal(analyzer.getCharacterCount('é🚀'), 2);
  assert.equal(analyzer.calculateByteSize('é🚀'), 6);
  assert.equal(analyzer.getWordCount('men\'s slip-on shoes, 2 pairs left!'), 6);
});

test('ranks character frequency ignoring case and whitespace', () => {
  assert.deepEqual(analyzer.getCharacterFrequency('Aa b a', 2), [['a', 3], ['b', 1]]);
});

test('ecommerce-store product listing tokenization & byte telemetry (#3530)', () => {
  const listing = 'Wireless Noise-Cancelling Headphones 2026 \u{1F3A7}';
  const tokens = analyzer.estimateTokens(listing);

  assert.ok(tokens >= 6);
  assert.equal(analyzer.getWordCount(listing), 4);
  assert.ok(analyzer.calculateByteSize(listing) > listing.length);
});
