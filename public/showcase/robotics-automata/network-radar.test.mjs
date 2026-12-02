import test from 'node:test';
import assert from 'node:assert/strict';
import { RoboticsAutomataNetworkRadar } from './network-radar.js';

test('RoboticsAutomataNetworkRadar - getStatus categorizes latency correctly', () => {
  const radar = new RoboticsAutomataNetworkRadar();
  assert.equal(radar.getStatus(45), 'online');
  assert.equal(radar.getStatus(150), 'slow');
  assert.equal(radar.getStatus(450), 'offline');
  assert.equal(radar.getStatus(NaN), 'offline');
});

test('RoboticsAutomataNetworkRadar - calculateJitter measures mean difference between samples', () => {
  const radar = new RoboticsAutomataNetworkRadar();
  assert.equal(radar.calculateJitter([50]), 0);
  assert.equal(radar.calculateJitter([40, 50, 40]), 10);
});

test('RoboticsAutomataNetworkRadar - recordSample clamps to maximum buffer size', () => {
  const radar = new RoboticsAutomataNetworkRadar();
  for (let i = 0; i < 30; i++) radar.recordSample(i);
  assert.equal(radar.samples.length, radar.maxSamples);
});
