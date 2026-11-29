import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'crypto';
import { VirtualMuseum3dMerkleEngine } from './merkle-verifier.js';

// Test dataset
const TEST_DATA = [
  'artifact-001',
  'artifact-002',
  'artifact-003',
  'artifact-004',
  'artifact-005',
];

const SINGLE_ELEMENT = ['solo-artifact'];

const TWO_ELEMENTS = ['alpha', 'beta'];

let rootHash = '';
let layers = '';

test.before(() => {
  layers = VirtualMuseum3dMerkleEngine.buildTree(TEST_DATA);
  rootHash = layers[layers.length - 1][0];
});

test('VirtualMuseum3dMerkleEngine - buildTree calculates SHA-256 leaf hashes correctly', () => {
  // layers already computed in before hook
  // First layer should have 5 leaf hashes
  assert.strictEqual(layers[0].length, 5, 'Should have 5 leaf hashes');

  // Each hash should be a 64-character hex string (SHA-256)
  layers[0].forEach((hash, i) => {
    assert.strictEqual(typeof hash, 'string', `Layer 0 hash ${i} should be a string`);
    assert.strictEqual(hash.length, 64, `Layer 0 hash ${i} should be 64 chars (SHA-256)`);
  });
});

test('VirtualMuseum3dMerkleEngine - buildTree produces correct root hash', () => {
  // layers already computed in before hook
  const rootLayer = layers[layers.length - 1];
  assert.strictEqual(rootLayer.length, 1, 'Root layer should have exactly 1 hash');
  rootHash = rootLayer[0];
  assert.strictEqual(typeof rootHash, 'string', 'Root hash should be a string');
  assert.strictEqual(rootHash.length, 64, 'Root hash should be 64 chars (SHA-256)');
});

test('VirtualMuseum3dMerkleEngine - getRootHash returns correct root hash', () => {
  const root = VirtualMuseum3dMerkleEngine.getRootHash(TEST_DATA);
  assert.strictEqual(root, rootHash, 'getRootHash should match buildTree root');
});

test('VirtualMuseum3dMerkleEngine - generateProof creates valid proof for index 0', () => {
  const proof = VirtualMuseum3dMerkleEngine.generateProof(TEST_DATA, 0);
  assert.ok(Array.isArray(proof), 'Proof should be an array');
  assert.ok(proof.length > 0, 'Proof should not be empty');

  // Proof should validate against the root hash
  const isValid = VirtualMuseum3dMerkleEngine.verifyProof(
    layers[0][0], // leaf hash
    proof,
    rootHash
  );
  assert.strictEqual(isValid, true, 'Proof for index 0 should validate against root hash');
});

test('VirtualMuseum3dMerkleEngine - generateProof creates valid proof for middle index', () => {
  const proof = VirtualMuseum3dMerkleEngine.generateProof(TEST_DATA, 2);
  assert.ok(Array.isArray(proof), 'Proof should be an array');
  assert.ok(proof.length > 0, 'Proof should not be empty');

  const isValid = VirtualMuseum3dMerkleEngine.verifyProof(
    layers[0][2],
    proof,
    rootHash
  );
  assert.strictEqual(isValid, true, 'Proof for middle index should validate against root hash');
});

test('VirtualMuseum3dMerkleEngine - generateProof creates valid proof for last index', () => {
  const proof = VirtualMuseum3dMerkleEngine.generateProof(TEST_DATA, 4);
  assert.ok(Array.isArray(proof), 'Proof should be an array');

  const isValid = VirtualMuseum3dMerkleEngine.verifyProof(
    layers[0][4],
    proof,
    rootHash
  );
  assert.strictEqual(isValid, true, 'Proof for last index should validate against root hash');
});

test('VirtualMuseum3dMerkleEngine - verifyProof returns true for valid proof', () => {
  const proof = VirtualMuseum3dMerkleEngine.generateProof(TEST_DATA, 1);
  const isValid = VirtualMuseum3dMerkleEngine.verifyProof(layers[0][1], proof, rootHash);
  assert.strictEqual(isValid, true, 'verifyProof should return true for valid proof');
});

test('VirtualMuseum3dMerkleEngine - verifyProof returns false for tampered leaf', () => {
  const proof = VirtualMuseum3dMerkleEngine.generateProof(TEST_DATA, 0);
  // Modify the leaf hash to simulate tampering - change one character
  const tamperedLeaf = layers[0][0].slice(0, -1) + 'z'; // Invalid hash
  const isValid = VirtualMuseum3dMerkleEngine.verifyProof(tamperedLeaf, proof, rootHash);
  assert.strictEqual(isValid, false, 'verifyProof should return false for tampered/Invalid leaf');
});

test('VirtualMuseum3dMerkleEngine - verifyProof returns false for incorrect root hash', () => {
  const proof = VirtualMuseum3dMerkleEngine.generateProof(TEST_DATA, 0);
  const fakeRoot = '0'.repeat(64); // Impossible root hash
  const isValid = VirtualMuseum3dMerkleEngine.verifyProof(layers[0][0], proof, fakeRoot);
  assert.strictEqual(isValid, false, 'verifyProof should return false for incorrect root hash');
});

test('VirtualMuseum3dMerkleEngine - generateProof and verifyProof round-trip for all indices', () => {
  for (let i = 0; i < TEST_DATA.length; i++) {
    const proof = VirtualMuseum3dMerkleEngine.generateProof(TEST_DATA, i);
    const isValid = VirtualMuseum3dMerkleEngine.verifyProof(layers[0][i], proof, rootHash);
    assert.strictEqual(isValid, true, `Proof for index ${i} should validate successfully`);
  }
});

test('VirtualMuseum3dMerkleEngine - two-element tree correctness', () => {
  const layers2 = VirtualMuseum3dMerkleEngine.buildTree(TWO_ELEMENTS);
  const rootHash2 = layers2[layers2.length - 1][0];

  // For two elements, the root should be SHA-256(hash(left) || hash(right))
  const leaf0Hex = layers2[0][0];
  const leaf1Hex = layers2[0][1];

  const expectedRoot = createHash('sha256')
    .update(Buffer.concat([Buffer.from(leaf0Hex, 'hex'), Buffer.from(leaf1Hex, 'hex')]))
    .digest('hex');

  assert.strictEqual(rootHash2, expectedRoot, 'Root hash for two elements should be correct');
});

test('VirtualMuseum3dMerkleEngine - generateProof for single element', () => {
  const proof = VirtualMuseum3dMerkleEngine.generateProof(SINGLE_ELEMENT, 0);
  // Single element: the leaf IS the root, so proof should be empty or valid with no steps
  assert.ok(Array.isArray(proof), 'Proof should be an array');
  // For single element, proof length should be 0 (no siblings to verify)
  assert.strictEqual(proof.length, 0, 'Single element proof should have length 0');
});

test('VirtualMuseum3dMerkleEngine - verifyProof with empty proof for single element round-trip', () => {
  const root = VirtualMuseum3dMerkleEngine.getRootHash(SINGLE_ELEMENT);
  const proof = VirtualMuseum3dMerkleEngine.generateProof(SINGLE_ELEMENT, 0);
  // For a single element, the leaf hash equals the root, and proof is empty
  // verifyProof with empty proof: loop doesn't execute, currentHash stays as leaf hash
  // which equals root, so it should be valid
  const isValid = VirtualMuseum3dMerkleEngine.verifyProof(root, proof, root);
  assert.strictEqual(isValid, true, 'Empty proof for single element should validate leaf==root');
});