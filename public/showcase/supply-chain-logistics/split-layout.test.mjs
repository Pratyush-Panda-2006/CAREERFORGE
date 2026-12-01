import test from 'node:test';
import assert from 'node:assert/strict';
import { SupplyChainLogisticsSplitPane } from './split-layout.js';

test('SupplyChainLogisticsSplitPane - setRatio clamps values within [15, 85]', () => {
  const pane = new SupplyChainLogisticsSplitPane('test-key-' + Date.now());
  assert.equal(pane.setRatio(10), 15);
  assert.equal(pane.setRatio(95), 85);
  assert.equal(pane.setRatio(42), 42);
});

test('SupplyChainLogisticsSplitPane - toggleOrientation switches between horizontal and vertical', () => {
  const pane = new SupplyChainLogisticsSplitPane('test-key-' + Date.now());
  assert.equal(pane.getOrientation(), 'horizontal');

  assert.equal(pane.toggleOrientation(), 'vertical');
  assert.equal(pane.toggleOrientation(), 'horizontal');
});

test('SupplyChainLogisticsSplitPane - saves and retrieves ratio state', () => {
  const pane = new SupplyChainLogisticsSplitPane('test-key-' + Date.now());
  pane.setRatio(65);
  assert.equal(pane.getRatio(), 65);
});
