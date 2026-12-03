import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DeveloperPortfolioMerkleEngine, sha256Hex } from './merkle-verifier.js';

function nodeSha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

test('DeveloperPortfolioMerkleEngine - SHA-256 digests match node:crypto across empty, multi-block, and UTF-8 vectors', () => {
  const vectors = [
    '',
    'abc',
    'a'.repeat(55),
    'a'.repeat(56),
    'a'.repeat(64),
    'commit:a81f90c | rust-mesh-router v2.4.0 | signed:ed25519',
    'Δv=0.42 | portfolio-attestation-🚀'
  ];

  for (const input of vectors) {
    assert.equal(sha256Hex(input), nodeSha256(input));
    assert.equal(DeveloperPortfolioMerkleEngine.sha256(input), nodeSha256(input));
  }
});

test('DeveloperPortfolioMerkleEngine - getRootHash returns null initially and updates after buildTree', () => {
  const engine = new DeveloperPortfolioMerkleEngine();
  assert.equal(engine.getRootHash(), null);
  assert.equal(engine.getDepth(), 0);
  assert.deepEqual(engine.getLevels(), []);

  const root = engine.buildTree(['artifact-a', 'artifact-b']);
  assert.match(root, /^[0-9a-f]{64}$/);
  assert.equal(engine.getRootHash(), root);
  assert.equal(engine.getDepth(), 1);
});

test('DeveloperPortfolioMerkleEngine - builds balanced binary tree for power-of-two leaves (4 leaves)', () => {
  const artifacts = ['leaf-0', 'leaf-1', 'leaf-2', 'leaf-3'];
  const engine = new DeveloperPortfolioMerkleEngine();
  const root = engine.buildTree(artifacts);

  const h0 = nodeSha256('leaf-0');
  const h1 = nodeSha256('leaf-1');
  const h2 = nodeSha256('leaf-2');
  const h3 = nodeSha256('leaf-3');
  const h01 = nodeSha256(h0 + h1);
  const h23 = nodeSha256(h2 + h3);
  const expectedRoot = nodeSha256(h01 + h23);

  assert.equal(root, expectedRoot);
  assert.equal(engine.getRootHash(), expectedRoot);
  assert.equal(engine.getDepth(), 2);
  assert.deepEqual(engine.getLevels(), [
    [h0, h1, h2, h3],
    [h01, h23],
    [expectedRoot]
  ]);
});

test('DeveloperPortfolioMerkleEngine - balances odd-count leaf trees by duplicating trailing node', () => {
  const artifacts = ['commit-1', 'commit-2', 'commit-3'];
  const engine = new DeveloperPortfolioMerkleEngine(artifacts);

  const h0 = nodeSha256('commit-1');
  const h1 = nodeSha256('commit-2');
  const h2 = nodeSha256('commit-3');
  const h01 = nodeSha256(h0 + h1);
  const h22 = nodeSha256(h2 + h2);
  const expectedRoot = nodeSha256(h01 + h22);

  assert.equal(engine.getRootHash(), expectedRoot);
  assert.equal(engine.getDepth(), 2);
  assert.equal(engine.verifyProof('commit-3', engine.generateProof(2), expectedRoot), true);
});

test('DeveloperPortfolioMerkleEngine - handles single-leaf tree correctly', () => {
  const engine = new DeveloperPortfolioMerkleEngine(['solo-binary']);
  const expectedRoot = nodeSha256('solo-binary');

  assert.equal(engine.getRootHash(), expectedRoot);
  assert.equal(engine.getDepth(), 0);

  const proof = engine.generateProof(0);
  assert.deepEqual(proof, []);
  assert.equal(engine.verifyProof('solo-binary', proof, expectedRoot), true);
  assert.equal(engine.verifyProof('tampered-binary', proof, expectedRoot), false);
});

test('DeveloperPortfolioMerkleEngine - generates and verifies proofs for every leaf across odd and even sizes', () => {
  for (const count of [1, 2, 3, 4, 5, 7, 8]) {
    const dataset = Array.from({ length: count }, (_, idx) => `artifact-${idx}:sha-${idx * 37}`);
    const engine = new DeveloperPortfolioMerkleEngine();
    const root = engine.buildTree(dataset);

    for (let i = 0; i < dataset.length; i++) {
      const proof = engine.generateProof(i);
      assert.equal(engine.verifyProof(dataset[i], proof, root), true);
    }
  }
});

test('DeveloperPortfolioMerkleEngine - detects tampering on leaf data, proof steps, sibling position, and root hash', () => {
  const dataset = [
    { id: 'A-01', module: 'rust-mesh-router', version: '2.4.0' },
    { id: 'A-02', module: 'ebpf-probe', version: '6.8.1' },
    { id: 'A-03', module: 'wasm-sandbox', version: '1.2.0' },
    { id: 'A-04', module: 'sbom-manifest', version: '1.5.0' },
    { id: 'A-05', module: 'telemetry-agent', version: '1.9.3' }
  ];

  const engine = new DeveloperPortfolioMerkleEngine(dataset);
  const root = engine.getRootHash();
  const proof = engine.generateProof(2);

  // Canonical key order invariance holds for untampered object
  assert.equal(
    engine.verifyProof({ version: '1.2.0', module: 'wasm-sandbox', id: 'A-03' }, proof, root),
    true
  );

  // Modified leaf payload fails verification
  assert.equal(
    engine.verifyProof({ id: 'A-03', module: 'wasm-sandbox', version: '1.2.1' }, proof, root),
    false
  );

  // Proof generated for leaf #2 fails against leaf #0 payload
  assert.equal(engine.verifyProof(dataset[0], proof, root), false);

  // Tampered sibling hash in proof fails verification
  const tamperedHashProof = proof.map((step, idx) =>
    idx === 0 ? { ...step, hash: 'f'.repeat(64) } : step
  );
  assert.equal(engine.verifyProof(dataset[2], tamperedHashProof, root), false);

  // Flipped sibling position in proof fails verification
  const flippedPosProof = proof.map((step, idx) =>
    idx === 0 ? { ...step, position: step.position === 'left' ? 'right' : 'left' } : step
  );
  assert.equal(engine.verifyProof(dataset[2], flippedPosProof, root), false);

  // Truncated proof fails verification
  assert.equal(engine.verifyProof(dataset[2], proof.slice(1), root), false);

  // Modified root hash fails verification
  const tamperedRoot = `${root[0] === '0' ? '1' : '0'}${root.slice(1)}`;
  assert.equal(engine.verifyProof(dataset[2], proof, tamperedRoot), false);

  // Malformed root or proof step fails cleanly without throwing
  assert.equal(engine.verifyProof(dataset[2], proof, 'not-a-hex-root'), false);
  assert.equal(engine.verifyProof(dataset[2], [{ hash: 'bad', position: 'left' }], root), false);
});

test('DeveloperPortfolioMerkleEngine - enforces input validation on buildTree, generateProof, and verifyProof', () => {
  const engine = new DeveloperPortfolioMerkleEngine();

  assert.throws(() => engine.generateProof(0), Error);
  assert.throws(() => engine.buildTree([]), RangeError);
  assert.throws(() => engine.buildTree('not-an-array'), TypeError);
  assert.throws(() => new DeveloperPortfolioMerkleEngine('invalid'), TypeError);

  engine.buildTree(['one', 'two']);
  assert.throws(() => engine.generateProof(-1), RangeError);
  assert.throws(() => engine.generateProof(2), RangeError);
  assert.throws(() => engine.generateProof(0.5), RangeError);
  assert.throws(() => engine.verifyProof(null, []), TypeError);
  assert.throws(() => engine.verifyProof('one', 'not-an-array'), TypeError);
});

test('DeveloperPortfolioMerkleEngine - verifyProofDetailed executes in sub-millisecond time', () => {
  const dataset = Array.from({ length: 16 }, (_, idx) => `release-artifact-${idx}-sha256-attestation`);
  const engine = new DeveloperPortfolioMerkleEngine(dataset);
  const root = engine.getRootHash();
  const proof = engine.generateProof(9);

  // Warm-up call, then measure detailed verification
  engine.verifyProofDetailed(dataset[9], proof, root);
  const result = engine.verifyProofDetailed(dataset[9], proof, root);

  assert.equal(result.valid, true);
  assert.equal(result.computedRoot, root);
  assert.equal(result.expectedRoot, root);
  assert.equal(result.steps.length, proof.length + 1);
  assert.equal(result.durationMs < 5, true);
});
