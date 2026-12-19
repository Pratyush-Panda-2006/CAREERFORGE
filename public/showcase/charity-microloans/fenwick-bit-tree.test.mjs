import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CharityMicroloansFenwickTree,
  CHARITY_BIT_PRESETS,
  formatLowbitBinary,
  formatMetricNumber,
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
    assert.equal(CharityMicroloansFenwickTree.lowbit(i), lowbit);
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

function createPrng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('CharityMicroloansFenwickTree — 1-Based Indexing & Validation Invariants', () => {
  test('maintains 1-based sentinel and lowbit responsibility invariants on build', () => {
    const arr = [450, 320, -80, 610, 540, 290, -120, 480];
    const bit = new CharityMicroloansFenwickTree();
    bit.build(arr);

    assertFenwickInvariants(bit, arr);
    assert.equal(bit.prefixSum(0), 0);
    assert.equal(bit.prefixSum(-4), 0);
    assert.equal(bit.prefixSum(99), 2490);
    assert.equal(bit.totalSum(), 2490);

    const direct = new CharityMicroloansFenwickTree(arr);
    assert.deepEqual(direct.getTree(), bit.getTree());

    const zeroFilled = new CharityMicroloansFenwickTree(6);
    assertFenwickInvariants(zeroFilled, [0, 0, 0, 0, 0, 0]);
  });

  test('rebuilding with a shorter array clears prior state cleanly', () => {
    const bit = new CharityMicroloansFenwickTree([10, 20, 30, 40, 50]);
    bit.build([7, -3, 12]);
    assertFenwickInvariants(bit, [7, -3, 12]);
    assert.equal(bit.totalSum(), 16);
    assert.throws(() => bit.pointValue(4), RangeError);
  });

  test('enforces strict 1-based bounds and finite numeric validation', () => {
    const bit = new CharityMicroloansFenwickTree([100, 200, 300]);

    assert.throws(() => bit.update(0, 25), RangeError);
    assert.throws(() => bit.update(-1, 25), RangeError);
    assert.throws(() => bit.update(4, 25), RangeError);
    assert.throws(() => bit.update(1.5, 25), RangeError);

    assert.throws(() => bit.pointValue(0), RangeError);
    assert.throws(() => bit.pointValue(4), RangeError);
    assert.throws(() => bit.setValue(0, 500), RangeError);
    assert.throws(() => bit.setValue(4, 500), RangeError);

    assert.throws(() => bit.update(2, Number.NaN), TypeError);
    assert.throws(() => bit.update(2, Number.POSITIVE_INFINITY), TypeError);
    assert.throws(() => bit.update(2, '50'), TypeError);
    assert.throws(() => bit.setValue(2, Number.NaN), TypeError);

    assert.throws(() => bit.prefixSum(1.25), RangeError);
    assert.throws(() => bit.rangeSum(1.5, 2), RangeError);
    assert.throws(() => bit.rangeSum(1, Number.NaN), RangeError);

    assert.throws(() => bit.build('not-an-array'), TypeError);
    assert.throws(() => bit.build([1, Number.NaN, 3]), TypeError);
    assert.throws(() => new CharityMicroloansFenwickTree(-2), RangeError);
    assert.throws(() => new CharityMicroloansFenwickTree(2.5), RangeError);
    assert.throws(() => CharityMicroloansFenwickTree.lowbit(0), RangeError);
    assert.throws(() => CharityMicroloansFenwickTree.lowbit(1.5), RangeError);
  });

  test('handles empty trees and -0 inputs without off-by-one or sign errors', () => {
    const bit = new CharityMicroloansFenwickTree();
    bit.build([]);

    assertFenwickInvariants(bit, []);
    assert.equal(bit.prefixSum(0), 0);
    assert.equal(bit.prefixSum(10), 0);
    assert.equal(bit.rangeSum(1, 5), 0);
    assert.equal(bit.totalSum(), 0);
    assert.deepEqual(bit.getCellDescriptors(), []);
    assert.throws(() => bit.update(1, 10), RangeError);

    const negZeroBit = new CharityMicroloansFenwickTree([-0, -0]);
    assert.ok(Object.is(negZeroBit.prefixSum(2), 0));
    assert.ok(Object.is(negZeroBit.rangeSum(1, 2), 0));
    negZeroBit.update(1, -0);
    assert.ok(Object.is(negZeroBit.pointValue(1), 0));
  });
});

describe('CharityMicroloansFenwickTree — Sequential Point Updates & Range Sum Parity', () => {
  test('matches naive prefix sums across sequential updates and all [L, R] queries', () => {
    const initial = [450, 320, -80, 610, 540, 290, -120, 480];
    const mirror = initial.slice();
    const bit = new CharityMicroloansFenwickTree(initial);

    const mutations = [
      { type: 'update', index: 3, delta: 200 },
      { type: 'update', index: 1, delta: -150 },
      { type: 'update', index: 8, delta: 310 },
      { type: 'setValue', index: 4, value: 0 },
      { type: 'update', index: 6, delta: -95 },
      { type: 'update', index: 2, delta: 125 },
    ];

    for (const op of mutations) {
      if (op.type === 'update') {
        bit.update(op.index, op.delta);
        mirror[op.index - 1] += op.delta;
      } else {
        bit.setValue(op.index, op.value);
        mirror[op.index - 1] = op.value;
      }

      assertFenwickInvariants(bit, mirror);
      const naive = naivePrefixSums(mirror);

      for (let i = 0; i <= mirror.length + 1; i += 1) {
        const expectedPrefix = naive[Math.min(i, mirror.length)];
        assert.equal(bit.prefixSum(i), expectedPrefix);
      }

      for (let l = 0; l <= mirror.length + 2; l += 1) {
        for (let r = 0; r <= mirror.length + 2; r += 1) {
          let expectedRange = 0;
          if (l <= r && r >= 1 && l <= mirror.length) {
            const cl = Math.max(1, l);
            const cr = Math.min(mirror.length, r);
            expectedRange = naive[cr] - naive[cl - 1];
          }
          assert.equal(
            bit.rangeSum(l, r),
            expectedRange,
            `rangeSum(${l}, ${r}) mismatch against naive prefix sums`,
          );
        }
      }
    }
  });

  test('passes randomized stress parity against naive prefix sums across non-power-of-two sizes', () => {
    const rng = createPrng(0x7158cafe);
    const sizes = [1, 7, 13, 31, 64];

    for (const n of sizes) {
      const mirror = Array.from({ length: n }, () => Math.floor(rng() * 1000) - 400);
      const bit = new CharityMicroloansFenwickTree(mirror);
      assertFenwickInvariants(bit, mirror);

      for (let step = 0; step < 80; step += 1) {
        const idx = Math.floor(rng() * n) + 1;
        if (step % 5 === 0) {
          const target = Math.floor(rng() * 1200) - 500;
          bit.setValue(idx, target);
          mirror[idx - 1] = target;
        } else {
          const delta = Math.floor(rng() * 600) - 300;
          bit.update(idx, delta);
          mirror[idx - 1] += delta;
        }

        const naive = naivePrefixSums(mirror);
        assert.equal(bit.totalSum(), naive[n]);

        for (let q = 0; q < 6; q += 1) {
          const a = Math.floor(rng() * n) + 1;
          const b = Math.floor(rng() * n) + 1;
          const l = Math.min(a, b);
          const r = Math.max(a, b);
          assert.equal(bit.rangeSum(l, r), naive[r] - naive[l - 1]);
        }
      }

      assertFenwickInvariants(bit, mirror);
    }
  });

  test('handles fractional microloan amounts accurately against naive prefix sums', () => {
    const amounts = [125.5, 80.25, -15.75, 240.0, 60.5];
    const bit = new CharityMicroloansFenwickTree(amounts);
    bit.update(3, 15.75);
    const updated = [125.5, 80.25, 0, 240.0, 60.5];
    const naive = naivePrefixSums(updated);

    assert.ok(Math.abs(bit.rangeSum(2, 5) - (naive[5] - naive[1])) < 1e-9);
    assert.ok(Math.abs(bit.prefixSum(4) - naive[4]) < 1e-9);
  });
});

describe('CharityMicroloansFenwickTree — Lowbit Descriptors, Traces & Helpers', () => {
  test('generates accurate lowbit responsibility descriptors, update chains, and range cancellation traces', () => {
    const bit = new CharityMicroloansFenwickTree([450, 320, -80, 610, 540, 290, -120, 480]);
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
      bitValue: 450,
      rawValue: 450,
      parent: 2,
      children: [],
    });
    assert.deepEqual(descriptors[7].children, [4, 6, 7]);
    assert.equal(descriptors[7].parent, null);
    assert.equal(descriptors[7].rangeStart, 1);
    assert.equal(descriptors[7].rangeEnd, 8);

    // Update at index 1 propagates along 1 -> 2 -> 4 -> 8
    const updateTrace = bit.applyUpdateWithTrace(1, 50);
    assert.deepEqual(updateTrace.touchedIndices, [1, 2, 4, 8]);
    assert.equal(updateTrace.beforeRawValue, 450);
    assert.equal(updateTrace.afterRawValue, 500);
    assert.equal(bit.pointValue(1), 500);

    // Range [5, 6]: prefixSum(6) visits [6, 4], prefixSum(4) visits [4] -> 4 cancels
    const rangeTrace = bit.getRangeTrace(5, 6);
    assert.equal(rangeTrace.rangeSum, 830);
    assert.deepEqual(rangeTrace.addIndices, [6]);
    assert.deepEqual(rangeTrace.subtractIndices, []);
    assert.deepEqual(rangeTrace.cancelledIndices, [4]);

    // Range [2, 6]: prefixSum(6) visits [6, 4], prefixSum(1) visits [1]
    const disjointTrace = bit.getRangeTrace(2, 6);
    assert.equal(disjointTrace.rangeSum, 1680);
    assert.deepEqual(disjointTrace.addIndices, [6, 4]);
    assert.deepEqual(disjointTrace.subtractIndices, [1]);
    assert.deepEqual(disjointTrace.cancelledIndices, []);
  });

  test('validates helper utilities formatLowbitBinary, parseNumberList, and formatMetricNumber', () => {
    assert.deepEqual(formatLowbitBinary(6, 4), {
      full: '0110',
      prefix: '01',
      lowbitDigit: '1',
      trailing: '0',
    });
    assert.deepEqual(formatLowbitBinary(8, 4), {
      full: '1000',
      prefix: '',
      lowbitDigit: '1',
      trailing: '000',
    });

    assert.deepEqual(parseNumberList(' 100, -25; 30.5 0 '), {
      ok: true,
      values: [100, -25, 30.5, 0],
      error: '',
    });
    assert.deepEqual(parseNumberList('   '), {
      ok: true,
      values: [],
      error: '',
    });
    const badParse = parseNumberList('10, invalid, 30');
    assert.equal(badParse.ok, false);
    assert.match(badParse.error, /invalid/i);

    assert.equal(formatMetricNumber(-0), '0');
    assert.equal(formatMetricNumber(12.34567), '12.3457');
  });
});

describe('CharityMicroloansFenwickTree — Interactive Workbench DOM Integration', () => {
  class MockElement {
    constructor(tagName = 'div') {
      this.tagName = tagName.toUpperCase();
      this.id = '';
      this.value = '';
      this.textContent = '';
      this.hidden = false;
      this.dataset = {};
      this.style = {};
      this.children = [];
      this.attributes = new Map();
      this.listeners = new Map();
      this.className = '';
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

    dispatch(event, payload = {}) {
      for (const handler of this.listeners.get(event) ?? []) {
        handler({
          target: this,
          currentTarget: this,
          preventDefault() {},
          ...payload,
        });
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
    const presets = Object.keys(CHARITY_BIT_PRESETS).map((key) => {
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

  test('mounts app, executes build/update/prefix/range interactions, and highlights BIT paths', () => {
    const doc = createMockDocument();
    const bit = mountFenwickTreeApp(doc);

    assert.ok(bit instanceof CharityMicroloansFenwickTree);
    assert.equal(doc.byId.get('metric-size').textContent, '8');
    assert.equal(doc.byId.get('metric-total').textContent, '2490');
    assert.equal(doc.byId.get('bit-grid').children.length, 8);
    assert.equal(doc.byId.get('bitmask-bars').children.length, 8);
    assert.equal(doc.byId.get('bitmask-scale').children.length, 8);

    // Point Add at index 3 (+200) -> touches #3, #4, #8
    doc.byId.get('upd-idx').value = '3';
    doc.byId.get('upd-delta').value = '200';
    doc.byId.get('upd-btn').dispatch('click');

    assert.equal(doc.byId.get('metric-total').textContent, '2690');
    assert.equal(doc.byId.get('metric-result').textContent, 'A[3] = 120');
    const bitCellsAfterUpdate = doc.byId.get('bit-grid').children;
    assert.ok(bitCellsAfterUpdate[2].classList.contains('is-update-path'));
    assert.ok(bitCellsAfterUpdate[3].classList.contains('is-update-path'));
    assert.ok(bitCellsAfterUpdate[7].classList.contains('is-update-path'));
    assert.ok(!bitCellsAfterUpdate[0].classList.contains('is-update-path'));

    // Range Sum [5, 6] -> 540 + 290 = 830 with #4 cancelled and #6 added
    doc.byId.get('q-l').value = '5';
    doc.byId.get('q-r').value = '6';
    doc.byId.get('query-btn').dispatch('click');
    assert.equal(doc.byId.get('metric-result').textContent, '830');
    assert.ok(doc.byId.get('bit-status').textContent.includes('rangeSum(5, 6) = 830'));
    assert.ok(doc.byId.get('bit-grid').children[5].classList.contains('is-query-add'));
    assert.ok(doc.byId.get('bit-grid').children[3].classList.contains('is-query-cancel'));

    // Prefix Sum [1..5] -> 450 + 320 + 120 + 610 + 540 = 2040
    doc.byId.get('prefix-idx').value = '5';
    doc.byId.get('prefix-btn').dispatch('click');
    assert.equal(doc.byId.get('metric-result').textContent, '2040');

    // Invalid input raises visible status error without corrupting BIT state
    doc.byId.get('arr-input').value = '100, invalid, 300';
    doc.byId.get('build-btn').dispatch('click');
    assert.ok(doc.byId.get('bit-status').classList.contains('is-error'));
    assert.equal(bit.size, 8);

    // Blank delta rejects cleanly instead of coercing '' to 0
    doc.byId.get('upd-delta').value = '';
    doc.byId.get('upd-btn').dispatch('click');
    assert.ok(doc.byId.get('bit-status').classList.contains('is-error'));

    // Clicking a BIT cell inspects lowbit span and propagation path
    doc.byId.get('bit-grid').children[2].dispatch('click');
    assert.ok(doc.byId.get('bit-status').textContent.includes('Selected index #3'));
    assert.ok(doc.byId.get('bit-grid').children[3].classList.contains('is-update-path'));

    // Preset switch updates to 16-cohort Solidarity Pool
    const solidarityBtn = doc.presets.find((b) => b.dataset.preset === 'solidarity');
    solidarityBtn.dispatch('click');
    assert.equal(doc.byId.get('metric-size').textContent, '16');
    assert.equal(doc.byId.get('bitmask-bars').children.length, 16);

    // Clear resets cleanly to n = 0 and blocks point update with error message
    doc.byId.get('clear-btn').dispatch('click');
    assert.equal(doc.byId.get('metric-size').textContent, '0');
    doc.byId.get('upd-btn').dispatch('click');
    assert.ok(doc.byId.get('bit-status').classList.contains('is-error'));
  });
});
