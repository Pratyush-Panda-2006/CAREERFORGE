import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadVectorIndex, SAMPLE_SAAS_DOCUMENTS } from './vector-similarity.js';

const EPSILON = 1e-12;

function assertClose(actual, expected, tol = EPSILON) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `Expected ${actual} to be within ${tol} of ${expected}`
  );
}

describe('SaasLaunchpadVectorIndex (Issue #4590)', () => {
  it('computes exact cosine similarity for orthogonal, parallel, inverse, and angled vectors', () => {
    const index = new SaasLaunchpadVectorIndex();

    // Orthogonal vectors (90 degrees -> cos = 0)
    assertClose(index.cosineSimilarity([1, 0, 0], [0, 1, 0]), 0);
    assertClose(index.cosineSimilarity([1, 1, 0, 0], [0, 0, 2, -2]), 0);

    // Parallel vectors (0 degrees -> cos = 1)
    assertClose(index.cosineSimilarity([1, 2, 3], [4, 8, 12]), 1);

    // Inverse vectors (180 degrees -> cos = -1)
    assertClose(index.cosineSimilarity([2, -4, 6], [-1, 2, -3]), -1);

    // 45-degree angle -> cos(45°) = 1 / sqrt(2)
    assertClose(index.cosineSimilarity([1, 0], [1, 1]), Math.SQRT1_2);

    // 60-degree angle -> cos(60°) = 0.5
    assertClose(index.cosineSimilarity([1, 0], [0.5, Math.sqrt(3) / 2]), 0.5);

    // Zero-magnitude vector safely yields 0 instead of NaN
    assert.equal(index.cosineSimilarity([0, 0, 0], [1, 2, 3]), 0);
  });

  it('normalizes vectors to unit L2 magnitude and handles zero vectors safely', () => {
    const index = new SaasLaunchpadVectorIndex();

    const normalized = index.normalizeVector([3, 4, 0]);
    assertClose(normalized[0], 0.6);
    assertClose(normalized[1], 0.8);
    assertClose(normalized[2], 0);

    const magnitude = Math.hypot(...normalized);
    assertClose(magnitude, 1);

    // TypedArray input is also supported
    const typedNorm = index.normalizeVector(new Float32Array([0, 0, 5, 0]));
    assertClose(typedNorm[2], 1);
    assertClose(Math.hypot(...typedNorm), 1);

    // Zero vector remains all zeros without NaN
    assert.deepEqual(index.normalizeVector([0, 0, 0]), [0, 0, 0]);
  });

  it('computes exact Euclidean distance', () => {
    const index = new SaasLaunchpadVectorIndex();

    assertClose(index.euclideanDistance([1, 2, 3], [1, 2, 3]), 0);
    assertClose(index.euclideanDistance([0, 0], [3, 4]), 5);
    assertClose(index.euclideanDistance([1, -1, 2], [-2, 3, 2]), 5);
  });

  it('ranks Top-K nearest neighbors in descending cosine and ascending Euclidean order', () => {
    const index = new SaasLaunchpadVectorIndex();
    index.addVector('doc-exact', [1, 0, 0], { category: 'A' });
    index.addVector('doc-close', [0.8, 0.6, 0], { category: 'B' });
    index.addVector('doc-ortho', [0, 1, 0], { category: 'C' });
    index.addVector('doc-opposite', [-1, 0, 0], { category: 'D' });

    const top2 = index.queryTopK([10, 0, 0], 2);
    assert.equal(top2.length, 2);
    assert.equal(top2[0].id, 'doc-exact');
    assertClose(top2[0].cosineSimilarity, 1);
    assert.equal(top2[1].id, 'doc-close');
    assertClose(top2[1].cosineSimilarity, 0.8);

    // Euclidean ranking puts closest spatial point first ([1, 0, 0] is closer to [0.9, 0.1, 0] than [10, 0, 0])
    const euclidResults = index.queryTopK([0.9, 0.1, 0], 3, { metric: 'euclidean' });
    assert.equal(euclidResults.length, 3);
    assert.equal(euclidResults[0].id, 'doc-exact');
    assert.ok(euclidResults[0].euclideanDistance <= euclidResults[1].euclideanDistance);
    assert.ok(euclidResults[1].euclideanDistance <= euclidResults[2].euclideanDistance);

    // Threshold filtering excludes lower-similarity candidates
    const filtered = index.queryTopK([1, 0, 0], 10, { threshold: 0.5 });
    assert.deepEqual(
      filtered.map((item) => item.id),
      ['doc-exact', 'doc-close']
    );
  });

  it('handles empty index, k bounds, upserts, removal, and metadata isolation', () => {
    const index = new SaasLaunchpadVectorIndex();

    // Empty index bounds handling
    assert.deepEqual(index.queryTopK([1, 2, 3], 5), []);
    assert.deepEqual(index.queryTopK([1, 2, 3], 0), []);

    const originalMeta = { tags: ['llm', 'telemetry'] };
    index.addVector('doc-1', [1, 0], originalMeta);
    originalMeta.tags.push('mutated');

    // k <= 0 returns empty array even when index is populated
    assert.deepEqual(index.queryTopK([1, 0], 0), []);
    assert.deepEqual(index.queryTopK([1, 0], -3), []);

    // k > size returns all matching entries
    const allMatches = index.queryTopK([1, 0], 25);
    assert.equal(allMatches.length, 1);
    assert.deepEqual(allMatches[0].metadata.tags, ['llm', 'telemetry']);

    // Upserting existing id updates vector cleanly without duplicating
    index.addVector('doc-1', [0, 1], { tags: ['updated'] });
    assert.equal(index.size, 1);
    assertClose(index.queryTopK([0, 1], 1)[0].cosineSimilarity, 1);

    // Removing the only vector resets inferred dimensions
    assert.equal(index.removeVector('doc-1'), true);
    assert.equal(index.size, 0);
    assert.equal(index.dimensions, null);
    index.addVector('doc-3d', [1, 2, 3]);
    assert.equal(index.dimensions, 3);
  });

  it('rejects invalid vectors, mismatched dimensions, and unsupported metrics', () => {
    const index = new SaasLaunchpadVectorIndex();
    index.addVector('doc-1', [1, 2, 3]);

    assert.throws(() => index.addVector('', [1, 2, 3]), TypeError);
    assert.throws(() => index.addVector('doc-bad-dim', [1, 2]), RangeError);
    assert.throws(() => index.addVector('doc-nan', [1, Number.NaN, 3]), TypeError);
    assert.throws(() => index.addVector('doc-inf', [1, Infinity, 3]), TypeError);
    assert.throws(() => index.cosineSimilarity([], []), RangeError);
    assert.throws(() => index.cosineSimilarity([1, 2], [1, 2, 3]), RangeError);
    assert.throws(() => index.queryTopK([1, 2], 3), RangeError);
    assert.throws(() => index.queryTopK([1, 2, 3], 3, { metric: 'manhattan' }), RangeError);
  });

  it('synthesizes normalized domain embeddings and executes seeded Top-K queries cleanly', () => {
    const index = new SaasLaunchpadVectorIndex();
    for (const doc of SAMPLE_SAAS_DOCUMENTS) {
      index.addVector(doc.id, doc.vector, doc.metadata);
    }

    const ragVec = index.embedText('semantic RAG vector search retrieval index', 8);
    assert.equal(ragVec.length, 8);
    assertClose(Math.hypot(...ragVec), 1);

    const results = index.queryTopK(ragVec, 3);
    assert.equal(results.length, 3);
    assert.equal(results[0].id, 'doc-rag-retriever');
  });

  it('executes 500-vector 64D Top-K query within sub-millisecond/low-millisecond loop', () => {
    const dims = 64;
    const index = new SaasLaunchpadVectorIndex({ dimensions: dims });

    for (let i = 0; i < 500; i++) {
      const vec = new Float64Array(dims);
      for (let d = 0; d < dims; d++) {
        vec[d] = Math.sin(i * 0.13 + d * 0.37);
      }
      index.addVector(`vec-${i}`, vec, { idx: i });
    }

    const query = new Float64Array(dims);
    for (let d = 0; d < dims; d++) {
      query[d] = Math.sin(42 * 0.13 + d * 0.37);
    }

    const start = performance.now();
    const top5 = index.queryTopK(query, 5);
    const elapsedMs = performance.now() - start;

    assert.equal(top5.length, 5);
    assert.equal(top5[0].id, 'vec-42');
    assertClose(top5[0].cosineSimilarity, 1);
    assert.ok(elapsedMs < 50, `Expected fast query execution, took ${elapsedMs}ms`);
  });
});
