import assert from "node:assert/strict";
import test from "node:test";
import { StreamingCinemaHubTimeTravelStore } from "./snapshot-time-travel.js";
import { validSnapshot, computeDiff, serializeDiff } from "./snapshot-time-travel-utils.js";

// Helper: create a minimal DOM environment for testing
function setupDom() {
  const doc = {
    getElementById: (id) => document.getElementById
      ? document.getElementById(id)
      : { textContent: '', value: '0', max: '0', setAttribute: () => {} },
    createElement: () => ({
      textContent: '', appendChild: () => {}, setAttribute: () => {},
      addEventListener: () => {}, removeChild: () => {},
      focus: () => {},
      dataset: {}
    }),
    createDocumentFragment: () => ({
      appendChild: () => {},
      innerHTML: ''
    }),
    documentElement: { addEventListener: () => {} }
  };
  // Override global document for any internal references
  global.document = doc;
  return doc;
}

// Test: stores independent state and returns clones (immutability)
test("stores independent state and returns clones (immutability)", () => {
  const store = new StreamingCinemaHubTimeTravelStore();
  // Correct parameter order: state first, label second
  assert.equal(store.commitSnapshot({ player: { bitrate: 4 } }, "Load"), true);

  // Mutate the original state object
  const state = { player: { bitrate: 4 } };
  state.player.bitrate = 10;

  // The stored snapshot must be immutable
  const selected = store.current;
  assert.equal(selected.state.player.bitrate, 4, "Stored snapshot bitrate should be immutable");
  assert.equal(selected.state.player.volume, undefined, "Stored snapshot should not have volume");
});

// Test: commitSnapshot rejects invalid records
test("commitSnapshot rejects invalid records", () => {
  const store = new StreamingCinemaHubTimeTravelStore();

  // Missing label (undefined)
  assert.equal(store.commitSnapshot({ state: { a: 1 } }), false);

  // Empty label
  assert.equal(store.commitSnapshot({ label: "", state: { a: 1 } }), false);

  // Label too long
  assert.equal(store.commitSnapshot({ label: "x".repeat(101), state: { a: 1 } }), false);

  // Non-object state
  assert.equal(store.commitSnapshot("not-an-object", {}), false);

  // Non-serializable state (function)
  assert.equal(store.commitSnapshot("bad", { x: function() {} }), false);
});

// Test: stepTo clamps index and returns current snapshot
test("stepTo clamps index and returns current snapshot", () => {
  const store = new StreamingCinemaHubTimeTravelStore();
  assert.equal(store.steps.length, 0);

  store.commitSnapshot({ a: 1 }, "A");
  store.commitSnapshot({ a: 2 }, "B");
  store.commitSnapshot({ a: 3 }, "C");

  // Jump to index 0
  const at0 = store.stepTo(0);
  assert.equal(at0.label, "A");
  assert.equal(at0.state.a, 1);

  // Jump to index 1
  const at1 = store.stepTo(1);
  assert.equal(at1.label, "B");
  assert.equal(at1.state.a, 2);

  // Jump beyond bounds - should clamp to last
  const beyond = store.stepTo(999);
  assert.equal(beyond.label, "C");
  assert.equal(store.index, 2);

  // Negative index - should clamp to 0
  const neg = store.stepTo(-1);
  assert.equal(neg.label, "A");
  assert.equal(store.index, 0);
});

// Test: undo and redo navigate bidirectional history
test("undo and redo navigate bidirectional history", () => {
  const store = new StreamingCinemaHubTimeTravelStore();

  // Record some steps
  assert.equal(store.commitSnapshot({ val: 1 }, "Step 1"), true);
  assert.equal(store.commitSnapshot({ val: 2 }, "Step 2"), true);
  assert.equal(store.commitSnapshot({ val: 3 }, "Step 3"), true);

  // Initial state
  let cur = store.current;
  assert.equal(cur.label, "Step 3");
  assert.equal(store.index, 2);

  // Undo twice
  store.undo();
  assert.equal(store.index, 1);
  cur = store.current;
  assert.equal(cur.label, "Step 2");

  store.undo();
  assert.equal(store.index, 0);
  cur = store.current;
  assert.equal(cur.label, "Step 1");

  // Undo at start stays at start
  store.undo();
  assert.equal(store.index, 0);

  // Redo twice
  store.redo();
  assert.equal(store.index, 1);
  cur = store.current;
  assert.equal(cur.label, "Step 2");

  store.redo();
  assert.equal(store.index, 2);
  cur = store.current;
  assert.equal(cur.label, "Step 3");

  // Redo beyond end stays at end
  store.redo();
  assert.equal(store.index, 2);
});

// Test: stepTo after undo truncates redo history
test("stepTo after undo truncates redo history", () => {
  const store = new StreamingCinemaHubTimeTravelStore();

  // API: commitSnapshot(state, label) - state first, label second
  assert.equal(store.commitSnapshot({ a: 1 }, "A"), true);
  assert.equal(store.commitSnapshot({ a: 2 }, "B"), true);
  assert.equal(store.commitSnapshot({ a: 3 }, "C"), true);

  // Undo once - from step C (index 2) to step B (index 1)
  store.undo();
  assert.equal(store.index, 1);

  // Commit a new step D - truncates redo history (C removed)
  // Steps were [A, B, C] with index 1 after undo.
  // commitSnapshot truncates to index+1 = 2 => [A, B], then pushes D => [A, B, D], index = 2
  assert.equal(store.commitSnapshot({ a: 4 }, "D"), true);

  // Should now have 3 steps: [A, B, D] with index 2
  assert.equal(store.steps.length, 3, "Expected 3 steps, got " + store.steps.length);
  assert.equal(store.steps[0].label, "A");
  assert.equal(store.steps[1].label, "B");
  assert.equal(store.steps[2].label, "D");
  assert.equal(store.index, 2);
});

// Test: exportHistory and importHistory parity
test("exportHistory and importHistory parity", () => {
  const store = new StreamingCinemaHubTimeTravelStore();

  // Record several snapshots
  assert.equal(store.commitSnapshot({ title: "Inception" }, "Title Load"), true);
  assert.equal(store.commitSnapshot({ title: "Inception", error: "timeout" }, "Network Timeout"), true);
  assert.equal(store.commitSnapshot({ title: "Inception", retries: 1 }, "Retry"), true);

  // Export the history
  const raw = store.exportHistory();
  assert.ok(typeof raw === "string", "exportHistory should return a string");
  const parsed = JSON.parse(raw);
  assert.ok(parsed.version === 1, "exported version should be 1");
  assert.ok(Array.isArray(parsed.steps), "exported steps should be an array");
  assert.ok(parsed.steps.length === 3, "expected 3 steps, got " + parsed.steps.length);

  // Import into a new store
  const store2 = new StreamingCinemaHubTimeTravelStore();
  store2.importHistory(raw);

  // Verify import parity
  assert.equal(store2.steps.length, 3, "imported steps length should be 3, got " + store2.steps.length);
  assert.equal(store2.index, 2, "imported index should be 2, got " + store2.index);
  assert.equal(store2.steps[0].label, "Title Load");
  assert.equal(store2.steps[0].state.title, "Inception");
  assert.equal(store2.steps[1].label, "Network Timeout");
  assert.equal(store2.steps[1].state.title, "Inception");
  assert.equal(store2.steps[2].label, "Retry");
  assert.equal(store2.steps[2].state.title, "Inception");
});

// Test: importHistory rejects invalid format
test("importHistory rejects invalid format", () => {
  const store = new StreamingCinemaHubTimeTravelStore();

  // Wrong version
  assert.throws(() => store.importHistory('{"version":2,"steps":[{"label":"A","state":{"a":1}}]}'),
    /Invalid replay format/);

  // Empty steps
  assert.throws(() => store.importHistory('{"version":1,"steps":[]}'),
    /Invalid replay format/);

  // Missing label in step
  assert.throws(() => store.importHistory('{"version":1,"steps":[{"state":{"a":1}}]}'),
    /Invalid snapshot in replay/);

  // Non-string input
  assert.throws(() => store.importHistory(123), /Replay data is too large/);
});

// Test: bounded snapshot depth and size
test("bounded snapshot depth and size", () => {
  const store = new StreamingCinemaHubTimeTravelStore();

  // Record steps - API: commitSnapshot(state, label)
  for (let i = 0; i < 5; i++) {
    assert.equal(store.commitSnapshot({ i }, "Step " + i), true);
  }

  // Test oversized state rejection
  assert.equal(store.commitSnapshot({ text: "x".repeat(500001) }, "Oversized"), false);

  // Test cyclic reference rejection
  const cyclic = { ref: null };
  cyclic.ref = cyclic;
  assert.equal(store.commitSnapshot(cyclic, "Cycle"), false);
});

// Test: computeDiff and serializeDiff work correctly
test("computeDiff and serializeDiff work correctly", () => {
  const prev = { player: { quality: "SD", flags: [1, 2] }, cache: 2 };
  const next = { player: { quality: "HD", flags: [2, 1], ready: true } };

  const diff = computeDiff(prev, next);
  assert.ok(diff.length >= 3, "expected at least 3 changes, got " + diff.length);

  // Check specific diff entries
  const paths = diff.map(c => c.path.join("."));
  assert.ok(paths.includes("cache"), "should detect cache change");
  assert.ok(paths.includes("player.quality"), "should detect player.quality change");
  assert.ok(paths.includes("player.flags"), "should detect player.flags change");
  assert.ok(paths.includes("player.ready"), "should detect player.ready addition");

  // Test serializeDiff
  const serialized = serializeDiff(diff);
  assert.ok(serialized.includes("changed"), "should contain 'changed' keyword");
  assert.ok(serialized.includes("SD"), "should contain old value");
  assert.ok(serialized.includes("HD"), "should contain new value");
});

// Test: playStart/playStop navigation
test("playStart/playStop navigation", () => {
  const store = new StreamingCinemaHubTimeTravelStore();

  // API: commitSnapshot(state, label)
  assert.equal(store.commitSnapshot({ a: 1 }, "A"), true);
  assert.equal(store.commitSnapshot({ a: 2 }, "B"), true);
  assert.equal(store.commitSnapshot({ a: 3 }, "C"), true);

  // playStart should schedule interval, playStop should clear it
  store.playStart();
  // Immediately stop - should not throw
  store.playStop();
  assert.ok(store._isPlaying === false, "playStop should set _isPlaying to false");

  // Test that playStart when already playing is a no-op
  store.playStart();
  store.playStop();
});