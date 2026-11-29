import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { FintechVaultMerkleEngine, sha256Hex } from './merkle-verifier.js';

function nodeSha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

test('FintechVaultMerkleEngine - SHA-256 implementation matches Node crypto FIPS 180-4 digests', () => {
  const samples = [
    '',
    'TX-4090-A | APEX-TRES -> CUSTODY-01 | $420,000.00',
    'Multi-byte UTF-8 test: €1,250.00 · ¥90,000 · 🔐',
    'a'.repeat(128)
  ];

  for (const sample of samples) {
    assert.equal(sha256Hex(sample), nodeSha256(sample));
  }
});

test('FintechVaultMerkleEngine - builds balanced binary tree for power-of-2, odd, and single-leaf datasets', () => {
  const engine = new FintechVaultMerkleEngine();
  assert.equal(engine.getRootHash(), null);

  // Power-of-2 dataset (4 leaves -> depth 2 -> levels [4, 2, 1])
  const fourLeaves = ['TX-1', 'TX-2', 'TX-3', 'TX-4'];
  const summary4 = engine.buildTree(fourLeaves);
  assert.equal(summary4.leafCount, 4);
  assert.equal(summary4.depth, 2);
  assert.equal(summary4.levels.length, 3);
  assert.deepEqual(
    summary4.levels.map((lvl) => lvl.length),
    [4, 2, 1]
  );

  const expectedLeft = nodeSha256(nodeSha256('TX-1') + nodeSha256('TX-2'));
  const expectedRight = nodeSha256(nodeSha256('TX-3') + nodeSha256('TX-4'));
  const expectedRoot4 = nodeSha256(expectedLeft + expectedRight);
  assert.equal(engine.getRootHash(), expectedRoot4);

  // Odd-length dataset (5 leaves -> depth 3 -> levels [5, 3, 2, 1])
  const fiveLeaves = ['L1', 'L2', 'L3', 'L4', 'L5'];
  const summary5 = engine.buildTree(fiveLeaves);
  assert.equal(summary5.leafCount, 5);
  assert.equal(summary5.depth, 3);
  assert.deepEqual(
    summary5.levels.map((lvl) => lvl.length),
    [5, 3, 2, 1]
  );

  // Single-leaf dataset (1 leaf -> depth 0 -> root equals leaf hash)
  const singleSummary = engine.buildTree(['GENESIS-VAULT-SNAPSHOT']);
  assert.equal(singleSummary.depth, 0);
  assert.equal(engine.getRootHash(), nodeSha256('GENESIS-VAULT-SNAPSHOT'));
  assert.deepEqual(engine.generateProof(0), []);
  assert.equal(engine.verifyProof('GENESIS-VAULT-SNAPSHOT', [], engine.getRootHash()), true);
});

test('FintechVaultMerkleEngine - generates valid cryptographic inclusion proofs for every leaf', () => {
  const engine = new FintechVaultMerkleEngine();
  const batches = [
    ['TX-0', 'TX-1', 'TX-2'],
    ['TX-0', 'TX-1', 'TX-2', 'TX-3'],
    ['TX-0', 'TX-1', 'TX-2', 'TX-3', 'TX-4', 'TX-5', 'TX-6']
  ];

  for (const batch of batches) {
    engine.buildTree(batch);
    const root = engine.getRootHash();

    for (let i = 0; i < batch.length; i++) {
      const proof = engine.generateProof(i);
      assert.equal(proof.length, engine.getDepth());
      assert.equal(engine.verifyProof(batch[i], proof, root), true);
      assert.ok(
        engine.lastVerificationTimeMs < 5,
        `Expected fast verification (<5ms), observed ${engine.lastVerificationTimeMs}ms`
      );
    }
  }
});

test('FintechVaultMerkleEngine - detects tampering on modified leaf data, altered proofs, and wrong roots', () => {
  const engine = new FintechVaultMerkleEngine();
  const ledger = [
    'TX-101 | VAULT-A -> VAULT-B | $100,000.00',
    'TX-102 | VAULT-B -> VAULT-C | $250,000.00',
    'TX-103 | VAULT-C -> VAULT-D | $75,500.00',
    'TX-104 | VAULT-D -> VAULT-A | $42,250.00'
  ];

  engine.buildTree(ledger);
  const trustedRoot = engine.getRootHash();
  const proofForTx102 = engine.generateProof(1);

  // Authentic proof succeeds
  assert.equal(engine.verifyProof(ledger[1], proofForTx102, trustedRoot), true);

  // Tampered leaf data (1-digit amount change) MUST fail
  const tamperedLeaf = 'TX-102 | VAULT-B -> VAULT-C | $250,001.00';
  assert.equal(engine.verifyProof(tamperedLeaf, proofForTx102, trustedRoot), false);

  // Valid different leaf tested against leaf #1's proof MUST fail
  assert.equal(engine.verifyProof(ledger[0], proofForTx102, trustedRoot), false);

  // Tampered sibling hash in proof MUST fail
  const corruptedProof = proofForTx102.map((step, idx) =>
    idx === 0
      ? { ...step, hash: `${step.hash.slice(0, -1)}${step.hash.endsWith('0') ? '1' : '0'}` }
      : step
  );
  assert.equal(engine.verifyProof(ledger[1], corruptedProof, trustedRoot), false);

  // Flipped sibling direction MUST fail
  const flippedDirectionProof = proofForTx102.map((step, idx) =>
    idx === 0 ? { ...step, position: step.position === 'left' ? 'right' : 'left' } : step
  );
  assert.equal(engine.verifyProof(ledger[1], flippedDirectionProof, trustedRoot), false);

  // Wrong root hash MUST fail
  const wrongRoot = nodeSha256('FAKE_ROOT');
  assert.equal(engine.verifyProof(ledger[1], proofForTx102, wrongRoot), false);

  // Malformed verification arguments MUST return false cleanly
  assert.equal(engine.verifyProof(null, proofForTx102, trustedRoot), false);
  assert.equal(engine.verifyProof(ledger[1], null, trustedRoot), false);
  assert.equal(engine.verifyProof(ledger[1], proofForTx102, 'not-a-sha256-hex'), false);
});

test('FintechVaultMerkleEngine - enforces input validation and canonical object hashing', () => {
  const engine = new FintechVaultMerkleEngine();

  assert.throws(() => engine.generateProof(0), Error);
  assert.throws(() => engine.buildTree('not-an-array'), TypeError);
  assert.throws(() => engine.buildTree([]), RangeError);
  assert.throws(() => engine.buildTree(['valid', null]), TypeError);

  engine.buildTree([
    { tx: 'A1', amount: 500, meta: { b: 2, a: 1 } },
    { tx: 'A2', amount: 900, meta: { b: 4, a: 3 } }
  ]);

  assert.throws(() => engine.generateProof(-1), RangeError);
  assert.throws(() => engine.generateProof(2), RangeError);
  assert.throws(() => engine.generateProof(0.5), RangeError);

  const proof0 = engine.generateProof(0);
  // Canonical key ordering verifies identically regardless of object property insertion order
  assert.equal(
    engine.verifyProof({ amount: 500, meta: { a: 1, b: 2 }, tx: 'A1' }, proof0, engine.getRootHash()),
    true
  );
});
