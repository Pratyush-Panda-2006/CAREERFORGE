import test from 'node:test';
import assert from 'node:assert/strict';
import { CybersecuritySentinelJsonTree, buildPath, countNodes, typeOf, SAMPLES } from './json-tree-viewer.js';

const ALERT = JSON.stringify({
  alertId: 'SEN-1',
  source: { host: 'web-gw-01', interfaces: [{ ip: '10.0.0.5' }, { ip: '10.0.1.5' }] },
  events: [{ rule: 'R1', tags: ['ssh', 'bruteforce'] }, { rule: 'R2', tags: [] }],
  'raw payload': "it's \\ fine",
  empty: {},
  nothing: null,
});

const fresh = (json = ALERT) => {
  const t = new CybersecuritySentinelJsonTree();
  const r = t.parseAndRender(json);
  assert.equal(r.ok, true);
  return t;
};
const paths = (t) => t.getVisibleRows().map((r) => r.path);

test('buildPath handles root, keys, indexes and awkward keys', () => {
  assert.equal(buildPath([]), '$');
  assert.equal(buildPath(['events', 0, 'rule']), '$.events[0].rule');
  assert.equal(buildPath(['raw payload']), "$['raw payload']");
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
  assert.equal(countNodes(JSON.parse(ALERT)), 21);
});

test('parseAndRender reports success with node count', () => {
  const t = new CybersecuritySentinelJsonTree();
  const r = t.parseAndRender(ALERT);
  assert.equal(r.ok, true);
  assert.equal(r.error, null);
  assert.equal(r.nodeCount, 21);
  assert.equal(t.getVisibleRows()[0].path, '$');
});

test('parseAndRender accepts primitives and empty containers at the root', () => {
  for (const [src, type] of [['42', 'number'], ['"hi"', 'string'], ['null', 'null'], ['true', 'boolean'], ['[]', 'array'], ['{}', 'object']]) {
    const t = new CybersecuritySentinelJsonTree();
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
  const t = new CybersecuritySentinelJsonTree();
  assert.equal(t.parseAndRender('').ok, false);
  assert.equal(t.parseAndRender(undefined).ok, false);
  assert.deepEqual(t.getVisibleRows(), []);
});

test('an already parsed value is accepted', () => {
  const t = new CybersecuritySentinelJsonTree();
  assert.equal(t.parseAndRender({ a: [1] }).ok, true);
  assert.deepEqual(paths(t), ['$', '$.a', '$.a[0]']);
});

test('rows come in document order with depth and type', () => {
  const t = fresh();
  const rows = t.getVisibleRows();
  assert.deepEqual(rows.slice(0, 4).map((r) => r.path), ['$', '$.alertId', '$.source', '$.source.host']);
  const rule = rows.find((r) => r.path === '$.events[0].rule');
  assert.equal(rule.depth, 3);
  assert.equal(rule.type, 'string');
  assert.equal(rule.preview, '"R1"');
  assert.equal(rows.find((r) => r.path === '$.nothing').preview, 'null');
  assert.equal(rows.find((r) => r.path === '$.empty').preview, '{}');
  assert.equal(rows.find((r) => r.path === '$.events').preview, 'Array(2)');
});

test('toggleNode collapses and re-expands, returning the new state', () => {
  const t = fresh();
  assert.equal(t.toggleNode('$.source'), false);
  assert.ok(!paths(t).includes('$.source.host'));
  assert.ok(paths(t).includes('$.events'));
  assert.equal(t.getVisibleRows().find((r) => r.path === '$.source').expanded, false);
  assert.equal(t.toggleNode('$.source'), true);
  assert.ok(paths(t).includes('$.source.interfaces[1].ip'));
});

test('collapsing a node hides only its own subtree, not siblings with a similar prefix', () => {
  const t = fresh('{"item":{"a":1},"events":{"b":2}}');
  t.toggleNode('$.item');
  assert.deepEqual(paths(t), ['$', '$.item', '$.events', '$.events.b']);
});

test('toggleNode ignores leaves, empty containers and unknown paths', () => {
  const t = fresh();
  const before = paths(t);
  assert.equal(t.toggleNode('$.alertId'), false);
  assert.equal(t.toggleNode('$.empty'), false);
  assert.equal(t.toggleNode('$.nope'), false);
  assert.deepEqual(paths(t), before);
});

test('collapseAll folds every branch below the root, expandAll restores', () => {
  const t = fresh();
  const full = paths(t);
  t.collapseAll();
  assert.deepEqual(paths(t), ['$', '$.alertId', '$.source', '$.events', "$['raw payload']", '$.empty', '$.nothing']);
  t.expandAll();
  assert.deepEqual(paths(t), full);
});

test('collapseAll then toggling one branch opens just that branch', () => {
  const t = fresh();
  t.collapseAll();
  t.toggleNode('$.source');
  assert.deepEqual(paths(t).filter((p) => p.startsWith('$.source')), ['$.source', '$.source.host', '$.source.interfaces']);
});

test('filterKeys returns matching paths case-insensitively', () => {
  const t = fresh();
  assert.deepEqual(t.filterKeys('RULE'), ['$.events[0].rule', '$.events[1].rule']);
  assert.deepEqual(t.filterKeys('ip'), ['$.source.interfaces[0].ip', '$.source.interfaces[1].ip']);
  assert.deepEqual(t.filterKeys('payload'), ["$['raw payload']"]);
});

test('filterKeys matches array indexes and trims whitespace', () => {
  const t = fresh();
  assert.deepEqual(t.filterKeys('  tags '), ['$.events[0].tags', '$.events[1].tags']);
  assert.ok(t.filterKeys('1').includes('$.events[1]'));
});

test('filter view shows matches with their ancestors only', () => {
  const t = fresh();
  t.filterKeys('ip');
  assert.deepEqual(paths(t), ['$', '$.source', '$.source.interfaces', '$.source.interfaces[0]', '$.source.interfaces[0].ip', '$.source.interfaces[1]', '$.source.interfaces[1].ip']);
  const ip = t.getVisibleRows().filter((r) => r.match).map((r) => r.path);
  assert.equal(ip.length, 2);
});

test('filter forces ancestors of a match open even when collapsed', () => {
  const t = fresh();
  t.collapseAll();
  t.filterKeys('rule');
  assert.ok(paths(t).includes('$.events[0].rule'));
  assert.equal(t.getVisibleRows().find((r) => r.path === '$.events').expanded, true);
  t.filterKeys('');
  assert.ok(!paths(t).includes('$.events[0].rule'));
});

test('a matched container shows its subtree unless it is collapsed', () => {
  const t = fresh();
  t.filterKeys('source');
  assert.ok(paths(t).includes('$.source.host'));
  t.toggleNode('$.source');
  assert.ok(!paths(t).includes('$.source.host'));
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
  assert.equal(t.getJsonPath(['events', 1, 'rule']), '$.events[1].rule');
  assert.equal(t.getJsonPath({ segments: ['raw payload'] }), "$['raw payload']");
  assert.equal(t.getJsonPath({ path: '$.a.b' }), '$.a.b');
  assert.equal(t.getJsonPath('$.x'), '$.x');
  assert.equal(t.getJsonPath(t.getVisibleRows().find((r) => r.path === '$.events[1].tags')), '$.events[1].tags');
  assert.equal(t.getJsonPath(null), '$');
  assert.equal(t.getJsonPath([]), '$');
  assert.equal(t.getJsonPath({}), '$');
});

test('every emitted path resolves back to its value', () => {
  const data = JSON.parse(ALERT);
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
  assert.equal(t.select('$.events[0].rule'), '$.events[0].rule');
  assert.equal(t.select('$.missing'), '$.events[0].rule');
  assert.equal(t.getVisibleRows().find((r) => r.selected).path, '$.events[0].rule');
});

test('rendering resets collapsed state and selection', () => {
  const t = fresh();
  t.toggleNode('$.source');
  t.select('$.alertId');
  t.parseAndRender(ALERT);
  assert.ok(paths(t).includes('$.source.host'));
  assert.equal(t.selected, '$');
});

test('onChange fires on render, toggle, filter and select', () => {
  let n = 0;
  const t = new CybersecuritySentinelJsonTree(null, { onChange: () => { n += 1; } });
  t.parseAndRender(ALERT);
  t.toggleNode('$.source');
  t.filterKeys('rule');
  t.select('$.alertId');
  assert.ok(n >= 4);
});

test('output is deterministic', () => {
  const a = fresh();
  const b = fresh();
  assert.deepEqual(a.getVisibleRows(), b.getVisibleRows());
  assert.deepEqual(a.filterKeys('rule'), b.filterKeys('rule'));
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
    const t = new CybersecuritySentinelJsonTree();
    const r = t.parseAndRender(JSON.stringify(sample.json));
    assert.equal(r.ok, true, id);
    assert.ok(r.nodeCount > 15, id);
  }
});

test('sentinel scan sample yields stable CVE paths and bracket keys', () => {
  const t = new CybersecuritySentinelJsonTree();
  t.parseAndRender(JSON.stringify(SAMPLES.scan.json));
  assert.deepEqual(t.filterKeys('cve'), ['$.findings[0].cve', '$.findings[1].cve']);
  t.filterKeys('');
  assert.ok(paths(t).includes("$['scan window']"));
  assert.ok(paths(t).includes("$['scan window'].start"));
});

test('sentinel alert sample: collapsing source hides interfaces, search reopens them', () => {
  const t = new CybersecuritySentinelJsonTree();
  t.parseAndRender(JSON.stringify(SAMPLES.alert.json));
  t.toggleNode('$.source');
  assert.ok(!paths(t).includes('$.source.interfaces[1].public'));
  t.filterKeys('public');
  assert.deepEqual(t.getMatches(), ['$.source.interfaces[0].public', '$.source.interfaces[1].public']);
  assert.ok(paths(t).includes('$.source.interfaces[1].public'));
});
