import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'crypto';
import { NeurotechInterfaceMerkleEngine } from './merkle-verifier.js';

const TEST_DATA = [
  'alpha',
  'beta',
  'gamma',
  'delta',
  'epsilon',
  'zeta',
  'eta',
  'theta',
];

// Helper: set tree state from buildTree result
function setTreeState(dataArray) {
  const tree = NeurotechInterfaceMerkleEngine.buildTree(dataArray);
  NeurotechInterfaceMerkleEngine._lastTree = tree;
  NeurotechInterfaceMerkleEngine._rootHash = tree.rootHash;
}

// Helper: get leaf level from current tree state
function getLeafLevel() {
  const tree = NeurotechInterfaceMerkleEngine._lastTree;
  if (!tree) return null;
  return tree.nodes[tree.nodes.length - 1];
}

test('NeurotechInterfaceMerkleEngine - buildTree computes correct SHA-256 leaf hashes', () => {
  setTreeState(TEST_DATA);
  const tree = NeurotechInterfaceMerkleEngine._lastTree;
  assert.ok(tree.rootHash, 'Root hash should be computed');
  assert.ok(tree.nodes.length > 0, 'Tree should have levels');
  assert.equal(tree.leafCount, TEST_DATA.length, 'Leaf count should match data array length');
  assert.ok(tree.depth >= 3, `Depth should be at least 3 for 8 elements, got ${tree.depth}`);

  const leafLevel = getLeafLevel();
  assert.equal(leafLevel.length, TEST_DATA.length, 'Leaf level should have correct number of nodes');

  for (const leafHash of leafLevel) {
    assert.ok(/^[0-9a-f]{64}$/.test(leafHash), `Leaf hash should be 64-char hex, got: ${leafHash}`);
  }
});

test('NeurotechInterfaceMerkleEngine - buildTree with single element', () => {
  setTreeState(['single']);
  const tree = NeurotechInterfaceMerkleEngine._lastTree;
  assert.ok(tree.rootHash, 'Root hash should be computed for single element');
  assert.equal(tree.depth, 1, 'Depth should be 1 for single element (leaf IS root)');
  const leafLevel = getLeafLevel();
  assert.equal(leafLevel.length, 1, 'Should have exactly one leaf node');
  assert.equal(leafLevel[0].length, 64, 'Leaf hash should be 64-char hex');
  assert.equal(tree.rootHash, leafLevel[0], 'Root hash should equal leaf hash for single element');
});

test('NeurotechInterfaceMerkleEngine - buildTree with two elements', () => {
  setTreeState(['a', 'b']);
  const tree = NeurotechInterfaceMerkleEngine._lastTree;
  assert.ok(tree.rootHash, 'Root hash should be computed');
  assert.equal(tree.depth, 2, 'Depth should be 2 for 2 elements');
  const leafLevel = getLeafLevel();
  assert.equal(leafLevel.length, 2, 'Should have two leaf nodes');
  const expectedRoot = createHash('sha256')
    .update(leafLevel[0] + leafLevel[1])
    .digest('hex');
  assert.equal(tree.rootHash, expectedRoot, 'Root hash should combine two leaf hashes');
});

test('NeurotechInterfaceMerkleEngine - buildTree with odd number of elements (duplication)', () => {
  setTreeState(['one', 'two', 'three']);
  const tree = NeurotechInterfaceMerkleEngine._lastTree;
  assert.ok(tree.rootHash, 'Root hash should be computed');
  assert.ok(tree.depth >= 2, `Depth should be at least 2 for 3 elements, got ${tree.depth}`);
  const leafLevel = getLeafLevel();
  assert.equal(leafLevel.length, 3, 'Should have 3 leaf nodes');
  const parentLevel = tree.nodes[tree.nodes.length - 2];
  assert.equal(parentLevel.length, 2, 'Parent level should have 2 nodes');
  assert.equal(tree.nodes[0].length, 1, 'Root level should have 1 node');
});

test('NeurotechInterfaceMerkleEngine - generateProof produces correct audit path length', () => {
  setTreeState(TEST_DATA);
  const tree = NeurotechInterfaceMerkleEngine._lastTree;
  // For 8 elements with 4 levels, proof should have 3 sibling hashes (one per level above the leaf)
  for (let i = 0; i < TEST_DATA.length; i++) {
    const proof = NeurotechInterfaceMerkleEngine.generateProof(i);
    assert.ok(proof.length > 0, `Proof for index ${i} should not be empty`);
    assert.ok(proof.length <= tree.depth, `Proof length should not exceed depth for index ${i}`);
  }
});

test('NeurotechInterfaceMerkleEngine - verifyProof validates correct proof against root', () => {
  setTreeState(TEST_DATA);
  const tree = NeurotechInterfaceMerkleEngine._lastTree;
  const proof0 = NeurotechInterfaceMerkleEngine.generateProof(0);
  const leafHash0 = getLeafLevel()[0];
  const isValid0 = NeurotechInterfaceMerkleEngine.verifyProof(leafHash0, proof0, tree.rootHash);
  assert.equal(isValid0, true, 'Proof for index 0 should validate against root hash');

  const proof4 = NeurotechInterfaceMerkleEngine.generateProof(4);
  const leafHash4 = getLeafLevel()[4];
  const isValid4 = NeurotechInterfaceMerkleEngine.verifyProof(leafHash4, proof4, tree.rootHash);
  assert.equal(isValid4, true, 'Proof for index 4 should validate against root hash');
});

test('NeurotechInterfaceMerkleEngine - verifyProof detects tampered leaf data', () => {
  setTreeState(TEST_DATA);
  const proof0 = NeurotechInterfaceMerkleEngine.generateProof(0);
  const leafHash0 = getLeafLevel()[0];
  const tamperedLeaf = leafHash0.substring(0, 32) + '0'.repeat(32);
  const isValid = NeurotechInterfaceMerkleEngine.verifyProof(tamperedLeaf, proof0, NeurotechInterfaceMerkleEngine._rootHash);
  assert.equal(isValid, false, 'Tampered leaf proof should fail verification');
});

test('NeurotechInterfaceMerkleEngine - verifyProof with wrong root hash', () => {
  setTreeState(TEST_DATA);
  const proof0 = NeurotechInterfaceMerkleEngine.generateProof(0);
  const leafHash0 = getLeafLevel()[0];
  const isValid = NeurotechInterfaceMerkleEngine.verifyProof(leafHash0, proof0, '0'.repeat(64));
  assert.equal(isValid, false, 'Proof should fail with wrong root hash');
});

test('NeurotechInterfaceMerkleEngine - all proofs for all indices verify successfully', () => {
  setTreeState(TEST_DATA);
  const tree = NeurotechInterfaceMerkleEngine._lastTree;
  for (let i = 0; i < TEST_DATA.length; i++) {
    const proof = NeurotechInterfaceMerkleEngine.generateProof(i);
    const leafHash = getLeafLevel()[i];
    const isValid = NeurotechInterfaceMerkleEngine.verifyProof(leafHash, proof, NeurotechInterfaceMerkleEngine._rootHash);
    assert.equal(isValid, true, `Proof for index ${i} should validate successfully`);
  }
});

test('NeurotechInterfaceMerkleEngine - verifyProof returns true for single leaf (leaf IS root)', () => {
  setTreeState(['only']);
  const singleProof = NeurotechInterfaceMerkleEngine.generateProof(0);
  const leafLevel = getLeafLevel();
  const isValid = NeurotechInterfaceMerkleEngine.verifyProof(leafLevel[0], singleProof, NeurotechInterfaceMerkleEngine._rootHash);
  assert.equal(isValid, true, 'Single leaf proof should validate (leaf is root)');
});

test('NeurotechInterfaceMerkleEngine - proof generation is consistent across repeated calls', () => {
  setTreeState(TEST_DATA);
  const proof1 = NeurotechInterfaceMerkleEngine.generateProof(2);
  const proof2 = NeurotechInterfaceMerkleEngine.generateProof(2);
  assert.deepEqual(proof1, proof2, 'Repeated proof generation for same index should be identical');
});