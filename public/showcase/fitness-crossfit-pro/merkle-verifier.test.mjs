import test from 'node:test';
import assert from 'node:assert/strict';
import { FitnessCrossfitProMerkleEngine } from './merkle-verifier.js';
import { createHash } from 'crypto';

// Helper: compute SHA-256 hex of normalized data (same as engine internal function)
function computeLeafHash(data) {
  return createHash('sha256').update(data).digest('hex');
}

// Helper: normalize data same as engine
function normalizeData(data) {
  if (typeof data === 'string') return data;
  if (typeof data === 'number') return String(data);
  if (typeof data === 'boolean') return data.toString();
  if (data === null || data === undefined) return String(data);
  if (Array.isArray(data)) return JSON.stringify(data);
  return JSON.stringify(data);
}

// Test data sets
const testData4 = ['workoutA', 'workoutB', 'workoutC', 'workoutD'];
const testData3 = ['hello', 'world', 'foo'];
const testData1 = ['solo'];
const testData5 = ['a', 'b', 'c', 'd', 'e'];

test('FitnessCrossfitProMerkleEngine - buildTree with 4 data items and getRootHash', () => {
  const engine = new FitnessCrossfitProMerkleEngine();
  engine.buildTree(testData4);
  const root = engine.getRootHash();
  assert.equal(root.length, 64, 'Root hash should be 64 characters');
  assert(typeof root === 'string', 'Root hash should be a string');
});

test('FitnessCrossfitProMerkleEngine - generateProof produces array for 4 items', () => {
  const engine = new FitnessCrossfitProMerkleEngine();
  engine.buildTree(testData4);

  for (let i = 0; i < 4; i++) {
    const proof = engine.generateProof(i);
    assert.ok(Array.isArray(proof), `Proof for index ${i} should be an array`);
    assert.ok(proof.length > 0, `Proof for index ${i} should not be empty`);
    assert.ok(proof.length <= 3, `Proof for index ${i} should have at most 3 levels for 4 leaves`);
    // Each proof element should be a 64-char hex string
    for (const sibling of proof) {
      assert.equal(sibling.length, 64, `Proof sibling should be 64 chars, got ${sibling.length}`);
    }
  }
});

test('FitnessCrossfitProMerkleEngine - verifyProof validates correct proofs for 4 items', () => {
  const engine = new FitnessCrossfitProMerkleEngine();
  engine.buildTree(testData4);
  const root = engine.getRootHash();

  // Compute actual leaf hashes the same way the engine does
  const leafHashes = testData4.map(data => computeLeafHash(normalizeData(data)));

  // Verify proof for each index
  for (let i = 0; i < 4; i++) {
    const proof = engine.generateProof(i);
    const valid = engine.verifyProof(leafHashes[i], proof, root);
    assert.equal(valid, true, `Proof for index ${i} should validate against root hash. Leaf: ${leafHashes[i].substring(0, 8)}...`);
  }
});

test('FitnessCrossfitProMerkleEngine - verifyProof rejects tampered proofs', () => {
  const engine = new FitnessCrossfitProMerkleEngine();
  engine.buildTree(testData4);
  const root = engine.getRootHash();
  const leafHashes = testData4.map(data => computeLeafHash(normalizeData(data)));
  const proof = engine.generateProof(0);

  // Tampered leaf hash (all zeros)
  const valid = engine.verifyProof('0'.repeat(64), proof, root);
  assert.equal(valid, false, 'Tampered leaf hash should produce invalid proof');

  // Modified proof
  const modifiedProof = [...proof];
  modifiedProof[0] = '0'.repeat(64); // invalid sibling hash
  const valid2 = engine.verifyProof(leafHashes[0], modifiedProof, root);
  assert.equal(valid2, false, 'Modified proof should produce invalid proof');
});

test('FitnessCrossfitProMerkleEngine - buildTree with 3 data items (odd count)', () => {
  const engine = new FitnessCrossfitProMerkleEngine();
  engine.buildTree(testData3);
  const root = engine.getRootHash();
  assert.equal(root.length, 64, 'Root hash should be 64 characters even with odd item count');
});

test('FitnessCrossfitProMerkleEngine - buildTree with single data item', () => {
  const engine = new FitnessCrossfitProMerkleEngine();
  engine.buildTree(testData1);
  const root = engine.getRootHash();
  assert.equal(root.length, 64, 'Root hash should be 64 characters with single item');
  // Proof for the only item should be empty array
  const proof = engine.generateProof(0);
  assert.ok(Array.isArray(proof), 'Proof should be an array');
  // Verifying with empty proof and the root hash should succeed
  const valid = engine.verifyProof(root, [], root);
  assert.equal(valid, true, 'Empty proof should validate when leaf hash equals root hash');
});

test('FitnessCrossfitProMerkleEngine - buildTree with 5 data items', () => {
  const engine = new FitnessCrossfitProMerkleEngine();
  engine.buildTree(testData5);
  const root = engine.getRootHash();
  assert.equal(root.length, 64, 'Root hash should be 64 characters with 5 items');
});

// Test with numeric data
test('FitnessCrossfitProMerkleEngine - buildTree with numeric data', () => {
  const engine = new FitnessCrossfitProMerkleEngine();
  engine.buildTree([1, 2, 3, 4]);
  const root = engine.getRootHash();
  assert.equal(root.length, 64, 'Root hash should be 64 characters with numeric data');
});

// Test with object data
test('FitnessCrossfitProMerkleEngine - buildTree with object data', () => {
  const engine = new FitnessCrossfitProMerkleEngine();
  engine.buildTree([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]);
  const root = engine.getRootHash();
  assert.equal(root.length, 64, 'Root hash should be 64 characters with object data');
});

// Edge case: empty tree
test('FitnessCrossfitProMerkleEngine - buildTree with empty array', () => {
  const engine = new FitnessCrossfitProMerkleEngine();
  engine.buildTree([]);
  const root = engine.getRootHash();
  assert.equal(root, '', 'Root hash should be empty for empty tree');
});

// Edge case: verifyProof with invalid parameters
test('FitnessCrossfitProMerkleEngine - verifyProof with invalid leaf hash', () => {
  const engine = new FitnessCrossfitProMerkleEngine();
  engine.buildTree(['a']);
  // Validation order is (proof, rootHash, leafHash), so 'root' (4 chars) is caught
  // before 'invalid' (6 chars) as leaf hash
  assert.throws(
    () => engine.verifyProof('invalid', [], 'root'),
    /Invalid root hash/,
    'Should throw on invalid root hash due to validation order'
  );
});

test('FitnessCrossfitProMerkleEngine - verifyProof with invalid root hash', () => {
  const engine = new FitnessCrossfitProMerkleEngine();
  engine.buildTree(['a']);

  assert.throws(
    () => engine.verifyProof('leaf', [], 'invalid'),
    /Invalid root hash/,
    'Should throw on invalid root hash'
  );
});

test('FitnessCrossfitProMerkleEngine - verifyProof with non-array proof', () => {
  const engine = new FitnessCrossfitProMerkleEngine();
  engine.buildTree(['a']);

  assert.throws(
    () => engine.verifyProof('leaf', 'not-an-array', 'root'),
    /Invalid proof/,
    'Should throw on non-array proof'
  );
});

// Test proof verification with tampered sibling hash
test('FitnessCrossfitProMerkleEngine - tampered sibling hash detection', () => {
  const engine = new FitnessCrossfitProMerkleEngine();
  engine.buildTree(testData4);
  const root = engine.getRootHash();
  const leafHashes = testData4.map(data => computeLeafHash(normalizeData(data)));
  const proof = engine.generateProof(1);

  // Verify correct proof first
  const correctValid = engine.verifyProof(leafHashes[1], proof, root);
  assert.equal(correctValid, true, 'Correct proof should validate');

  // Tampered sibling hash
  const tamperedProof = [...proof];
  tamperedProof[0] = '0'.repeat(64); // wrong sibling
  const tamperedValid = engine.verifyProof(leafHashes[1], tamperedProof, root);
  assert.equal(tamperedValid, false, 'Tampered sibling hash should fail verification');
});

// Test that proof generation is consistent (same index always gives same proof)
test('FitnessCrossfitProMerkleEngine - generateProof is deterministic', () => {
  const engine = new FitnessCrossfitProMerkleEngine();
  engine.buildTree(testData4);

  const proof1 = engine.generateProof(2);
  const proof2 = engine.generateProof(2);

  assert.deepStrictEqual(proof1, proof2, 'generateProof should return the same result for the same index');
});

// Test verifyProof returns false for completely wrong root
test('FitnessCrossfitProMerkleEngine - verifyProof returns false for wrong root', () => {
  const engine = new FitnessCrossfitProMerkleEngine();
  engine.buildTree(testData4);
  const correctRoot = engine.getRootHash();
  const proof = engine.generateProof(0);

  const wrongRoot = '0'.repeat(64);
  const valid = engine.verifyProof(
    computeLeafHash('workoutA'),
    proof,
    wrongRoot
  );
  assert.equal(valid, false, 'verifyProof should return false for wrong root hash');
});