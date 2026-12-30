import test from 'node:test';
import assert from 'node:assert/strict';
import { EcommerceStoreJsonTree, buildPath, countNodes, typeOf, SAMPLES } from './json-tree-viewer.js';

const ORDER = JSON.stringify({
  orderId: 'NX-1',
  customer: { name: 'Riya', addresses: [{ city: 'Pune' }, { city: 'Mumbai' }] },
  items: [{ sku: 'A', tags: ['x', 'y'] }, { sku: 'B', tags: [] }],
  'gift message': "it's \\ fine",
  empty: {},
  nothing: null,
});

const fresh = (json = ORDER) => {
  const t = new EcommerceStoreJsonTree();
  const r = t.parseAndRender(json);
  assert.equal(r.ok, true);
  return t;
};
const paths = (t) => t.getVisibleRows().map((r) => r.path);

test('buildPath handles root, keys, indexes and awkward keys', () => {
  assert.equal(buildPath([]), '$');
  assert.equal(buildPath(['items', 0, 'sku']), '$.items[0].sku');
  assert.equal(buildPath(['gift message']), "$['gift message']");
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
  assert.equal(countNodes(JSON.parse(ORDER)), 21);
});

test('parseAndRender reports success with node count', () => {
  const t = new EcommerceStoreJsonTree();
  const r = t.parseAndRender(ORDER);
  assert.equal(r.ok, true);
  assert.equal(r.error, null);
  assert.equal(r.nodeCount, 21);
  assert.equal(t.getVisibleRows()[0].path, '$');
});

test('parseAndRender accepts primitives and empty containers at the root', () => {
  for (const [src, type] of [['42', 'number'], ['"hi"', 'string'], ['null', 'null'], ['true', 'boolean'], ['[]', 'array'], ['{}', 'object']]) {
    const t = new EcommerceStoreJsonTree();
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
  const t = new EcommerceStoreJsonTree();
  assert.equal(t.parseAndRender('').ok, false);
  assert.equal(t.parseAndRender(undefined).ok, false);
  assert.deepEqual(t.getVisibleRows(), []);
});

test('an already parsed value is accepted', () => {
  const t = new EcommerceStoreJsonTree();
  assert.equal(t.parseAndRender({ a: [1] }).ok, true);
  assert.deepEqual(paths(t), ['$', '$.a', '$.a[0]']);
});

test('rows come in document order with depth and type', () => {
  const t = fresh();
  const rows = t.getVisibleRows();
  assert.deepEqual(rows.slice(0, 4).map((r) => r.path), ['$', '$.orderId', '$.customer', '$.customer.name']);
  const sku = rows.find((r) => r.path === '$.items[0].sku');
  assert.equal(sku.depth, 3);
  assert.equal(sku.type, 'string');
  assert.equal(sku.preview, '"A"');
  assert.equal(rows.find((r) => r.path === '$.nothing').preview, 'null');
  assert.equal(rows.find((r) => r.path === '$.empty').preview, '{}');
  assert.equal(rows.find((r) => r.path === '$.items').preview, 'Array(2)');
});

test('toggleNode collapses and re-expands, returning the new state', () => {
  const t = fresh();
  assert.equal(t.toggleNode('$.customer'), false);
  assert.ok(!paths(t).includes('$.customer.name'));
  assert.ok(paths(t).includes('$.items'));
  assert.equal(t.getVisibleRows().find((r) => r.path === '$.customer').expanded, false);
  assert.equal(t.toggleNode('$.customer'), true);
  assert.ok(paths(t).includes('$.customer.addresses[1].city'));
});

test('collapsing a node hides only its own subtree, not siblings with a similar prefix', () => {
  const t = fresh('{"item":{"a":1},"items":{"b":2}}');
  t.toggleNode('$.item');
  assert.deepEqual(paths(t), ['$', '$.item', '$.items', '$.items.b']);
});

test('toggleNode ignores leaves, empty containers and unknown paths', () => {
  const t = fresh();
  const before = paths(t);
  assert.equal(t.toggleNode('$.orderId'), false);
  assert.equal(t.toggleNode('$.empty'), false);
  assert.equal(t.toggleNode('$.nope'), false);
  assert.deepEqual(paths(t), before);
});

test('collapseAll folds every branch below the root, expandAll restores', () => {
  const t = fresh();
  const full = paths(t);
  t.collapseAll();
  assert.deepEqual(paths(t), ['$', '$.orderId', '$.customer', '$.items', "$['gift message']", '$.empty', '$.nothing']);
  t.expandAll();
  assert.deepEqual(paths(t), full);
});

test('collapseAll then toggling one branch opens just that branch', () => {
  const t = fresh();
  t.collapseAll();
  t.toggleNode('$.customer');
  assert.deepEqual(paths(t).filter((p) => p.startsWith('$.customer')), ['$.customer', '$.customer.name', '$.customer.addresses']);
});

test('filterKeys returns matching paths case-insensitively', () => {
  const t = fresh();
  assert.deepEqual(t.filterKeys('SKU'), ['$.items[0].sku', '$.items[1].sku']);
  assert.deepEqual(t.filterKeys('city'), ['$.customer.addresses[0].city', '$.customer.addresses[1].city']);
  assert.deepEqual(t.filterKeys('gift'), ["$['gift message']"]);
});

test('filterKeys matches array indexes and trims whitespace', () => {
  const t = fresh();
  assert.deepEqual(t.filterKeys('  tags '), ['$.items[0].tags', '$.items[1].tags']);
  assert.ok(t.filterKeys('1').includes('$.items[1]'));
});

test('filter view shows matches with their ancestors only', () => {
  const t = fresh();
  t.filterKeys('city');
  assert.deepEqual(paths(t), ['$', '$.customer', '$.customer.addresses', '$.customer.addresses[0]', '$.customer.addresses[0].city', '$.customer.addresses[1]', '$.customer.addresses[1].city']);
  const city = t.getVisibleRows().filter((r) => r.match).map((r) => r.path);
  assert.equal(city.length, 2);
});

test('filter forces ancestors of a match open even when collapsed', () => {
  const t = fresh();
  t.collapseAll();
  t.filterKeys('sku');
  assert.ok(paths(t).includes('$.items[0].sku'));
  assert.equal(t.getVisibleRows().find((r) => r.path === '$.items').expanded, true);
  t.filterKeys('');
  assert.ok(!paths(t).includes('$.items[0].sku'));
});

test('a matched container shows its subtree unless it is collapsed', () => {
  const t = fresh();
  t.filterKeys('customer');
  assert.ok(paths(t).includes('$.customer.name'));
  t.toggleNode('$.customer');
  assert.ok(!paths(t).includes('$.customer.name'));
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
  assert.equal(t.getJsonPath(['items', 1, 'sku']), '$.items[1].sku');
  assert.equal(t.getJsonPath({ segments: ['gift message'] }), "$['gift message']");
  assert.equal(t.getJsonPath({ path: '$.a.b' }), '$.a.b');
  assert.equal(t.getJsonPath('$.x'), '$.x');
  assert.equal(t.getJsonPath(t.getVisibleRows().find((r) => r.path === '$.items[1].tags')), '$.items[1].tags');
  assert.equal(t.getJsonPath(null), '$');
  assert.equal(t.getJsonPath([]), '$');
  assert.equal(t.getJsonPath({}), '$');
});

test('every emitted path resolves back to its value', () => {
  const data = JSON.parse(ORDER);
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
  assert.equal(t.select('$.items[0].sku'), '$.items[0].sku');
  assert.equal(t.select('$.missing'), '$.items[0].sku');
  assert.equal(t.getVisibleRows().find((r) => r.selected).path, '$.items[0].sku');
});

test('rendering resets collapsed state and selection', () => {
  const t = fresh();
  t.toggleNode('$.customer');
  t.select('$.orderId');
  t.parseAndRender(ORDER);
  assert.ok(paths(t).includes('$.customer.name'));
  assert.equal(t.selected, '$');
});

test('onChange fires on render, toggle, filter and select', () => {
  let n = 0;
  const t = new EcommerceStoreJsonTree(null, { onChange: () => { n += 1; } });
  t.parseAndRender(ORDER);
  t.toggleNode('$.customer');
  t.filterKeys('sku');
  t.select('$.orderId');
  assert.ok(n >= 4);
});

test('output is deterministic', () => {
  const a = fresh();
  const b = fresh();
  assert.deepEqual(a.getVisibleRows(), b.getVisibleRows());
  assert.deepEqual(a.filterKeys('sku'), b.filterKeys('sku'));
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
    const t = new EcommerceStoreJsonTree();
    const r = t.parseAndRender(JSON.stringify(sample.json));
    assert.equal(r.ok, true, id);
    assert.ok(r.nodeCount > 15, id);
  }
});
