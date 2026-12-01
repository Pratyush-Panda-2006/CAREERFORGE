import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AiVoiceStudioTokenAnalyzer } from './token-counter.js';

const analyzer = new AiVoiceStudioTokenAnalyzer();

test('empty text counts as nothing', () => {
  assert.equal(analyzer.estimateTokens(''), 0);
  assert.equal(analyzer.getWordCount(''), 0);
  assert.equal(analyzer.calculateByteSize(''), 0);
});

test('keeps leading spaces and splits punctuation and long numbers', () => {
  assert.deepEqual(analyzer.tokenize('Take 14 is the keeper.'), ['Take', ' 14', ' is', ' the', ' keeper', '.']);
});

test('splits long words into chunks', () => {
  assert.deepEqual(analyzer.tokenize('a pronunciation'), ['a', ' pron', 'unci', 'atio', 'n']);
});

test('tokens always rebuild the original text', () => {
  for (const text of ['  two  spaces\n\nand lines ', "it's 3.14 — ok?", 'こんにちは世界 🚀', 'naïve café']) {
    assert.equal(analyzer.tokenize(text).join(''), text);
  }
});

test('counts characters, words and UTF-8 bytes', () => {
  assert.equal(analyzer.getCharacterCount('é🚀'), 2);
  assert.equal(analyzer.calculateByteSize('é🚀'), 6);
  assert.equal(analyzer.getWordCount('narrator\'s warm-up line, 2 takes saved!'), 6);
});

test('ranks character frequency ignoring case and whitespace', () => {
  assert.deepEqual(analyzer.getCharacterFrequency('Aa b a', 2), [['a', 3], ['b', 1]]);
});

test('computes token density and budget status thresholds', () => {
  assert.deepEqual(analyzer.getTokenDensity(''), { charsPerToken: 0, bytesPerToken: 0 });
  const density = analyzer.getTokenDensity('Welcome back');
  assert.equal(density.charsPerToken, 6);
  assert.equal(analyzer.getBudgetStatus('one two three four five', 10).level, 'ok');
  assert.equal(analyzer.getBudgetStatus('one two three four five', 6).level, 'near');
  assert.equal(analyzer.getBudgetStatus('one two three four five', 4).level, 'over');
});
