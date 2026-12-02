import test from 'node:test';
import assert from 'node:assert/strict';
import { VrMetaverseHubTokenAnalyzer } from './token-counter.js';

test('VrMetaverseHubTokenAnalyzer - estimateTokens accurately segments and counts tokens', () => {
  const analyzer = new VrMetaverseHubTokenAnalyzer();
  const res = analyzer.estimateTokens('Hello world! 123');

  assert.ok(res.count >= 4);
  assert.ok(res.tokens.length === res.count);
  assert.equal(analyzer.estimateTokens('').count, 0);
});

test('VrMetaverseHubTokenAnalyzer - getWordCount computes total word frequency', () => {
  const analyzer = new VrMetaverseHubTokenAnalyzer();
  assert.equal(analyzer.getWordCount('The quick brown fox jumps'), 5);
  assert.equal(analyzer.getWordCount('   '), 0);
  assert.throws(() => analyzer.getWordCount(123), TypeError);
});

test('VrMetaverseHubTokenAnalyzer - calculateByteSize computes utf-8 byte size', () => {
  const analyzer = new VrMetaverseHubTokenAnalyzer();
  assert.equal(analyzer.calculateByteSize('hello'), 5);
  assert.equal(analyzer.calculateByteSize('🚀'), 4);
  assert.throws(() => analyzer.calculateByteSize(null), TypeError);
});

test('vr-metaverse-hub spatial prompt tokenization & byte telemetry (#3440)', () => {
  const analyzer = new VrMetaverseHubTokenAnalyzer();
  const prompt = 'Render 60FPS volumetric portal in Neo-Tokyo VR plaza 🕶️';
  const tokenInfo = analyzer.estimateTokens(prompt);

  assert.ok(tokenInfo.count >= 10);
  assert.equal(analyzer.getWordCount(prompt), 9);
  assert.ok(analyzer.calculateByteSize(prompt) > prompt.length);
});

