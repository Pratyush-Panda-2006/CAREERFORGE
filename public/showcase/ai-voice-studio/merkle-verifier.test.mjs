import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTree,
  generateProof,
  verifyProof,
} from './merkle-verifier.js';
import { createHash } from 'crypto';

// ============================================================
// Test Suite: Binary Tree Calculation
// ============================================================

test('AiVoiceStudioMerkleEngine - buildTree calculates SHA-256 leaf hashes correctly', () => {
  const data = ['hello', 'world'];
  const tree = buildTree(data);

  assert.ok(tree.rootHash !== '');
  assert.ok(tree.levels.length > 0);

  // First level should have 2 leaf hashes
  assert.equal(tree.levels[0].length, 2);

  // Each leaf should be SHA-256 of the data item
  assert.equal(tree.levels[0][0], createHash('sha256').update('hello').digest('hex'));
  assert.equal(tree.levels[0][1], createHash('sha256').update('world').digest('hex'));

  // Root should be hash of concatenated children
  const expectedRoot = createHash('sha256')
    .update(tree.levels[0][0] + tree.levels[0][1])
    .digest('hex');
  assert.equal(tree.rootHash, expectedRoot);
});

test('AiVoiceStudioMerkleEngine - buildTree handles single element', () => {
  const tree = buildTree(['solo']);

  assert.ok(tree.rootHash !== '');
  // Single element gets duplicated at level 0 for balanced tree
  assert.equal(tree.levels[0].length, 2);

  // Both level-0 entries are the hash of the single element
  const expectedLeafHash = createHash('sha256').update('solo').digest('hex');
  assert.equal(tree.levels[0][0], expectedLeafHash);
  assert.equal(tree.levels[0][1], expectedLeafHash);

  // Root should be hash of (leaf + leaf duplication)
  const leafHash = tree.levels[0][0];
  const expectedRoot = createHash('sha256').update(leafHash + leafHash).digest('hex');
  assert.equal(tree.rootHash, expectedRoot);
});

test('AiVoiceStudioMerkleEngine - buildTree handles empty array gracefully', () => {
  const tree = buildTree([]);

  assert.ok(tree.rootHash === '' || tree.rootHash === undefined);
  assert.ok(tree.levels.length === 0);
});

test('AiVoiceStudioMerkleEngine - buildTree with odd count duplicates last node at level 0', () => {
  // 3 items → level 0 has 4 nodes (3 original + 1 duplicated)
  const tree = buildTree(['a', 'b', 'c']);

  assert.ok(tree.rootHash !== '');
  // Level 0 should have 4 nodes (3 original + 1 duplicated via padding)
  assert.equal(tree.levels[0].length, 4);

  // The duplicated node should match the last original
  assert.equal(tree.levels[0][3], tree.levels[0][2]);
});

// ============================================================
// Test Suite: Proof Generation
// ============================================================

test('AiVoiceStudioMerkleEngine - generateProof produces siblings path for 2 leaves', () => {
  const data = ['x', 'y'];
  const tree = buildTree(data);
  const proof = generateProof(0, tree);

  // For 2 leaves, proof for index 0 should have 1 sibling (index 1)
  assert.ok(Array.isArray(proof));
  assert.equal(proof.length, 1);
  assert.equal(proof[0], tree.levels[0][1]);
});

test('AiVoiceStudioMerkleEngine - generateProof for middle index in larger tree', () => {
  const data = ['a', 'b', 'c', 'd', 'e'];
  const tree = buildTree(data);
  const proof = generateProof(2, tree);

  // Index 2 in a 5-element tree should have siblings along the path
  assert.ok(Array.isArray(proof));
  // Should have proof siblings for each level up to root
  assert.ok(proof.length > 0);
});

test('AiVoiceStudioMerkleEngine - generateProof for last index', () => {
  const data = ['a', 'b', 'c'];
  const tree = buildTree(data);
  const proof = generateProof(2, tree);

  assert.ok(Array.isArray(proof));
  assert.ok(proof.length > 0);
});

// ============================================================
// Test Suite: Proof Verification
// ============================================================

test('AiVoiceStudioMerkleEngine - verifyProof returns true for valid inclusion proof', () => {
  const data = ['apple', 'banana', 'cherry'];
  const tree = buildTree(data);

  for (let i = 0; i < data.length; i++) {
    const proof = generateProof(i, tree);
    const isValid = verifyProof(data[i], proof, tree.rootHash, i);
    assert.ok(isValid, `Proof for index ${i} should be valid`);
  }
});

test('AiVoiceStudioMerkleEngine - verifyProof returns false for tampered leaf', () => {
  const data = ['original data here'];
  const tree = buildTree(data);
  const proof = generateProof(0, tree);

  // Tamper with the leaf data
  const tampered = 'original data here (MODIFIED)';
  const isValid = verifyProof(tampered, proof, tree.rootHash);

  assert.ok(!isValid, 'Proof should be invalid for tampered leaf');
});

test('AiVoiceStudioMerkleEngine - verifyProof with wrong root hash', () => {
  const data = ['test'];
  const tree = buildTree(data);
  const proof = generateProof(0, tree);

  // Use a wrong root hash
  const isValid = verifyProof(data[0], proof, '0000000000000000000000000000000000000000000000000000000000000000');

  assert.ok(!isValid, 'Proof should be invalid with wrong root hash');
});

// ============================================================
// Test Suite: Integration & Round-trip
// ============================================================

test('AiVoiceStudioMerkleEngine - verifyProof round-trip for all indices (8 leaves)', () => {
  const testData = ['data0', 'data1', 'data2', 'data3', 'data4', 'data5', 'data6', 'data7'];
  const tree = buildTree(testData);

  // All proofs should verify successfully
  for (let i = 0; i < testData.length; i++) {
    const proof = generateProof(i, tree);
    const isValid = verifyProof(testData[i], proof, tree.rootHash, i);
    assert.ok(isValid, `Round-trip proof for index ${i} should be valid`);
  }
});

test('AiVoiceStudioMerkleEngine - tamper detection catches modified leaf', () => {
  const data = ['voice_sample_001', 'voice_sample_002', 'voice_sample_003'];
  const tree = buildTree(data);

  // Generate proof for first leaf
  const proof = generateProof(0, tree);

  // Modify the leaf data
  const modifiedData = [...data];
  modifiedData[0] = 'voice_sample_001_tampered';

  // Verify with modified data should fail
  const isValid = verifyProof(modifiedData[0], proof, tree.rootHash);
  assert.ok(!isValid, 'Tampered leaf proof should fail verification');
});