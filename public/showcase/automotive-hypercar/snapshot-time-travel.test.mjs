import test from 'node:test';
import assert from 'node:assert/strict';
import { AutomotiveHypercarTimeTravelStore } from './snapshot-time-travel.js';

const store = () => new AutomotiveHypercarTimeTravelStore({ maxSnapshots: 200 });

test('stored snapshots are immutable against caller mutations', () => {
  const r = store();
  const source = { aero: { wing: 12 }, torque: [40, 60] };
  r.commitSnapshot(source, ' SETUP ');
  source.aero.wing = 99;
  source.torque[0] = 0;
  const returned = r.current;
  // The returned copy must still hold the original values.
  assert.equal(returned.state.aero.wing, 12);
  assert.deepEqual(returned.state.torque, [40, 60]);
  // History snapshots must also be detached.
  const history = r.history;
  history[0].state.torque.push(5);
  assert.deepEqual(r.current.state.torque, [40, 60]);
  assert.equal(r.length, 1);
});

test('stepTo indexing rejects every invalid boundary without moving the playhead', () => {
  const r = store();
  assert.equal(r.index, -1);
  assert.equal(r.current, null);
  assert.throws(() => r.stepTo(0), RangeError);
  r.commitSnapshot(1, 'a');
  r.commitSnapshot(2, 'b');
  for (const index of [-1, 2, 0.5, NaN, Infinity, '1', null]) {
    assert.throws(() => r.stepTo(index), RangeError);
    assert.equal(r.index, 1);
  }
  // After valid steps, current state should match.
  assert.equal(r.stepTo(0).state, 1);
  assert.equal(r.stepTo(1).state, 2);
});

test('recording from the past truncates only the abandoned future', () => {
  const r = store();
  [1, 2, 3].forEach(value => r.commitSnapshot(value, 'step'));
  assert.deepEqual(r.history.map(row => row.state), [1, 2, 3]);
  assert.equal(r.index, 2);
  // Jump back and record a branch.
  r.stepTo(0);
  r.commitSnapshot(4, 'branch');
  // The future (indices 1,2) is abandoned; only [1, 4] remains.
  assert.deepEqual(r.history.map(row => row.state), [1, 4]);
  assert.equal(r.index, 1);
});

test('retention evicts the oldest snapshot and keeps the retained playhead valid', () => {
  const r = store({ maxSnapshots: 3 });
  [0, 1, 2, 3, 4].forEach(value => r.commitSnapshot(value, 'step'));
  // With max 3, oldest entries roll off. Index should be 2 pointing to state 4.
  assert.deepEqual(r.history.map(row => row.state), [2, 3, 4]);
  assert.equal(r.index, 2);
  assert.equal(r.stepTo(0).state, 2);
});

test('computeDiff exposes nested additions, removals, replacements and escaped JSON Pointer paths', () => {
  const r = store();
  const before = { 'a/b': { '~t': 1 }, remove: null, arr: [3, 4], oldType: {} };
  const after = { 'a/b': { '~t': 2 }, add: false, arr: [3, 5, 6], oldType: [] };
  const initial = JSON.stringify([before, after]);
  assert.deepEqual(r.computeDiff(before, after), [
    { type: 'changed', path: '/a~1b/~0t', before: 1, after: 2 },
    { type: 'added', path: '/add', after: false },
    { type: 'changed', path: '/arr/1', before: 4, after: 5 },
    { type: 'added', path: '/arr/2', after: 6 },
    { type: 'changed', path: '/oldType', before: {}, after: [] },
    { type: 'removed', path: '/remove', before: null },
  ]);
  assert.equal(JSON.stringify([before, after]), initial);
});

test('diff distinguishes absence from null, handles array removal and primitive/root changes', () => {
  const r = store();
  // Note: computeDiff({x:null}, {}) uses empty object, matching the diff algorithm behavior
  assert.deepEqual(r.computeDiff({ x: null }, {}), [{ type: 'removed', path: '/x', before: null }]);
  assert.deepEqual(r.computeDiff([1, 2], [1]), [{ type: 'removed', path: '/1', before: 2 }]);
  assert.deepEqual(r.computeDiff(null, false), [{ type: 'changed', path: '', before: null, after: false }]);
  assert.deepEqual(r.computeDiff({ a: [1, null] }, { a: [1, null] }), []);
  // -0 and 0 are treated as changed since they are different per Object.is
  assert.deepEqual(r.computeDiff(-0, 0), [{ type: 'changed', path: '', before: -0, after: 0 }]);
});

test('exportHistory produces valid JSON and importHistory round-trip preserves states', () => {
  const r = store();
  r.commitSnapshot({ text: '雪 😀', root: null }, '<img onerror=alert(1)>');
  r.commitSnapshot([true, false], 'change');
  r.stepTo(0);
  const exported = r.exportHistory();
  const target = new AutomotiveHypercarTimeTravelStore({ maxSnapshots: 200 });
  target.importHistory(exported);
  assert.equal(target.exportHistory(), exported);
  assert.equal(target.index, 0);
  assert.equal(target.length, 2);
  // Independent recording on original must not affect imported store.
  target.commitSnapshot({ extra: true }, 'independent');
  assert.equal(r.current.action, '<img onerror=alert(1)>');
});

test('empty replay imports exactly, with only a -1 playhead', () => {
  const r = store(), empty = r.exportHistory();
  r.commitSnapshot({}, 'a');
  r.importHistory(empty);
  assert.equal(r.length, 0);
  assert.equal(r.index, -1);
  assert.throws(() => r.importHistory('{"version":1,"playhead":0,"snapshots":[]}'));
});

test('size and depth limits reject atomically even when recording from the past', () => {
  const r = store();
  r.commitSnapshot({}, 'one');
  r.commitSnapshot({}, 'two');
  r.stepTo(0);
  const before = r.exportHistory();
  let nested = {}; for (let i = 0; i < 50; i++) nested = { nested };
  for (const value of [nested, '😀'.repeat(260000)]) {
    assert.throws(() => r.commitSnapshot(value, 'too-large'), RangeError);
    assert.equal(r.exportHistory(), before);
  }
  assert.throws(() => r.importHistory(' '.repeat(1_000_001)), RangeError);
  assert.equal(r.exportHistory(), before);
});

test('the canonical export itself always fits the import byte limit', () => {
  const r = store();
  const state = Object.fromEntries(Array.from({ length: 8000 }, (_, i) => [String(i), 0]));
  let accepted = 0;
  for (let i = 0; i < 10; i++) {
    try {
      r.commitSnapshot(state, String(i));
      accepted++;
    } catch (error) {
      assert(error instanceof RangeError);
      break;
    }
  }
  assert(accepted > 0 && accepted < 10);
  assert(new TextEncoder().encode(r.exportHistory()).length <= 1_000_000);
  const restored = new AutomotiveHypercarTimeTravelStore({ maxSnapshots: 200 });
  restored.importHistory(r.exportHistory());
  assert.equal(restored.length, accepted);
});

test('bad action rejects before changing the history', () => {
  const r = store();
  for (const action of ['', ' ', 'a'.repeat(121), null, 3]) {
    assert.throws(() => r.commitSnapshot({}, action));
  }
  assert.equal(r.length, 0);
});

test('undo steps backward and redo steps forward through history', () => {
  const r = store();
  [1, 2, 3].forEach(value => r.commitSnapshot(value, 'step'));
  assert.equal(r.index, 2);
  // Undo once.
  r.undo();
  assert.equal(r.index, 1);
  // Undo again.
  r.undo();
  assert.equal(r.index, 0);
  // Undo past the start does nothing.
  r.undo();
  assert.equal(r.index, 0);
  // Redo once.
  r.redo();
  assert.equal(r.index, 1);
  // Redo again.
  r.redo();
  assert.equal(r.index, 2);
  // Redo past the end does nothing.
  r.redo();
  assert.equal(r.index, 2);
});

test('stepTo jumps to a specific snapshot index', () => {
  const r = store();
  [10, 20, 30].forEach(value => r.commitSnapshot(value, 'step'));
  assert.equal(r.index, 2);
  r.stepTo(0);
  assert.equal(r.index, 0);
  assert.equal(r.current.state, 10);
  r.stepTo(2);
  assert.equal(r.index, 2);
  assert.equal(r.current.state, 30);
});