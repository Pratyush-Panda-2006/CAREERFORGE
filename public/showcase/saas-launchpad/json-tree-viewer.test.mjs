import test from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadJsonTree, buildPath, countNodes, typeOf, SAMPLES } from './json-tree-viewer.js';

const FIXTURE = JSON.stringify({
  subId: 'sub_1',
  workspace: { name: 'acme-labs', members: [{ role: 'admin' }, { role: 'viewer' }] },
  invoices: [{ number: 'INV-1', labels: ['beta', 'priority'] }, { number: 'INV-2', labels: [] }],
  'billing note': "it's \\ fine",
  empty: {},
  nothing: null,
});

const fresh = (json = FIXTURE) => {
  const t = new SaasLaunchpadJsonTree();
  const r = t.parseAndRender(json);
  assert.equal(r.ok, true);
  return t;
};
const paths = (t) => t.getVisibleRows().map((r) => r.path);

test('buildPath handles root, keys, indexes and awkward keys', () => {
  assert.equal(buildPath([]), '$');
  assert.equal(buildPath(['invoices', 0, 'number']), '$.invoices[0].number');
  assert.equal(buildPath(['billing note']), "$['billing note']");
  assert.equal(buildPath(['a', 1, 2]), '$.a[1][2]');
  assert.equal(buildPath(["it's"]), "$['it\\'s']");
  assert.equal(buildPath(['back\\slash']), "$['back\\\\slash']");
  assert.equal(buildPath(['9lives']), "$['9lives']");
  assert.equal(buildPath(['$ref', '_x']), '$.$ref._x');
});

test('typeOf distinguishes null, array and primitives', () => {
  assert.equal(typeOf(null), 'null');
  assert.equal(typeOf([]), 'array');
  assert.equal(typeOf({}), 'object');
  assert.equal(typeOf('s'), 'string');
  assert.equal(typeOf(1), 'number');
  assert.equal(typeOf(false), 'boolean');
});

test('countNodes counts containers and primitives', () => {
  assert.equal(countNodes(1), 1);
  assert.equal(countNodes({}), 1);
  assert.equal(countNodes([1, [2, 3]]), 5);
  assert.equal(countNodes(JSON.parse(FIXTURE)), 21);
});

test('parseAndRender reports success with node count', () => {
  const t = new SaasLaunchpadJsonTree();
  const r = t.parseAndRender(FIXTURE);
  assert.equal(r.ok, true);
  assert.equal(r.error, null);
  assert.equal(r.nodeCount, 21);
  assert.equal(t.getVisibleRows()[0].path, '$');
});

test('parseAndRender accepts primitives and empty containers at the root', () => {
  for (const [src, type] of [['42', 'number'], ['"hi"', 'string'], ['null', 'null'], ['true', 'boolean'], ['[]', 'array'], ['{}', 'object']]) {
    const t = new SaasLaunchpadJsonTree();
    assert.equal(t.parseAndRender(src).ok, true, src);
    const rows = t.getVisibleRows();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].type, type);
    assert.equal(rows[0].expanded, false);
  }
});

test('invalid JSON returns an error and keeps the previous tree', () => {
  const t = fresh('{"a":1}');
  const bad = t.parseAndRender('{"a":');
  assert.equal(bad.ok, false);
  assert.ok(bad.error.length > 0);
  assert.equal(t.error, bad.error);
  assert.deepEqual(paths(t), ['$', '$.a']);
  assert.equal(t.parseAndRender('{"a":2}').ok, true);
  assert.equal(t.error, null);
});

test('empty string and undefined are rejected', () => {
  const t = new SaasLaunchpadJsonTree();
  assert.equal(t.parseAndRender('').ok, false);
  assert.equal(t.parseAndRender(undefined).ok, false);
  assert.deepEqual(t.getVisibleRows(), []);
});

test('an already parsed value is accepted', () => {
  const t = new SaasLaunchpadJsonTree();
  assert.equal(t.parseAndRender({ a: [1] }).ok, true);
  assert.deepEqual(paths(t), ['$', '$.a', '$.a[0]']);
});

test('rows come in document order with depth and type', () => {
  const t = fresh();
  const rows = t.getVisibleRows();
  assert.deepEqual(rows.slice(0, 4).map((r) => r.path), ['$', '$.subId', '$.workspace', '$.workspace.name']);
  const number = rows.find((r) => r.path === '$.invoices[0].number');
  assert.equal(number.depth, 3);
  assert.equal(number.type, 'string');
  assert.equal(number.preview, '"INV-1"');
  assert.equal(rows.find((r) => r.path === '$.nothing').preview, 'null');
  assert.equal(rows.find((r) => r.path === '$.empty').preview, '{}');
  assert.equal(rows.find((r) => r.path === '$.invoices').preview, 'Array(2)');
});

test('toggleNode collapses and re-expands, returning the new state', () => {
  const t = fresh();
  assert.equal(t.toggleNode('$.workspace'), false);
  assert.ok(!paths(t).includes('$.workspace.name'));
  assert.ok(paths(t).includes('$.invoices'));
  assert.equal(t.getVisibleRows().find((r) => r.path === '$.workspace').expanded, false);
  assert.equal(t.toggleNode('$.workspace'), true);
  assert.ok(paths(t).includes('$.workspace.members[1].role'));
});

test('collapsing a node hides only its own subtree, not siblings with a similar prefix', () => {
  const t = fresh('{"item":{"a":1},"invoices":{"b":2}}');
  t.toggleNode('$.item');
  assert.deepEqual(paths(t), ['$', '$.item', '$.invoices', '$.invoices.b']);
});

test('toggleNode ignores leaves, empty containers and unknown paths', () => {
  const t = fresh();
  const before = paths(t);
  assert.equal(t.toggleNode('$.subId'), false);
  assert.equal(t.toggleNode('$.empty'), false);
  assert.equal(t.toggleNode('$.nope'), false);
  assert.deepEqual(paths(t), before);
});

test('collapseAll folds every branch below the root, expandAll restores', () => {
  const t = fresh();
  const full = paths(t);
  t.collapseAll();
  assert.deepEqual(paths(t), ['$', '$.subId', '$.workspace', '$.invoices', "$['billing note']", '$.empty', '$.nothing']);
  t.expandAll();
  assert.deepEqual(paths(t), full);
});

test('collapseAll then toggling one branch opens just that branch', () => {
  const t = fresh();
  t.collapseAll();
  t.toggleNode('$.workspace');
  assert.deepEqual(paths(t).filter((p) => p.startsWith('$.workspace')), ['$.workspace', '$.workspace.name', '$.workspace.members']);
});

test('filterKeys returns matching paths case-insensitively', () => {
  const t = fresh();
  assert.deepEqual(t.filterKeys('NUMBER'), ['$.invoices[0].number', '$.invoices[1].number']);
  assert.deepEqual(t.filterKeys('role'), ['$.workspace.members[0].role', '$.workspace.members[1].role']);
  assert.deepEqual(t.filterKeys('billing note'), ["$['billing note']"]);
});

test('filterKeys matches array indexes and trims whitespace', () => {
  const t = fresh();
  assert.deepEqual(t.filterKeys('  labels '), ['$.invoices[0].labels', '$.invoices[1].labels']);
  assert.ok(t.filterKeys('1').includes('$.invoices[1]'));
});

test('filter view shows matches with their ancestors only', () => {
  const t = fresh();
  t.filterKeys('role');
  assert.deepEqual(paths(t), ['$', '$.workspace', '$.workspace.members', '$.workspace.members[0]', '$.workspace.members[0].role', '$.workspace.members[1]', '$.workspace.members[1].role']);
  const role = t.getVisibleRows().filter((r) => r.match).map((r) => r.path);
  assert.equal(role.length, 2);
});

test('filter forces ancestors of a match open even when collapsed', () => {
  const t = fresh();
  t.collapseAll();
  t.filterKeys('number');
  assert.ok(paths(t).includes('$.invoices[0].number'));
  assert.equal(t.getVisibleRows().find((r) => r.path === '$.invoices').expanded, true);
  t.filterKeys('');
  assert.ok(!paths(t).includes('$.invoices[0].number'));
});

test('a matched container shows its subtree unless it is collapsed', () => {
  const t = fresh();
  t.filterKeys('workspace');
  assert.ok(paths(t).includes('$.workspace.name'));
  t.toggleNode('$.workspace');
  assert.ok(!paths(t).includes('$.workspace.name'));
});

test('empty and no-match queries', () => {
  const t = fresh();
  const all = paths(t);
  assert.deepEqual(t.filterKeys(''), []);
  assert.deepEqual(paths(t), all);
  assert.deepEqual(t.filterKeys('zzz-none'), []);
  assert.deepEqual(paths(t), []);
  assert.deepEqual(t.filterKeys(null), []);
  assert.deepEqual(paths(t), all);
});

test('the root is never reported as a match', () => {
  const t = fresh();
  assert.deepEqual(t.filterKeys('$'), []);
});

test('getJsonPath accepts segments, rows, path objects and strings', () => {
  const t = fresh();
  assert.equal(t.getJsonPath(['invoices', 1, 'number']), '$.invoices[1].number');
  assert.equal(t.getJsonPath({ segments: ['billing note'] }), "$['billing note']");
  assert.equal(t.getJsonPath({ path: '$.a.b' }), '$.a.b');
  assert.equal(t.getJsonPath('$.x'), '$.x');
  assert.equal(t.getJsonPath(t.getVisibleRows().find((r) => r.path === '$.invoices[1].labels')), '$.invoices[1].labels');
  assert.equal(t.getJsonPath(null), '$');
  assert.equal(t.getJsonPath([]), '$');
  assert.equal(t.getJsonPath({}), '$');
});

test('every emitted path resolves back to its value', () => {
  const data = JSON.parse(FIXTURE);
  const t = fresh();
  const resolve = (segs) => segs.reduce((v, s) => v[s], data);
  for (const row of t.getVisibleRows()) {
    assert.doesNotThrow(() => resolve(row.segments), row.path);
    assert.equal(t.getJsonPath(row), row.path);
  }
});

test('keys with dots, quotes and brackets stay unambiguous', () => {
  const t = fresh('{"a.b":{"c":1},"a":{"b":{"c":2}},"x[0]":1}');
  const p = paths(t);
  assert.ok(p.includes("$['a.b'].c"));
  assert.ok(p.includes('$.a.b.c'));
  assert.ok(p.includes("$['x[0]']"));
  assert.equal(new Set(p).size, p.length);
});

test('select only accepts existing paths', () => {
  const t = fresh();
  assert.equal(t.select('$.invoices[0].number'), '$.invoices[0].number');
  assert.equal(t.select('$.missing'), '$.invoices[0].number');
  assert.equal(t.getVisibleRows().find((r) => r.selected).path, '$.invoices[0].number');
});

test('rendering resets collapsed state and selection', () => {
  const t = fresh();
  t.toggleNode('$.workspace');
  t.select('$.subId');
  t.parseAndRender(FIXTURE);
  assert.ok(paths(t).includes('$.workspace.name'));
  assert.equal(t.selected, '$');
});

test('onChange fires on render, toggle, filter and select', () => {
  let n = 0;
  const t = new SaasLaunchpadJsonTree(null, { onChange: () => { n += 1; } });
  t.parseAndRender(FIXTURE);
  t.toggleNode('$.workspace');
  t.filterKeys('number');
  t.select('$.subId');
  assert.ok(n >= 4);
});

test('output is deterministic', () => {
  const a = fresh();
  const b = fresh();
  assert.deepEqual(a.getVisibleRows(), b.getVisibleRows());
  assert.deepEqual(a.filterKeys('number'), b.filterKeys('number'));
});

test('__proto__ keys from JSON stay as plain data', () => {
  const t = fresh('{"__proto__":{"x":1},"y":2}');
  assert.ok(paths(t).includes('$.__proto__.x'));
  assert.equal(({}).x, undefined);
});

test('deeply nested input renders without error', () => {
  let s = '1';
  for (let i = 0; i < 300; i++) s = `{"k":${s}}`;
  const t = fresh(s);
  assert.equal(t.getVisibleRows().length, 302 - 1);
});

test('bundled samples all parse and contain nested data', () => {
  for (const [id, sample] of Object.entries(SAMPLES)) {
    const t = new SaasLaunchpadJsonTree();
    const r = t.parseAndRender(JSON.stringify(sample.json));
    assert.equal(r.ok, true, id);
    assert.ok(r.nodeCount > 15, id);
  }
});

test('subscription sample yields stable invoice paths and bracket keys', () => {
  const t = new SaasLaunchpadJsonTree();
  t.parseAndRender(JSON.stringify(SAMPLES.subscription.json));
  assert.deepEqual(t.filterKeys('number'), ['$.invoices[0].number', '$.invoices[1].number']);
  t.filterKeys('');
  assert.ok(paths(t).includes("$['billing contact']"));
  assert.ok(paths(t).includes("$['billing contact'].email"));
});

test('webhook sample: collapsing data hides projects, search reopens them', () => {
  const t = new SaasLaunchpadJsonTree();
  t.parseAndRender(JSON.stringify(SAMPLES.webhook.json));
  t.toggleNode('$.data');
  assert.ok(!paths(t).includes('$.data.projects[1].throttled'));
  t.filterKeys('throttled');
  assert.deepEqual(t.getMatches(), ['$.data.projects[0].throttled', '$.data.projects[1].throttled']);
  assert.ok(paths(t).includes('$.data.projects[1].throttled'));
});

test('flag sample keeps the spaced key addressable and null stays a leaf', () => {
  const t = new SaasLaunchpadJsonTree();
  t.parseAndRender(JSON.stringify(SAMPLES.config.json));
  assert.deepEqual(t.filterKeys('assistant'), ["$.flags['ai assistant']"]);
  t.filterKeys('');
  const skipped = t.getVisibleRows().find((r) => r.path === '$.onboarding.skippedAt');
  assert.equal(skipped.type, 'null');
  assert.equal(skipped.isContainer, false);
});
