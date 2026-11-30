import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FintechVaultLruCache } from './lru-cache.js';

describe('FintechVaultLruCache', () => {
  it('promotes accessed keys to MRU head on get(key)', () => {
    const cache = new FintechVaultLruCache(3);
    cache.put('A', 100);
    cache.put('B', 200);
    cache.put('C', 300);

    assert.equal(cache.get('A'), 100);
    assert.deepEqual(
      cache.getOrderedNodes().map((n) => n.key),
      ['A', 'C', 'B']
    );
  });

  it('evicts the least recently used entry on capacity overflow', () => {
    const cache = new FintechVaultLruCache(2);
    cache.put('TX-1', '$500');
    cache.put('TX-2', '$900');
    cache.get('TX-1');
    cache.put('TX-3', '$1200');

    assert.equal(cache.get('TX-2'), null);
    assert.equal(cache.get('TX-1'), '$500');
    assert.equal(cache.getEvictedEntries().length, 1);
    assert.equal(cache.getEvictedEntries()[0].key, 'TX-2');
  });

  it('resets entries and eviction history on clear()', () => {
    const cache = new FintechVaultLruCache(2);
    cache.put('K1', 'V1');
    cache.put('K2', 'V2');
    cache.put('K3', 'V3');
    cache.clear();

    assert.equal(cache.size, 0);
    assert.equal(cache.get('K2'), null);
    assert.deepEqual(cache.getEvictedEntries(), []);
  });
});