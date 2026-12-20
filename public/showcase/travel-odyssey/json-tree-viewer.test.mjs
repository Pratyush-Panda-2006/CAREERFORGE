import test from 'node:test';
import assert from 'node:assert/strict';
import { TravelOdysseyJsonTree } from './json-tree-viewer.js';

test('TravelOdysseyJsonTree parses valid JSON and reports syntax errors', () => {
  const tree = new TravelOdysseyJsonTree();
  assert.equal(tree.parseAndRender('{"flight":"NH-107"}').valid, true);
  assert.equal(tree.parseAndRender('{bad').valid, false);
});

test('TravelOdysseyJsonTree toggles collapse state, filters keys, and resolves JSONPath', () => {
  const tree = new TravelOdysseyJsonTree();
  tree.parseAndRender('{"trip":{"gate":"G92","car":7}}');
  assert.equal(tree.toggleNode('$.trip'), true);
  assert.equal(tree.toggleNode('$.trip'), false);
  const hits = tree.filterKeys('gate');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].path, '$.trip.gate');
});
