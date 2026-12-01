import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PodcastAudioStreamTokenAnalyzer } from './token-counter.js';

const analyzer = new PodcastAudioStreamTokenAnalyzer();

test('empty text counts as nothing', () => {
  assert.equal(analyzer.estimateTokens(''), 0);
  assert.equal(analyzer.getWordCount(''), 0);
  assert.equal(analyzer.calculateByteSize(''), 0);
});

test('keeps leading spaces and splits punctuation and long numbers', () => {
  assert.deepEqual(analyzer.tokenize('Episode 27 airs at 07:00.'), ['Episode', ' 27', ' airs', ' at', ' 07', ':', '00', '.']);
});

test('splits long words into chunks', () => {
  assert.deepEqual(analyzer.tokenize('a transcription'), ['a', ' tran', 'scri', 'ptio', 'n']);
});

test('tokens always rebuild the original text', () => {
  for (const text of ['  two  spaces\n\nand lines ', "it's 3.14 — ok?", 'こんにちは世界 🚀', 'naïve café']) {
    assert.equal(analyzer.tokenize(text).join(''), text);
  }
});

test('counts characters, words and UTF-8 bytes', () => {
  assert.equal(analyzer.getCharacterCount('é🚀'), 2);
  assert.equal(analyzer.calculateByteSize('é🚀'), 6);
  assert.equal(analyzer.getWordCount('host\'s behind-the-scenes cut, 2 clips ready!'), 6);
});

test('ranks character frequency ignoring case and whitespace', () => {
  assert.deepEqual(analyzer.getCharacterFrequency('Aa b a', 2), [['a', 3], ['b', 1]]);
});

test('computes token density and budget status thresholds', () => {
  assert.deepEqual(analyzer.getTokenDensity(''), { charsPerToken: 0, bytesPerToken: 0 });
  const density = analyzer.getTokenDensity('Hello world');
  assert.equal(density.charsPerToken, 5.5);
  assert.equal(analyzer.getBudgetStatus('one two three four five', 10).level, 'ok');
  assert.equal(analyzer.getBudgetStatus('one two three four five', 6).level, 'near');
  assert.equal(analyzer.getBudgetStatus('one two three four five', 4).level, 'over');
});
