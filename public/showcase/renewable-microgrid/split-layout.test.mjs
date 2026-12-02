import test from 'node:test';
import assert from 'node:assert/strict';
import { RenewableMicrogridSplitPane } from './split-layout.js';

test('RenewableMicrogridSplitPane - setRatio clamps values within [15, 85]', () => {
  const pane = new RenewableMicrogridSplitPane('test-key-' + Date.now());
  assert.equal(pane.setRatio(10), 15);
  assert.equal(pane.setRatio(95), 85);
  assert.equal(pane.setRatio(42), 42);
});

test('RenewableMicrogridSplitPane - toggleOrientation switches between horizontal and vertical', () => {
  const pane = new RenewableMicrogridSplitPane('test-key-' + Date.now());
  assert.equal(pane.getOrientation(), 'horizontal');

  assert.equal(pane.toggleOrientation(), 'vertical');
  assert.equal(pane.toggleOrientation(), 'horizontal');
});

test('RenewableMicrogridSplitPane - saves and retrieves ratio state', () => {
  const pane = new RenewableMicrogridSplitPane('test-key-' + Date.now());
  pane.setRatio(65);
  assert.equal(pane.getRatio(), 65);
});
