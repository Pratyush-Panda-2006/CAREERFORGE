import test from 'node:test';
import assert from 'node:assert/strict';
import { DefiYieldMatrixSplitPane } from './split-layout.js';

test('DefiYieldMatrixSplitPane - setRatio clamps values within [15, 85]', () => {
  const pane = new DefiYieldMatrixSplitPane('test-key-' + Date.now());
  assert.equal(pane.setRatio(10), 15);
  assert.equal(pane.setRatio(95), 85);
  assert.equal(pane.setRatio(42), 42);
});

test('DefiYieldMatrixSplitPane - toggleOrientation switches between horizontal and vertical', () => {
  const pane = new DefiYieldMatrixSplitPane('test-key-' + Date.now());
  assert.equal(pane.getOrientation(), 'horizontal');

  assert.equal(pane.toggleOrientation(), 'vertical');
  assert.equal(pane.toggleOrientation(), 'horizontal');
});

test('DefiYieldMatrixSplitPane - saves and retrieves ratio state', () => {
  const pane = new DefiYieldMatrixSplitPane('test-key-' + Date.now());
  pane.setRatio(65);
  assert.equal(pane.getRatio(), 65);
});
