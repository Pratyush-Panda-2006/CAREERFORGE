import test from 'node:test';
import assert from 'node:assert/strict';
import { EdtechAcademyJsonTree } from './json-tree-viewer.js';

test('EdtechAcademyJsonTree parses JSON, toggles nodes, filters keys, and resolves paths', () => {
  const tree = new EdtechAcademyJsonTree();
  const ok = tree.parseAndRender('{"stage":"Main","lineup":[{"artist":"Nova"}]}');
  assert.equal(ok.ok, true);

  assert.equal(tree.toggleNode('$.lineup'), false);
  assert.equal(tree.toggleNode('$.lineup'), true);

  const found = tree.filterKeys('artist');
  assert.deepEqual(found, ['$.lineup[0].artist']);
  assert.equal(tree.getJsonPath({ path: found[0] }), '$.lineup[0].artist');

  const bad = tree.parseAndRender('{invalid');
  assert.equal(bad.ok, false);
});
