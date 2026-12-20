import test from 'node:test';
import assert from 'node:assert/strict';
import { GamingEsportsHubJsonTree } from './json-tree-viewer.js';

test('GamingEsportsHubJsonTree parses valid JSON and reports syntax errors', () => {
  const tree = new GamingEsportsHubJsonTree();
  const ok = tree.parseAndRender('{"a":1,"nested":{"b":true}}');
  assert.equal(ok.valid, true);
  assert.equal(ok.data.nested.b, true);

  const bad = tree.parseAndRender('{invalid');
  assert.equal(bad.valid, false);
  assert.ok(bad.error);
});

test('GamingEsportsHubJsonTree toggles collapse state, filters keys, and resolves JSONPath', () => {
  const tree = new GamingEsportsHubJsonTree();
  tree.parseAndRender('{"team":{"mvp":"Vega","score":13}}');

  assert.equal(tree.toggleNode('$.team'), true);
  assert.equal(tree.toggleNode('$.team'), false);

  const hits = tree.filterKeys('mvp');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].path, '$.team.mvp');
  assert.equal(tree.getJsonPath({ dataset: { path: '$.team.mvp' } }), '$.team.mvp');
});
