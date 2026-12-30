import test from 'node:test';
import assert from 'node:assert/strict';
import { DeveloperPortfolioJsonTree, buildPath, countNodes, typeOf, SAMPLES } from './json-tree-viewer.js';

const FIXTURE = JSON.stringify({
  repoId: 'repo_1',
  project: { name: 'kernel-lab', contributors: [{ login: 'devcraft' }, { login: 'guest' }] },
  releases: [{ tag: 'v1.0', topics: ['kernel', 'rust'] }, { tag: 'v1.1', topics: [] }],
  'build note': "it's \\ fine",
  empty: {},
  nothing: null,
});

const fresh = (json = FIXTURE) => {
  const t = new DeveloperPortfolioJsonTree();
  const r = t.parseAndRender(json);
  assert.equal(r.ok, true);
  return t;
};
const paths = (t) => t.getVisibleRows().map((r) => r.path);

test('buildPath handles root, keys, indexes and awkward keys', () => {
  assert.equal(buildPath([]), '$');
  assert.equal(buildPath(['releases', 0, 'tag']), '$.releases[0].tag');
  assert.equal(buildPath(['build note']), "$['build note']");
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
  const t = new DeveloperPortfolioJsonTree();
  const r = t.parseAndRender(FIXTURE);
  assert.equal(r.ok, true);
  assert.equal(r.error, null);
  assert.equal(r.nodeCount, 21);
  assert.equal(t.getVisibleRows()[0].path, '$');
});

test('parseAndRender accepts primitives and empty containers at the root', () => {
  for (const [src, type] of [['42', 'number'], ['"hi"', 'string'], ['null', 'null'], ['true', 'boolean'], ['[]', 'array'], ['{}', 'object']]) {
    const t = new DeveloperPortfolioJsonTree();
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
  const t = new DeveloperPortfolioJsonTree();
  assert.equal(t.parseAndRender('').ok, false);
  assert.equal(t.parseAndRender(undefined).ok, false);
  assert.deepEqual(t.getVisibleRows(), []);
});

test('an already parsed value is accepted', () => {
  const t = new DeveloperPortfolioJsonTree();
  assert.equal(t.parseAndRender({ a: [1] }).ok, true);
  assert.deepEqual(paths(t), ['$', '$.a', '$.a[0]']);
});

test('rows come in document order with depth and type', () => {
  const t = fresh();
  const rows = t.getVisibleRows();
  assert.deepEqual(rows.slice(0, 4).map((r) => r.path), ['$', '$.repoId', '$.project', '$.project.name']);
  const number = rows.find((r) => r.path === '$.releases[0].tag');
  assert.equal(number.depth, 3);
  assert.equal(number.type, 'string');
  assert.equal(number.preview, '"v1.0"');
  assert.equal(rows.find((r) => r.path === '$.nothing').preview, 'null');
  assert.equal(rows.find((r) => r.path === '$.empty').preview, '{}');
  assert.equal(rows.find((r) => r.path === '$.releases').preview, 'Array(2)');
});

test('toggleNode collapses and re-expands, returning the new state', () => {
  const t = fresh();
  assert.equal(t.toggleNode('$.project'), false);
  assert.ok(!paths(t).includes('$.project.name'));
  assert.ok(paths(t).includes('$.releases'));
  assert.equal(t.getVisibleRows().find((r) => r.path === '$.project').expanded, false);
  assert.equal(t.toggleNode('$.project'), true);
  assert.ok(paths(t).includes('$.project.contributors[1].login'));
});

test('collapsing a node hides only its own subtree, not siblings with a similar prefix', () => {
  const t = fresh('{"item":{"a":1},"releases":{"b":2}}');
  t.toggleNode('$.item');
  assert.deepEqual(paths(t), ['$', '$.item', '$.releases', '$.releases.b']);
});

test('toggleNode ignores leaves, empty containers and unknown paths', () => {
  const t = fresh();
  const before = paths(t);
  assert.equal(t.toggleNode('$.repoId'), false);
  assert.equal(t.toggleNode('$.empty'), false);
  assert.equal(t.toggleNode('$.nope'), false);
  assert.deepEqual(paths(t), before);
});

test('collapseAll folds every branch below the root, expandAll restores', () => {
  const t = fresh();
  const full = paths(t);
  t.collapseAll();
  assert.deepEqual(paths(t), ['$', '$.repoId', '$.project', '$.releases', "$['build note']", '$.empty', '$.nothing']);
  t.expandAll();
  assert.deepEqual(paths(t), full);
});

test('collapseAll then toggling one branch opens just that branch', () => {
  const t = fresh();
  t.collapseAll();
  t.toggleNode('$.project');
  assert.deepEqual(paths(t).filter((p) => p.startsWith('$.project')), ['$.project', '$.project.name', '$.project.contributors']);
});

test('filterKeys returns matching paths case-insensitively', () => {
  const t = fresh();
  assert.deepEqual(t.filterKeys('TAG'), ['$.releases[0].tag', '$.releases[1].tag']);
  assert.deepEqual(t.filterKeys('login'), ['$.project.contributors[0].login', '$.project.contributors[1].login']);
  assert.deepEqual(t.filterKeys('build note'), ["$['build note']"]);
});

test('filterKeys matches array indexes and trims whitespace', () => {
  const t = fresh();
  assert.deepEqual(t.filterKeys('  topics '), ['$.releases[0].topics', '$.releases[1].topics']);
  assert.ok(t.filterKeys('1').includes('$.releases[1]'));
});

test('filter view shows matches with their ancestors only', () => {
  const t = fresh();
  t.filterKeys('login');
  assert.deepEqual(paths(t), ['$', '$.project', '$.project.contributors', '$.project.contributors[0]', '$.project.contributors[0].login', '$.project.contributors[1]', '$.project.contributors[1].login']);
  const login = t.getVisibleRows().filter((r) => r.match).map((r) => r.path);
  assert.equal(login.length, 2);
});

test('filter forces ancestors of a match open even when collapsed', () => {
  const t = fresh();
  t.collapseAll();
  t.filterKeys('tag');
  assert.ok(paths(t).includes('$.releases[0].tag'));
  assert.equal(t.getVisibleRows().find((r) => r.path === '$.releases').expanded, true);
  t.filterKeys('');
  assert.ok(!paths(t).includes('$.releases[0].tag'));
});

test('a matched container shows its subtree unless it is collapsed', () => {
  const t = fresh();
  t.filterKeys('project');
  assert.ok(paths(t).includes('$.project.name'));
  t.toggleNode('$.project');
  assert.ok(!paths(t).includes('$.project.name'));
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
  assert.equal(t.getJsonPath(['releases', 1, 'tag']), '$.releases[1].tag');
  assert.equal(t.getJsonPath({ segments: ['build note'] }), "$['build note']");
  assert.equal(t.getJsonPath({ path: '$.a.b' }), '$.a.b');
  assert.equal(t.getJsonPath('$.x'), '$.x');
  assert.equal(t.getJsonPath(t.getVisibleRows().find((r) => r.path === '$.releases[1].topics')), '$.releases[1].topics');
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
  assert.equal(t.select('$.releases[0].tag'), '$.releases[0].tag');
  assert.equal(t.select('$.missing'), '$.releases[0].tag');
  assert.equal(t.getVisibleRows().find((r) => r.selected).path, '$.releases[0].tag');
});

test('rendering resets collapsed state and selection', () => {
  const t = fresh();
  t.toggleNode('$.project');
  t.select('$.repoId');
  t.parseAndRender(FIXTURE);
  assert.ok(paths(t).includes('$.project.name'));
  assert.equal(t.selected, '$');
});

test('onChange fires on render, toggle, filter and select', () => {
  let n = 0;
  const t = new DeveloperPortfolioJsonTree(null, { onChange: () => { n += 1; } });
  t.parseAndRender(FIXTURE);
  t.toggleNode('$.project');
  t.filterKeys('tag');
  t.select('$.repoId');
  assert.ok(n >= 4);
});

test('output is deterministic', () => {
  const a = fresh();
  const b = fresh();
  assert.deepEqual(a.getVisibleRows(), b.getVisibleRows());
  assert.deepEqual(a.filterKeys('tag'), b.filterKeys('tag'));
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
    const t = new DeveloperPortfolioJsonTree();
    const r = t.parseAndRender(JSON.stringify(sample.json));
    assert.equal(r.ok, true, id);
    assert.ok(r.nodeCount > 15, id);
  }
});

test('manifest sample yields stable benchmark paths and bracket keys', () => {
  const t = new DeveloperPortfolioJsonTree();
  t.parseAndRender(JSON.stringify(SAMPLES.manifest.json));
  assert.deepEqual(t.filterKeys('suite'), ['$.benchmarks[0].suite', '$.benchmarks[1].suite']);
  t.filterKeys('');
  assert.ok(paths(t).includes("$['release notes']"));
  assert.ok(paths(t).includes("$['release notes'].highlights[1]"));
});

test('repo sample: collapsing latest_release hides assets, search reopens them', () => {
  const t = new DeveloperPortfolioJsonTree();
  t.parseAndRender(JSON.stringify(SAMPLES.repo.json));
  t.toggleNode('$.latest_release');
  assert.ok(!paths(t).includes('$.latest_release.assets[1].downloads'));
  t.filterKeys('downloads');
  assert.deepEqual(t.getMatches(), ['$.latest_release.assets[0].downloads', '$.latest_release.assets[1].downloads']);
  assert.ok(paths(t).includes('$.latest_release.assets[1].downloads'));
});

test('ci sample keeps the spaced job key addressable and null stays a leaf', () => {
  const t = new DeveloperPortfolioJsonTree();
  t.parseAndRender(JSON.stringify(SAMPLES.ci.json));
  assert.deepEqual(t.filterKeys('preview'), ["$.jobs['deploy preview']"]);
  t.filterKeys('');
  const email = t.getVisibleRows().find((r) => r.path === '$.notifications.email');
  assert.equal(email.type, 'null');
  assert.equal(email.isContainer, false);
});

test('regression guard: a runtime-built nested-quantifier-looking key is plain data', () => {
  const key = ['(a+', ')+$'].join('');
  const t = new DeveloperPortfolioJsonTree();
  t.parseAndRender(JSON.stringify({ [key]: 1 }));
  assert.deepEqual(t.filterKeys('a+'), ["$['(a+)+$']"]);
});
