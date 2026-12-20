import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthVitalityJsonTree } from './json-tree-viewer.js';

test('HealthVitalityJsonTree parses valid JSON and reports syntax errors', () => {
  const tree = new HealthVitalityJsonTree();
  assert.equal(tree.parseAndRender('{"heartRate":72}').valid, true);
  assert.equal(tree.parseAndRender('{bad').valid, false);
});

test('HealthVitalityJsonTree toggles collapse state, filters keys, and resolves JSONPath', () => {
  const tree = new HealthVitalityJsonTree();
  tree.parseAndRender('{"vitals":{"spo2":98}}');
  assert.equal(tree.toggleNode('$.vitals'), true);
  assert.equal(tree.toggleNode('$.vitals'), false);
  const hits = tree.filterKeys('spo2');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].path, '$.vitals.spo2');
});
