import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DroneDeliverySkywayFenwickTree,
  SKYWAY_BIT_PRESETS,
  formatLowbitBinary,
  parseNumberList,
  mountFenwickTreeApp,
} from './fenwick-bit-tree.js';

function naivePrefixSums(arr) {
  const prefix = [0];
  let running = 0;
  for (let i = 0; i < arr.length; i += 1) {
    running += arr[i];
    prefix.push(running);
  }
  return prefix;
}

function assertFenwickInvariants(bit, expectedArray) {
  assert.equal(bit.size, expectedArray.length);
  const tree = bit.getTree();
  const values = bit.getValues();

  assert.equal(tree.length, expectedArray.length + 1);
  assert.equal(tree[0], 0, '1-based sentinel tree[0] must remain 0');
  assert.equal(bit.values[0], 0, '1-based sentinel values[0] must remain 0');
  assert.deepEqual(values, expectedArray);

  for (let i = 1; i <= bit.size; i += 1) {
    const lowbit = i & -i;
    assert.equal(DroneDeliverySkywayFenwickTree.lowbit(i), lowbit);
    const start = i - lowbit + 1;
    let blockSum = 0;
    for (let k = start; k <= i; k += 1) {
      blockSum += expectedArray[k - 1];
    }
    assert.equal(
      tree[i],
      blockSum,
      `BIT[${i}] must equal sum of [${start}..${i}] (${blockSum}), got ${tree[i]}`,
    );
  }
}

function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('DroneDeliverySkywayFenwickTree — 1-Based Indexing & Guard Invariants', () => {
  test('maintains 1-based sentinel and lowbit block invariants after construction', () => {
    const arr = [3, 2, -1, 6, 5, 4, -3, 3];
    const bit = new DroneDeliverySkywayFenwickTree();
    bit.build(arr);

    assertFenwickInvariants(bit, arr);
    assert.equal(bit.prefixSum(0), 0);
    assert.equal(bit.prefixSum(-5), 0);
    assert.equal(bit.prefixSum(99), 19);
    assert.equal(bit.totalSum(), 19);

    const direct = new DroneDeliverySkywayFenwickTree(arr);
    assert.deepEqual(direct.getTree(), bit.getTree());

    const zeroFilled = new DroneDeliverySkywayFenwickTree(5);
    assertFenwickInvariants(zeroFilled, [0, 0, 0, 0, 0]);
  });

  test('enforces strict 1-based bounds and validates numeric inputs', () => {
    const bit = new DroneDeliverySkywayFenwickTree([10, 20, 30]);

    assert.throws(() => bit.update(0, 5), RangeError);
    assert.throws(() => bit.update(-1, 5), RangeError);
    assert.throws(() => bit.update(4, 5), RangeError);
    assert.throws(() => bit.update(1.5, 5), RangeError);

    assert.throws(() => bit.pointValue(0), RangeError);
    assert.throws(() => bit.pointValue(4), RangeError);
    assert.throws(() => bit.setValue(0, 100), RangeError);
    assert.throws(() => bit.setValue(4, 100), RangeError);

    assert.throws(() => bit.update(2, Number.NaN), TypeError);
    assert.throws(() => bit.update(2, Number.POSITIVE_INFINITY), TypeError);
    assert.throws(() => bit.update(2, '5'), TypeError);

    assert.throws(() => bit.prefixSum(1.2), RangeError);
    assert.throws(() => bit.rangeSum(1.5, 2), RangeError);
    assert.throws(() => bit.rangeSum(1, Number.NaN), RangeError);

    assert.throws(() => bit.build('not-an-array'), TypeError);
    assert.throws(() => bit.build([1, Number.NaN, 3]), TypeError);
    assert.throws(() => new DroneDeliverySkywayFenwickTree(-3), RangeError);
    assert.throws(() => new DroneDeliverySkywayFenwickTree(2.5), RangeError);
    assert.throws(() => DroneDeliverySkywayFenwickTree.lowbit(0), RangeError);
  });

  test('handles empty trees cleanly without off-by-one crashes', () => {
    const bit = new DroneDeliverySkywayFenwickTree();
    bit.build([]);

    assertFenwickInvariants(bit, []);
    assert.equal(bit.prefixSum(0), 0);
    assert.equal(bit.prefixSum(10), 0);
    assert.equal(bit.rangeSum(1, 5), 0);
    assert.equal(bit.totalSum(), 0);
    assert.deepEqual(bit.getCellDescriptors(), []);
    assert.throws(() => bit.update(1, 1), RangeError);

    // Negative zero inputs normalize cleanly to +0
    const negZeroBit = new DroneDeliverySkywayFenwickTree([-0, -0]);
    assert.ok(Object.is(negZeroBit.prefixSum(2), 0));
    assert.ok(Object.is(negZeroBit.rangeSum(1, 2), 0));
  });
});

describe('DroneDeliverySkywayFenwickTree — Sequential Point Updates & Range Queries', () => {
  test('matches naive prefix sums and all [L, R] range sums across sequential point updates', () => {
    const initial = [3, 2, -1, 6, 5, 4, -3, 3, 7, -4, 8, 2];
    const naive = [...initial];
    const bit = new DroneDeliverySkywayFenwickTree();
    bit.build(initial);

    const assertExhaustiveParity = () => {
      assertFenwickInvariants(bit, naive);
      const pref = naivePrefixSums(naive);

      assert.equal(bit.prefixSum(0), 0);
      for (let k = 1; k <= naive.length; k += 1) {
        assert.equal(bit.prefixSum(k), pref[k], `prefixSum(${k}) parity mismatch`);
        assert.equal(bit.pointValue(k), naive[k - 1]);
        assert.equal(bit.rangeSum(k, k), naive[k - 1]);
      }

      for (let l = 1; l <= naive.length; l += 1) {
        for (let r = l; r <= naive.length; r += 1) {
          assert.equal(
            bit.rangeSum(l, r),
            pref[r] - pref[l - 1],
            `rangeSum(${l}, ${r}) parity mismatch`,
          );
        }
      }
    };

    assertExhaustiveParity();

    const mutations = [
      [1, 5],
      [3, -4],
      [8, 12],
      [12, -9],
      [4, 0],
      [6, 7],
      [1, -3],
    ];

    for (const [idx, delta] of mutations) {
      bit.update(idx, delta);
      naive[idx - 1] += delta;
      assertExhaustiveParity();
    }

    bit.setValue(5, 42);
    naive[4] = 42;
    assertExhaustiveParity();
  });

  test('handles edge-case range bounds (inverted, disjoint, partially out-of-bounds)', () => {
    const bit = new DroneDeliverySkywayFenwickTree([5, 10, 15, 20]);

    assert.equal(bit.rangeSum(3, 2), 0);
    assert.equal(bit.rangeSum(-4, 0), 0);
    assert.equal(bit.rangeSum(5, 9), 0);
    assert.equal(bit.rangeSum(0, 2), 15);
    assert.equal(bit.rangeSum(3, 99), 35);
    assert.equal(bit.rangeSum(-10, 100), 50);
  });

  test('O(n) build matches O(n log n) sequential updates identically', () => {
    const data = [14, -8, 19, 6, 11, -23, 5, 17, 9, 12, 7, 15, -3, 8, 4];
    const fast = new DroneDeliverySkywayFenwickTree();
    fast.build(data);

    const viaUpdates = new DroneDeliverySkywayFenwickTree(data.length);
    for (let i = 0; i < data.length; i += 1) {
      viaUpdates.update(i + 1, data[i]);
    }

    assert.deepEqual(fast.getTree(), viaUpdates.getTree());
    assert.deepEqual(fast.getValues(), viaUpdates.getValues());
  });

  test('maintains 100% parity against naive prefix sums across 400 randomized operations (n = 128)', () => {
    const rng = createRng(0x7169cafe);
    const n = 128;
    const naive = Array.from({ length: n }, () => Math.floor(rng() * 201) - 100);
    const bit = new DroneDeliverySkywayFenwickTree(naive);

    for (let step = 0; step < 400; step += 1) {
      const op = step % 4;
      if (op === 0) {
        const idx = 1 + Math.floor(rng() * n);
        const delta = Math.floor(rng() * 101) - 50;
        bit.update(idx, delta);
        naive[idx - 1] += delta;
      } else if (op === 1) {
        const idx = 1 + Math.floor(rng() * n);
        const target = Math.floor(rng() * 301) - 150;
        bit.setValue(idx, target);
        naive[idx - 1] = target;
      } else if (op === 2) {
        const k = Math.floor(rng() * (n + 4));
        const capped = Math.min(k, n);
        let expected = 0;
        for (let i = 0; i < capped; i += 1) expected += naive[i];
        assert.equal(bit.prefixSum(k), expected);
      } else {
        const a = 1 + Math.floor(rng() * n);
        const b = 1 + Math.floor(rng() * n);
        const l = Math.min(a, b);
        const r = Math.max(a, b);
        let expected = 0;
        for (let i = l - 1; i < r; i += 1) expected += naive[i];
        assert.equal(bit.rangeSum(l, r), expected);
      }
    }

    assertFenwickInvariants(bit, naive);
  });
});

describe('DroneDeliverySkywayFenwickTree — Lowbit Trace & Utilities', () => {
  test('computes accurate lowbit descriptors, update chains, and range cancellation traces', () => {
    const bit = new DroneDeliverySkywayFenwickTree([3, 2, -1, 6, 5, 4, -3, 3]);
    const descriptors = bit.getCellDescriptors();

    assert.equal(descriptors.length, 8);
    assert.deepEqual(descriptors[0], {
      index: 1,
      bitWidth: 4,
      binary: '0001',
      lowbit: 1,
      lowbitBinary: '0001',
      rangeStart: 1,
      rangeEnd: 1,
      bitValue: 3,
      rawValue: 3,
      parent: 2,
      children: [],
    });
    assert.equal(descriptors[7].rangeStart, 1);
    assert.equal(descriptors[7].rangeEnd, 8);
    assert.equal(descriptors[7].lowbit, 8);
    assert.equal(descriptors[7].parent, null);
    assert.deepEqual(descriptors[7].children, [4, 6, 7]);

    const updTrace = bit.applyUpdateWithTrace(3, 4);
    assert.deepEqual(updTrace.touchedIndices, [3, 4, 8]);
    assert.equal(updTrace.beforeRawValue, -1);
    assert.equal(updTrace.afterRawValue, 3);
    assert.equal(bit.rangeSum(2, 6), 20);

    // rangeSum(6, 7) -> prefix(7) visits [7, 6, 4], prefix(5) visits [5, 4]; #4 cancels
    const rTrace = bit.getRangeTrace(6, 7);
    assert.equal(rTrace.rangeSum, bit.rangeSum(6, 7));
    assert.deepEqual(rTrace.cancelledIndices, [4]);
    assert.deepEqual(rTrace.addIndices, [7, 6]);
    assert.deepEqual(rTrace.subtractIndices, [5]);
  });

  test('parses delimited number lists and splits lowbit binary digits cleanly', () => {
    assert.deepEqual(parseNumberList('3, 2, -1; 6  5'), {
      ok: true,
      values: [3, 2, -1, 6, 5],
      error: '',
    });
    assert.deepEqual(parseNumberList('   '), {
      ok: true,
      values: [],
      error: '',
    });
    const invalid = parseNumberList('10, drone, 20');
    assert.equal(invalid.ok, false);
    assert.match(invalid.error, /drone/);

    assert.deepEqual(formatLowbitBinary(12, 4), {
      full: '1100',
      prefix: '1',
      lowbitDigit: '1',
      trailing: '00',
    });
  });
});

describe('DroneDeliverySkywayFenwickTree — Interactive Workbench DOM Integration', () => {
  class MockElement {
    constructor(tagName) {
      this.tagName = String(tagName).toUpperCase();
      this.id = '';
      this.className = '';
      this.type = '';
      this.value = '';
      this.textContent = '';
      this.hidden = false;
      this.max = '';
      this.style = {};
      this.dataset = {};
      this.children = [];
      this.attributes = new Map();
      this.listeners = new Map();
      this.classList = {
        add: (...names) => {
          const current = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const n of names) current.add(n);
          this.className = Array.from(current).join(' ');
        },
        remove: (...names) => {
          const drop = new Set(names);
          this.className = this.className
            .split(/\s+/)
            .filter((n) => n && !drop.has(n))
            .join(' ');
        },
        toggle: (name, force) => {
          const current = new Set(this.className.split(/\s+/).filter(Boolean));
          const shouldAdd = force === undefined ? !current.has(name) : Boolean(force);
          if (shouldAdd) current.add(name);
          else current.delete(name);
          this.className = Array.from(current).join(' ');
        },
        contains: (name) => this.className.split(/\s+/).includes(name),
      };
    }

    setAttribute(key, val) {
      this.attributes.set(key, String(val));
    }

    append(...nodes) {
      for (const node of nodes) {
        if (node && node.tagName === 'FRAGMENT') {
          this.children.push(...node.children);
        } else if (node) {
          this.children.push(node);
        }
      }
    }

    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    }

    addEventListener(event, handler) {
      if (!this.listeners.has(event)) {
        this.listeners.set(event, []);
      }
      this.listeners.get(event).push(handler);
    }

    dispatch(event) {
      for (const handler of this.listeners.get(event) ?? []) {
        handler({ target: this, currentTarget: this });
      }
    }
  }

  function createMockDocument() {
    const ids = [
      'arr-input', 'build-btn', 'reset-btn', 'clear-btn',
      'upd-idx', 'upd-delta', 'upd-btn',
      'prefix-idx', 'prefix-btn',
      'q-l', 'q-r', 'query-btn',
      'bit-status', 'metric-size', 'metric-total', 'metric-lowbit',
      'metric-depth', 'metric-result', 'raw-array-grid', 'bit-grid',
      'bitmask-bars', 'bitmask-scale', 'trace-summary', 'trace-list',
      'overflow-notice',
    ];
    const byId = new Map(ids.map((id) => {
      const el = new MockElement('div');
      el.id = id;
      return [id, el];
    }));
    const presets = Object.keys(SKYWAY_BIT_PRESETS).map((key) => {
      const btn = new MockElement('button');
      btn.dataset.preset = key;
      return btn;
    });

    return {
      byId,
      presets,
      getElementById: (id) => byId.get(id) ?? null,
      querySelectorAll: (selector) => (selector === '[data-preset]' ? presets : []),
      createElement: (tag) => new MockElement(tag),
      createDocumentFragment: () => new MockElement('fragment'),
    };
  }

  test('mounts app, runs build/update/prefix/range interactions, and highlights bitmask bars', () => {
    const doc = createMockDocument();
    const bit = mountFenwickTreeApp(doc);

    assert.ok(bit instanceof DroneDeliverySkywayFenwickTree);
    assert.equal(doc.byId.get('metric-size').textContent, '8');
    assert.equal(doc.byId.get('metric-total').textContent, '19');
    assert.equal(doc.byId.get('bit-grid').children.length, 8);
    assert.equal(doc.byId.get('bitmask-bars').children.length, 8);
    assert.equal(doc.byId.get('bitmask-scale').children.length, 8);

    // Point Add at index 3 (+4) -> touches #3, #4, #8
    doc.byId.get('upd-idx').value = '3';
    doc.byId.get('upd-delta').value = '4';
    doc.byId.get('upd-btn').dispatch('click');

    assert.equal(doc.byId.get('metric-total').textContent, '23');
    assert.equal(doc.byId.get('metric-result').textContent, 'A[3] = 3');
    const bitCellsAfterUpdate = doc.byId.get('bit-grid').children;
    assert.ok(bitCellsAfterUpdate[2].classList.contains('is-update-path'));
    assert.ok(bitCellsAfterUpdate[3].classList.contains('is-update-path'));
    assert.ok(bitCellsAfterUpdate[7].classList.contains('is-update-path'));
    assert.ok(!bitCellsAfterUpdate[0].classList.contains('is-update-path'));

    // Range Sum [2, 6] -> 2 + 3 + 6 + 5 + 4 = 20
    doc.byId.get('q-l').value = '2';
    doc.byId.get('q-r').value = '6';
    doc.byId.get('query-btn').dispatch('click');
    assert.equal(doc.byId.get('metric-result').textContent, '20');
    assert.ok(doc.byId.get('bit-status').textContent.includes('rangeSum(2, 6) = 20'));

    // Prefix Sum [1..5] -> 3 + 2 + 3 + 6 + 5 = 19
    doc.byId.get('prefix-idx').value = '5';
    doc.byId.get('prefix-btn').dispatch('click');
    assert.equal(doc.byId.get('metric-result').textContent, '19');

    // Invalid input raises visible status error without crashing
    doc.byId.get('arr-input').value = '1, bad-token, 3';
    doc.byId.get('build-btn').dispatch('click');
    assert.ok(doc.byId.get('bit-status').classList.contains('is-error'));
    assert.equal(bit.size, 8);

    // Blank point-delta input rejects instead of silently coercing '' to 0
    doc.byId.get('upd-delta').value = '';
    doc.byId.get('upd-btn').dispatch('click');
    assert.ok(doc.byId.get('bit-status').classList.contains('is-error'));

    // Clicking a BIT cell inspects its lowbit responsibility and propagation path
    doc.byId.get('bit-grid').children[2].dispatch('click');
    assert.ok(doc.byId.get('bit-status').textContent.includes('Selected index #3'));
    assert.ok(doc.byId.get('bit-grid').children[3].classList.contains('is-update-path'));

    // Preset switch updates to 16-sector Energy Grid
    const energyBtn = doc.presets.find((b) => b.dataset.preset === 'energy');
    energyBtn.dispatch('click');
    assert.equal(doc.byId.get('metric-size').textContent, '16');
    assert.equal(doc.byId.get('bitmask-bars').children.length, 16);

    // Clear resets to empty n = 0
    doc.byId.get('clear-btn').dispatch('click');
    assert.equal(doc.byId.get('metric-size').textContent, '0');
    assert.equal(doc.byId.get('bit-grid').children.length, 1);
  });
});
