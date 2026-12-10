import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SaasLaunchpadTokenAnalyzer } from './token-counter.js';

test('Issue #3555 - tokenizes SaaS pricing & prompt copy losslessly with byte accuracy', () => {
  const analyzer = new SaasLaunchpadTokenAnalyzer();
  const text = 'Enterprise plan: $99/mo — includes 100k API calls ⚡';
  const tokens = analyzer.tokenize(text);
  assert.equal(tokens.join(''), text);
  assert.equal(analyzer.estimateTokens(text), tokens.length);
  assert.ok(analyzer.calculateByteSize(text) > text.length);
  assert.ok(analyzer.getWordCount(text) >= 6);
});
