import test from 'node:test';
import assert from 'node:assert/strict';
import { AiVoiceStudioJsonTree, buildPath, countNodes, typeOf, SAMPLES } from './json-tree-viewer.js';

const VOICE = JSON.stringify({
  jobId: 'RJ-1',
  voice: { name: 'Maya', takes: [{ label: 'warm' }, { label: 'bright' }] },
  segments: [{ clip: 'A', phonemes: ['x', 'y'] }, { clip: 'B', phonemes: [] }],
  'review note': "it's \\ fine",
  empty: {},
  nothing: null,
});

const fresh = (json = VOICE) => {
  const t = new AiVoiceStudioJsonTree();
  const r = t.parseAndRender(json);
  assert.equal(r.ok, true);
  return t;
};
const paths = (t) => t.getVisibleRows().map((r) => r.path);

test('buildPath handles root, keys, indexes and awkward keys', () => {
  assert.equal(buildPath([]), '$');
  assert.equal(buildPath(['segments', 0, 'clip']), '$.segments[0].clip');
  assert.equal(buildPath(['review note']), "$['review note']");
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
  assert.equal(countNodes(JSON.parse(VOICE)), 21);
});

test('parseAndRender reports success with node count', () => {
  const t = new AiVoiceStudioJsonTree();
  const r = t.parseAndRender(VOICE);
  assert.equal(r.ok, true);
  assert.equal(r.error, null);
  assert.equal(r.nodeCount, 21);
  assert.equal(t.getVisibleRows()[0].path, '$');
});

test('parseAndRender accepts primitives and empty containers at the root', () => {
  for (const [src, type] of [['42', 'number'], ['"hi"', 'string'], ['null', 'null'], ['true', 'boolean'], ['[]', 'array'], ['{}', 'object']]) {
    const t = new AiVoiceStudioJsonTree();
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
  const t = new AiVoiceStudioJsonTree();
  assert.equal(t.parseAndRender('').ok, false);
  assert.equal(t.parseAndRender(undefined).ok, false);
  assert.deepEqual(t.getVisibleRows(), []);
});

test('an already parsed value is accepted', () => {
  const t = new AiVoiceStudioJsonTree();
  assert.equal(t.parseAndRender({ a: [1] }).ok, true);
  assert.deepEqual(paths(t), ['$', '$.a', '$.a[0]']);
});

test('rows come in document order with depth and type', () => {
  const t = fresh();
  const rows = t.getVisibleRows();
  assert.deepEqual(rows.slice(0, 4).map((r) => r.path), ['$', '$.jobId', '$.voice', '$.voice.name']);
  const clip = rows.find((r) => r.path === '$.segments[0].clip');
  assert.equal(clip.depth, 3);
  assert.equal(clip.type, 'string');
  assert.equal(clip.preview, '"A"');
  assert.equal(rows.find((r) => r.path === '$.nothing').preview, 'null');
  assert.equal(rows.find((r) => r.path === '$.empty').preview, '{}');
  assert.equal(rows.find((r) => r.path === '$.segments').preview, 'Array(2)');
});

test('toggleNode collapses and re-expands, returning the new state', () => {
  const t = fresh();
  assert.equal(t.toggleNode('$.voice'), false);
  assert.ok(!paths(t).includes('$.voice.name'));
  assert.ok(paths(t).includes('$.segments'));
  assert.equal(t.getVisibleRows().find((r) => r.path === '$.voice').expanded, false);
  assert.equal(t.toggleNode('$.voice'), true);
  assert.ok(paths(t).includes('$.voice.takes[1].label'));
});

test('collapsing a node hides only its own subtree, not siblings with a similar prefix', () => {
  const t = fresh('{"item":{"a":1},"segments":{"b":2}}');
  t.toggleNode('$.item');
  assert.deepEqual(paths(t), ['$', '$.item', '$.segments', '$.segments.b']);
});

test('toggleNode ignores leaves, empty containers and unknown paths', () => {
  const t = fresh();
  const before = paths(t);
  assert.equal(t.toggleNode('$.jobId'), false);
  assert.equal(t.toggleNode('$.empty'), false);
  assert.equal(t.toggleNode('$.nope'), false);
  assert.deepEqual(paths(t), before);
});

test('collapseAll folds every branch below the root, expandAll restores', () => {
  const t = fresh();
  const full = paths(t);
  t.collapseAll();
  assert.deepEqual(paths(t), ['$', '$.jobId', '$.voice', '$.segments', "$['review note']", '$.empty', '$.nothing']);
  t.expandAll();
  assert.deepEqual(paths(t), full);
});

test('collapseAll then toggling one branch opens just that branch', () => {
  const t = fresh();
  t.collapseAll();
  t.toggleNode('$.voice');
  assert.deepEqual(paths(t).filter((p) => p.startsWith('$.voice')), ['$.voice', '$.voice.name', '$.voice.takes']);
});

test('filterKeys returns matching paths case-insensitively', () => {
  const t = fresh();
  assert.deepEqual(t.filterKeys('CLIP'), ['$.segments[0].clip', '$.segments[1].clip']);
  assert.deepEqual(t.filterKeys('label'), ['$.voice.takes[0].label', '$.voice.takes[1].label']);
  assert.deepEqual(t.filterKeys('review'), ["$['review note']"]);
});

test('filterKeys matches array indexes and trims whitespace', () => {
  const t = fresh();
  assert.deepEqual(t.filterKeys('  phonemes '), ['$.segments[0].phonemes', '$.segments[1].phonemes']);
  assert.ok(t.filterKeys('1').includes('$.segments[1]'));
});

test('filter view shows matches with their ancestors only', () => {
  const t = fresh();
  t.filterKeys('label');
  assert.deepEqual(paths(t), ['$', '$.voice', '$.voice.takes', '$.voice.takes[0]', '$.voice.takes[0].label', '$.voice.takes[1]', '$.voice.takes[1].label']);
  const label = t.getVisibleRows().filter((r) => r.match).map((r) => r.path);
  assert.equal(label.length, 2);
});

test('filter forces ancestors of a match open even when collapsed', () => {
  const t = fresh();
  t.collapseAll();
  t.filterKeys('clip');
  assert.ok(paths(t).includes('$.segments[0].clip'));
  assert.equal(t.getVisibleRows().find((r) => r.path === '$.segments').expanded, true);
  t.filterKeys('');
  assert.ok(!paths(t).includes('$.segments[0].clip'));
});

test('a matched container shows its subtree unless it is collapsed', () => {
  const t = fresh();
  t.filterKeys('voice');
  assert.ok(paths(t).includes('$.voice.name'));
  t.toggleNode('$.voice');
  assert.ok(!paths(t).includes('$.voice.name'));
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
  assert.equal(t.getJsonPath(['segments', 1, 'clip']), '$.segments[1].clip');
  assert.equal(t.getJsonPath({ segments: ['review note'] }), "$['review note']");
  assert.equal(t.getJsonPath({ path: '$.a.b' }), '$.a.b');
  assert.equal(t.getJsonPath('$.x'), '$.x');
  assert.equal(t.getJsonPath(t.getVisibleRows().find((r) => r.path === '$.segments[1].phonemes')), '$.segments[1].phonemes');
  assert.equal(t.getJsonPath(null), '$');
  assert.equal(t.getJsonPath([]), '$');
  assert.equal(t.getJsonPath({}), '$');
});

test('every emitted path resolves back to its value', () => {
  const data = JSON.parse(VOICE);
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
  assert.equal(t.select('$.segments[0].clip'), '$.segments[0].clip');
  assert.equal(t.select('$.missing'), '$.segments[0].clip');
  assert.equal(t.getVisibleRows().find((r) => r.selected).path, '$.segments[0].clip');
});

test('rendering resets collapsed state and selection', () => {
  const t = fresh();
  t.toggleNode('$.voice');
  t.select('$.jobId');
  t.parseAndRender(VOICE);
  assert.ok(paths(t).includes('$.voice.name'));
  assert.equal(t.selected, '$');
});

test('onChange fires on render, toggle, filter and select', () => {
  let n = 0;
  const t = new AiVoiceStudioJsonTree(null, { onChange: () => { n += 1; } });
  t.parseAndRender(VOICE);
  t.toggleNode('$.voice');
  t.filterKeys('clip');
  t.select('$.jobId');
  assert.ok(n >= 4);
});

test('output is deterministic', () => {
  const a = fresh();
  const b = fresh();
  assert.deepEqual(a.getVisibleRows(), b.getVisibleRows());
  assert.deepEqual(a.filterKeys('clip'), b.filterKeys('clip'));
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
    const t = new AiVoiceStudioJsonTree();
    const r = t.parseAndRender(JSON.stringify(sample.json));
    assert.equal(r.ok, true, id);
    assert.ok(r.nodeCount > 15, id);
  }
});

test('voice render sample exposes setting and latency paths', () => {
  const t = new AiVoiceStudioJsonTree();
  t.parseAndRender(JSON.stringify(SAMPLES.render.json));
  assert.ok(paths(t).includes('$.voice.settings.pitchShift'));
  assert.deepEqual(t.filterKeys('firstAudio'), ['$.output.latency.firstAudioMs']);
  assert.deepEqual(t.filterKeys('review'), ["$['review note']"]);
});

test('profile and webhook samples keep spaced keys in bracket notation', () => {
  const p = new AiVoiceStudioJsonTree();
  p.parseAndRender(JSON.stringify(SAMPLES.profile.json));
  assert.ok(paths(p).includes("$['last trained']"));
  const w = new AiVoiceStudioJsonTree();
  w.parseAndRender(JSON.stringify(SAMPLES.webhook.json));
  assert.ok(paths(w).includes("$.queue['worker pool']"));
});
