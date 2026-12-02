import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DocsPortalTokenAnalyzer } from './token-counter.js';

test('Issue #3570 - lossless tokenization and accurate UTF-8 byte counting for docs snippets', () => {
  const analyzer = new DocsPortalTokenAnalyzer();
  const samples = [
    'GET /v1/users?limit=25',
    'Auth header: Bearer tok_1234567890',
    'Unicode café 🚀 docs'
  ];
  for (const s of samples) {
    const tokens = analyzer.tokenize(s);
    assert.equal(tokens.join(''), s);
    assert.equal(analyzer.estimateTokens(s), tokens.length);
    assert.ok(analyzer.calculateByteSize(s) >= s.length);
  }
  assert.equal(analyzer.calculateByteSize('🚀'), 4);
});
