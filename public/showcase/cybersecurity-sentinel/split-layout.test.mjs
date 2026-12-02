import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  analyzeLog,
  classifyMessage,
  CybersecuritySentinelSplitPane,
  parseLogLine,
  pointerToRatio,
  SAMPLE_LOG,
  snapToNearest,
  STORAGE_KEY,
} from './split-layout.js';

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)) };
}

// Bare minimum of an element for initDrag: attributes plus real event dispatch.
function fakeElement() {
  const element = new EventTarget();
  element.attrs = {};
  element.setAttribute = (name, value) => { element.attrs[name] = String(value); };
  return element;
}

const keydown = (key, extra = {}) => Object.assign(new Event('keydown', { cancelable: true }), { key, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...extra });
const make = (options = {}) => new CybersecuritySentinelSplitPane(null, { storage: memoryStorage(), ...options });

test('setRatio clamps to the limits, rounds, and ignores junk', () => {
  const pane = make();
  assert.equal(pane.setRatio(2), 15);
  assert.equal(pane.setRatio(99), 85);
  assert.equal(pane.setRatio(33.336), 33.34);
  assert.equal(pane.setRatio('wide'), 33.34);
  assert.equal(pane.setRatio(null), 33.34);
  assert.equal(pane.setRatio('60'), 60);
});

test('snapping only grabs values close to 25, 50 or 75', () => {
  assert.equal(snapToNearest(52), 50);
  assert.equal(snapToNearest(46), 46);
  assert.equal(snapToNearest(77.9), 75);
  assert.equal(snapToNearest(60, [50, 62], 5), 62, 'the closer point wins');
  assert.equal(make().setRatio(23, { snap: true }), 25);
  assert.equal(make().setRatio(23), 23);
});

test('pointerToRatio uses x side by side and y when stacked', () => {
  const rect = { left: 40, top: 100, width: 800, height: 400 };
  assert.equal(pointerToRatio({ x: 240, y: 0 }, rect, 'side'), 25);
  assert.equal(pointerToRatio({ x: 0, y: 400 }, rect, 'stacked'), 75);
  assert.equal(pointerToRatio({ x: 5, y: 5 }, { left: 0, top: 0, width: 0, height: 0 }), 50);
});

test('arrow keys move 5%, Shift moves 1%, Home and End hit the limits', () => {
  const pane = make();
  pane.handleKey('ArrowRight');
  assert.equal(pane.ratio, 55);
  pane.handleKey('ArrowLeft', { shift: true });
  assert.equal(pane.ratio, 54);
  pane.handleKey('ArrowUp');
  assert.equal(pane.ratio, 49);
  pane.handleKey('ArrowDown');
  assert.equal(pane.ratio, 54);
  pane.handleKey('Home');
  assert.equal(pane.ratio, 15);
  pane.handleKey('End');
  assert.equal(pane.ratio, 85);
  assert.equal(pane.handleKey('Tab'), false);
});

test('Enter hides the primary pane and brings the old split back', () => {
  const pane = make({ ratio: 40 });
  pane.handleKey('Enter');
  assert.equal(pane.hidden, 'primary');
  assert.equal(pane.visibleRatio, 0);
  pane.handleKey('Enter');
  assert.equal(pane.hidden, null);
  assert.equal(pane.visibleRatio, 40);
  pane.togglePane('secondary');
  assert.equal(pane.visibleRatio, 100);
  pane.handleKey('ArrowLeft');
  assert.equal(pane.hidden, null, 'moving the divider shows the pane again');
  assert.equal(pane.ratio, 85);
  assert.equal(pane.togglePane('sideways'), null);
});

test('toggleOrientation flips the layout, a narrow screen forces a stack', () => {
  const pane = make();
  assert.equal(pane.toggleOrientation(), 'stacked');
  assert.equal(pane.toggleOrientation(), 'side');
  pane.setForcedStack(true);
  assert.equal(pane.layout, 'side');
  assert.equal(pane.activeLayout, 'stacked');
});

test('saveLayoutState and restoreLayoutState round trip through storage', () => {
  const storage = memoryStorage();
  const first = make({ storage });
  first.setRatio(64);
  first.toggleOrientation();
  first.togglePane('secondary');
  assert.equal(first.saveLayoutState(), true);
  assert.deepEqual(JSON.parse(storage.map.get(STORAGE_KEY)), { ratio: 64, layout: 'stacked', hidden: 'secondary' });

  const second = make({ storage });
  assert.equal(second.restoreLayoutState(), true);
  assert.equal(second.ratio, 64);
  assert.equal(second.layout, 'stacked');
  assert.equal(second.hidden, 'secondary');
});

test('broken or hostile saved data is ignored and storage errors never throw', () => {
  const pane = make({ storage: memoryStorage({ [STORAGE_KEY]: '{not json' }) });
  assert.equal(pane.restoreLayoutState(), false);
  const odd = make({ storage: memoryStorage({ [STORAGE_KEY]: JSON.stringify({ ratio: 400, layout: 'diagonal', hidden: 'both' }) }) });
  assert.equal(odd.restoreLayoutState(), true);
  assert.deepEqual([odd.ratio, odd.layout, odd.hidden], [85, 'side', null]);
  const throwing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); } };
  const locked = make({ storage: throwing });
  assert.equal(locked.saveLayoutState(), false);
  assert.equal(locked.restoreLayoutState(), false);
  assert.equal(make({ storage: null }).saveLayoutState(), false);
});

test('initDrag wires the separator: role, aria values and keys', () => {
  const storage = memoryStorage();
  const pane = make({ storage, names: ['Logs', 'Detail'] });
  const handle = fakeElement();
  pane.initDrag(handle);
  assert.equal(handle.attrs.role, 'separator');
  assert.equal(handle.attrs.tabindex, '0');
  assert.equal(handle.attrs['aria-valuenow'], '50');
  assert.equal(handle.attrs['aria-orientation'], 'vertical');

  const event = keydown('End');
  handle.dispatchEvent(event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(handle.attrs['aria-valuenow'], '85');
  assert.equal(handle.attrs['aria-valuetext'], 'Logs 85%, Detail 15%');
  assert.equal(JSON.parse(storage.map.get(STORAGE_KEY)).ratio, 85, 'keyboard moves are saved');

  const withCtrl = keydown('Home', { ctrlKey: true });
  handle.dispatchEvent(withCtrl);
  assert.equal(withCtrl.defaultPrevented, false);
  assert.equal(pane.ratio, 85);

  pane.toggleOrientation();
  assert.equal(handle.attrs['aria-orientation'], 'horizontal');
  handle.dispatchEvent(new Event('dblclick'));
  assert.equal(handle.attrs['aria-valuenow'], '50');
});

test('log lines are split into time, host, process, address and user', () => {
  const failed = parseLogLine(SAMPLE_LOG[0]);
  assert.deepEqual(
    [failed.time, failed.host, failed.process, failed.pid, failed.ip, failed.user, failed.category],
    ['2026-11-30T22:14:01Z', 'bastion-01', 'sshd', '2211', '203.0.113.42', 'root', 'Failed login'],
  );
  const firewall = parseLogLine(SAMPLE_LOG[5]);
  assert.deepEqual([firewall.process, firewall.pid, firewall.ip, firewall.port, firewall.severity], ['kernel', null, '192.0.2.88', 3389, 'low']);
  const sudo = parseLogLine(SAMPLE_LOG[4]);
  assert.deepEqual([sudo.user, sudo.category], ['deploy', 'Privileged command']);
  const shell = parseLogLine(SAMPLE_LOG[9]);
  assert.deepEqual([shell.ip, shell.user, shell.severity], ['203.0.113.42', 'www-data', 'critical']);
  const junk = parseLogLine('   just some words');
  assert.deepEqual([junk.time, junk.message, junk.category], [null, 'just some words', 'Other']);
});

test('classification picks the most serious matching rule', () => {
  assert.equal(classifyMessage('GET /static/../../etc/passwd').category, 'Path traversal probe');
  assert.equal(classifyMessage('nc -e /bin/sh 192.0.2.1 9001').severity, 'critical');
  assert.equal(classifyMessage('Invalid user admin from 192.0.2.4').severity, 'medium');
  assert.equal(classifyMessage('Server listening on 0.0.0.0 port 22.').category, 'Other');
});

test('a login that works after repeated failures from the same address is raised to high', () => {
  const entries = analyzeLog(SAMPLE_LOG);
  const lateLogin = entries[8];
  assert.equal(lateLogin.category, 'Successful login');
  assert.equal(lateLogin.failedBefore, 3);
  assert.equal(lateLogin.severity, 'high');
  assert.match(lateLogin.note, /after 3 failed attempts/);
  assert.equal(entries[3].severity, 'info', 'a clean key login from another address stays info');
  assert.equal(entries[2].note, 'Failed login 3 from 203.0.113.42 in this log.');
  assert.equal(entries[0].sameIp, 6);
});
