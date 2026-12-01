import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DocsPortalSplitPane,
  LAYOUT_STORAGE_KEY,
  lineAndColumn,
  pointerToRatio,
  previewDispatchBody,
  snapToPoint
} from './split-layout.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value))
  };
}

// Enough of an element for initDrag: attributes plus real event dispatch.
function fakeHandle() {
  const handle = new EventTarget();
  handle.attrs = {};
  handle.setAttribute = (name, value) => { handle.attrs[name] = String(value); };
  return handle;
}

function keydown(key, extra = {}) {
  const event = new Event('keydown', { cancelable: true });
  return Object.assign(event, { key, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...extra });
}

const makePane = (options = {}) => new DocsPortalSplitPane(null, { storage: memoryStorage(), ...options });

describe('DocsPortalSplitPane', () => {
  it('setRatio keeps the split inside the min and max', () => {
    const split = makePane();
    assert.equal(split.setRatio(2), 20);
    assert.equal(split.setRatio(99), 80);
    assert.equal(split.setRatio('61.237'), 61.24);
    assert.equal(split.setRatio('wide'), 61.24);
  });

  it('snaps only when close to a snap point', () => {
    assert.equal(snapToPoint(52), 50);
    assert.equal(snapToPoint(44), 44);
    assert.ok(Math.abs(snapToPoint(31) - 100 / 3) < 1e-9);
    assert.equal(snapToPoint(77), 75);
    assert.equal(makePane().setRatio(27, { snap: true }), 25);
    assert.equal(makePane().setRatio(27), 27);
  });

  it('reads the pointer on the axis that matches the layout', () => {
    const rect = { left: 40, top: 100, width: 800, height: 400 };
    assert.equal(pointerToRatio(240, 0, rect, 'horizontal'), 25);
    assert.equal(pointerToRatio(0, 400, rect, 'vertical'), 75);
    assert.equal(pointerToRatio(5, 5, { left: 0, top: 0, width: 0, height: 0 }), 50);
  });

  it('arrow keys, Shift, Home and End resize by keyboard', () => {
    const split = makePane();
    assert.equal(split.handleKey('ArrowRight'), true);
    assert.equal(split.ratio, 55);
    split.handleKey('ArrowUp', { shift: true });
    assert.equal(split.ratio, 45);
    split.handleKey('ArrowDown');
    assert.equal(split.ratio, 50);
    split.handleKey('End');
    assert.equal(split.ratio, 80);
    split.handleKey('Home');
    assert.equal(split.ratio, 20);
    assert.equal(split.handleKey('x'), false);
  });

  it('Enter collapses the first pane and brings the old split back', () => {
    const split = makePane({ ratio: 35 });
    split.handleKey('Enter');
    assert.equal(split.collapsed, 'first');
    assert.equal(split.visibleRatio, 0);
    split.handleKey('Enter');
    assert.equal(split.collapsed, null);
    assert.equal(split.visibleRatio, 35);
  });

  it('collapsing the second pane and pressing an arrow expands it again', () => {
    const split = makePane({ ratio: 60 });
    assert.equal(split.toggleCollapse('second'), 'second');
    assert.equal(split.visibleRatio, 100);
    split.handleKey('ArrowLeft');
    assert.equal(split.collapsed, null);
    assert.equal(split.ratio, 80);
    assert.equal(split.toggleCollapse('both'), null);
  });

  it('toggleOrientation flips the layout and narrow screens always stack', () => {
    const split = makePane();
    assert.equal(split.toggleOrientation(), 'vertical');
    assert.equal(split.layout, 'vertical');
    assert.equal(split.toggleOrientation(), 'horizontal');
    split.setNarrow(true);
    assert.equal(split.orientation, 'horizontal');
    assert.equal(split.layout, 'vertical');
  });

  it('saveLayoutState and loadLayoutState round trip', () => {
    const storage = memoryStorage();
    const split = makePane({ storage });
    split.setRatio(30);
    split.toggleOrientation();
    split.toggleCollapse('first');
    assert.equal(split.saveLayoutState(), true);
    assert.deepEqual(JSON.parse(storage.data.get(LAYOUT_STORAGE_KEY)), { ratio: 30, orientation: 'vertical', collapsed: 'first' });

    const restored = makePane({ storage });
    assert.equal(restored.loadLayoutState(), true);
    assert.equal(restored.ratio, 30);
    assert.equal(restored.orientation, 'vertical');
    assert.equal(restored.collapsed, 'first');
  });

  it('ignores broken saved data and survives storage errors', () => {
    const broken = makePane({ storage: memoryStorage({ [LAYOUT_STORAGE_KEY]: '{oops' }) });
    assert.equal(broken.loadLayoutState(), false);
    assert.equal(broken.ratio, 50);

    const odd = makePane({ storage: memoryStorage({ [LAYOUT_STORAGE_KEY]: '{"ratio":95,"orientation":"diagonal","collapsed":"all"}' }) });
    assert.equal(odd.loadLayoutState(), true);
    assert.equal(odd.ratio, 80);
    assert.equal(odd.orientation, 'horizontal');
    assert.equal(odd.collapsed, null);

    const full = makePane({ storage: { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } } });
    assert.equal(full.saveLayoutState(), false);
    assert.equal(makePane({ storage: null }).saveLayoutState(), false);
    assert.equal(makePane({ storage: null }).loadLayoutState(), false);
  });

  it('initDrag turns the handle into a keyboard separator with live aria values', () => {
    const storage = memoryStorage();
    const handle = fakeHandle();
    const split = makePane({ storage, paneNames: ['Request body', 'Preview'] });
    split.initDrag(handle);
    assert.equal(handle.attrs.role, 'separator');
    assert.equal(handle.attrs.tabindex, '0');
    assert.equal(handle.attrs['aria-valuenow'], '50');
    assert.equal(handle.attrs['aria-orientation'], 'vertical');

    const event = keydown('ArrowLeft', { shiftKey: true });
    handle.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
    assert.equal(handle.attrs['aria-valuenow'], '40');
    assert.equal(handle.attrs['aria-valuetext'], 'Request body 40%, Preview 60%');
    assert.equal(JSON.parse(storage.data.get(LAYOUT_STORAGE_KEY)).ratio, 40);

    const withCtrl = keydown('ArrowLeft', { ctrlKey: true });
    handle.dispatchEvent(withCtrl);
    assert.equal(withCtrl.defaultPrevented, false);
    assert.equal(split.ratio, 40);

    handle.dispatchEvent(keydown('Enter'));
    assert.equal(handle.attrs['aria-valuenow'], '0');
    split.toggleOrientation();
    assert.equal(handle.attrs['aria-orientation'], 'horizontal');
    handle.dispatchEvent(new Event('dblclick'));
    assert.equal(handle.attrs['aria-valuenow'], '50');
    assert.equal(split.collapsed, null);
  });
});

describe('previewDispatchBody', () => {
  it('accepts the documented dispatch body and builds a cURL command', () => {
    const body = '{"agent_id":"rag-worker-01","prompt":"It\'s fine","max_tokens":512,"temperature":1,"stream":true,"metadata":{}}';
    const preview = previewDispatchBody(body);
    assert.equal(preview.ok, true);
    assert.deepEqual(preview.problems, []);
    assert.equal(preview.fields.length, 6);
    assert.equal(preview.bytes, body.length);
    assert.match(preview.curl, /^curl -X POST https:\/\/api\.prisma\.io\/v1\/agents\/dispatch/);
    assert.match(preview.curl, /\$PRISMA_API_KEY/);
    // The single quote in the prompt has to be escaped for the shell.
    assert.ok(preview.curl.includes(`"prompt":"It'\\''s fine"`));
  });

  it('reports missing, mistyped and unknown fields', () => {
    const preview = previewDispatchBody('{"prompt":"  ","max_tokens":1.5,"stream":"yes","priority":3}');
    assert.equal(preview.ok, true);
    assert.deepEqual(preview.problems, [
      'Missing required field "agent_id".',
      '"max_tokens" should be an integer, got number.',
      '"stream" should be a boolean, got string.',
      '"priority" is not in the documented dispatch fields.',
      '"prompt" is empty.'
    ]);
    const priority = preview.fields.find((field) => field.key === 'priority');
    assert.equal(priority.documented, false);
  });

  it('points at the line and column of a JSON syntax error when it can', () => {
    const preview = previewDispatchBody('{\n  "agent_id": "a",\n  "prompt": "b",\n}');
    assert.equal(preview.ok, false);
    assert.equal(preview.curl, '');
    assert.equal(preview.line, 4);
    assert.equal(preview.column, 1);
    assert.doesNotMatch(preview.error, /position|\(line/, 'the engine position is replaced by ours');
    assert.equal(previewDispatchBody('').error, 'The body is empty.');
    assert.equal(previewDispatchBody('[1, 2]').error, 'The body must be a JSON object.');
  });

  it('counts payload size in UTF-8 bytes', () => {
    assert.equal(previewDispatchBody('{"agent_id":"é","prompt":"x"}').bytes, 30);
  });

  it('lineAndColumn maps an offset to a 1-based position', () => {
    assert.deepEqual(lineAndColumn('ab\ncd\nef', 0), { line: 1, column: 1 });
    assert.deepEqual(lineAndColumn('ab\ncd\nef', 4), { line: 2, column: 2 });
    assert.deepEqual(lineAndColumn('ab\ncd\nef', 6), { line: 3, column: 1 });
  });
});
