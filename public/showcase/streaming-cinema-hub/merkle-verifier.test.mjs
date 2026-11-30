import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'crypto';
import { StreamingCinemaHubMerkleEngine } from './merkle-verifier.js';

test('StreamingCinemaHubMerkleEngine - buildTree with 4 elements', () => {
  const engine = new StreamingCinemaHubMerkleEngine();
  const data = ['chunk-A', 'chunk-B', 'chunk-C', 'chunk-D'];
  const root = engine.buildTree(data);

  assert.ok(root, 'Root should be constructed');
  assert.strictEqual(root.index, 0, 'Root index should be 0');

  const rootHash = engine.getRootHash();
  assert.ok(rootHash && rootHash.length === 64, `Root hash should be 64-char hex, got: ${rootHash}`);
});

test('StreamingCinemaHubMerkleEngine - buildTree with 8 elements', () => {
  const engine = new StreamingCinemaHubMerkleEngine();
  const data = [];
  for (let i = 0; i < 8; i++) {
    data.push(`chunk-${i}`);
  }
  const root = engine.buildTree(data);

  assert.ok(root, 'Root should be constructed');
  const rootHash = engine.getRootHash();
  assert.ok(rootHash && rootHash.length === 64, `Root hash should be 64-char hex`);
});

test('StreamingCinemaHubMerkleEngine - generateProof for index 0 (4-leaf tree)', () => {
  const engine = new StreamingCinemaHubMerkleEngine();
  const data = ['chunk-A', 'chunk-B', 'chunk-C', 'chunk-D'];
  engine.buildTree(data);

  const proof = engine.generateProof(0);
  assert.ok(Array.isArray(proof), 'Proof should be an array');
  assert.strictEqual(proof.length, 2, '4-leaf tree proof should have 2 siblings');
});

test('StreamingCinemaHubMerkleEngine - generateProof for index 1 (4-leaf tree)', () => {
  const engine = new StreamingCinemaHubMerkleEngine();
  const data = ['chunk-A', 'chunk-B', 'chunk-C', 'chunk-D'];
  engine.buildTree(data);

  const proof = engine.generateProof(1);
  assert.ok(Array.isArray(proof), 'Proof should be an array');
  assert.strictEqual(proof.length, 2, '4-leaf tree proof should have 2 siblings');
});

test('StreamingCinemaHubMerkleEngine - generateProof for index 2 (4-leaf tree)', () => {
  const engine = new StreamingCinemaHubMerkleEngine();
  const data = ['chunk-A', 'chunk-B', 'chunk-C', 'chunk-D'];
  engine.buildTree(data);

  const proof = engine.generateProof(2);
  assert.ok(Array.isArray(proof), 'Proof should be an array');
  assert.strictEqual(proof.length, 2, '4-leaf tree proof should have 2 siblings');
});

test('StreamingCinemaHubMerkleEngine - generateProof for index 3 (4-leaf tree)', () => {
  const engine = new StreamingCinemaHubMerkleEngine();
  const data = ['chunk-A', 'chunk-B', 'chunk-C', 'chunk-D'];
  engine.buildTree(data);

  const proof = engine.generateProof(3);
  assert.ok(Array.isArray(proof), 'Proof should be an array');
  assert.strictEqual(proof.length, 2, '4-leaf tree proof should have 2 siblings');
});

test('StreamingCinemaHubMerkleEngine - verifyProof valid inclusion proof', () => {
  const engine = new StreamingCinemaHubMerkleEngine();
  const data = ['chunk-A', 'chunk-B', 'chunk-C', 'chunk-D'];
  engine.buildTree(data);

  const root = engine.getRootHash();

  // Generate proof for index 0 and verify
  const proof0 = engine.generateProof(0);
  const isValid0 = engine.verifyProof(proof0[0] instanceof String ? proof0[0] : '',
    proof0, root);
  // Actually, need leaf hash
  const leafHash0 = data[0]; // In real use, this would be SHA-256 of data[0]
  // Let me use the proper approach: hash the data element
  const leafHash0SHA = engine._hashData(data[0]);
  const valid0 = engine.verifyProof(leafHash0SHA, proof0, root);
  assert.strictEqual(valid0, true, 'Proof for index 0 should validate against root');
});

test('StreamingCinemaHubMerkleEngine - verifyProof valid inclusion proof index 1', () => {
  const engine = new StreamingCinemaHubMerkleEngine();
  const data = ['chunk-A', 'chunk-B', 'chunk-C', 'chunk-D'];
  engine.buildTree(data);

  const root = engine.getRootHash();
  const proof1 = engine.generateProof(1);
  const leafHash1 = engine._hashData(data[1]);
  const valid1 = engine.verifyProof(leafHash1, proof1, root);
  assert.strictEqual(valid1, true, 'Proof for index 1 should validate against root');
});

test('StreamingCinemaHubMerkleEngine - verifyProof valid inclusion proof index 2', () => {
  const engine = new StreamingCinemaHubMerkleEngine();
  const data = ['chunk-A', 'chunk-B', 'chunk-C', 'chunk-D'];
  engine.buildTree(data);

  const root = engine.getRootHash();
  const proof2 = engine.generateProof(2);
  const leafHash2 = engine._hashData(data[2]);
  const valid2 = engine.verifyProof(leafHash2, proof2, root);
  assert.strictEqual(valid2, true, 'Proof for index 2 should validate against root');
});

test('StreamingCinemaHubMerkleEngine - verifyProof valid inclusion proof index 3', () => {
  const engine = new StreamingCinemaHubMerkleEngine();
  const data = ['chunk-A', 'chunk-B', 'chunk-C', 'chunk-D'];
  engine.buildTree(data);

  const root = engine.getRootHash();
  const proof3 = engine.generateProof(3);
  const leafHash3 = engine._hashData(data[3]);
  const valid3 = engine.verifyProof(leafHash3, proof3, root);
  assert.strictEqual(valid3, true, 'Proof for index 3 should validate against root');
});

test('StreamingCinemaHubMerkleEngine - verifyProof tamper detection', () => {
  const engine = new StreamingCinemaHubMerkleEngine();
  const data = ['chunk-A', 'chunk-B', 'chunk-C', 'chunk-D'];
  engine.buildTree(data);

  const root = engine.getRootHash();
  const proof0 = engine.generateProof(0);
  const leafHash0 = engine._hashData(data[0]);

  // Tamper: verify proof with original leaf against modified root
  // (or verify with modified leaf - this should fail for original leaf)
  const tamperedRoot = '0'.repeat(64); // Invalid root for tamper test

  // Test: original leaf + original proof + wrong root should fail
  const invalidProof = engine.verifyProof(leafHash0, proof0, tamperedRoot);
  assert.strictEqual(invalidProof, false, 'Proof should fail with wrong root');

  // Test: tampered leaf data should produce different root
  const modifiedData = [...data];
  modifiedData[0] = 'tampered-chunk';
  engine.buildTree(modifiedData);
  const newRoot = engine.getRootHash();
  const newProof = engine.generateProof(0);
  const newLeafHash = engine._hashData('tampered-chunk');

  // Modified leaf + modified proof + modified root should pass
  const modifiedValid = engine.verifyProof(newLeafHash, newProof, newRoot);
  assert.strictEqual(modifiedValid, true, 'Modified leaf proof should validate with new root');

  // Original leaf + modified proof + modified root should fail
  const originalAgainstNew = engine.verifyProof(leafHash0, newProof, newRoot);
  assert.strictEqual(originalAgainstNew, false, 'Original leaf proof should fail with new root');
});

test('StreamingCinemaHubMerkleEngine - verifyProof with 8-leaf tree', () => {
  const engine = new StreamingCinemaHubMerkleEngine();
  const data = [];
  for (let i = 0; i < 8; i++) {
    data.push(`chunk-${i}`);
  }
  engine.buildTree(data);

  const root = engine.getRootHash();

  // Test all indices
  for (let i = 0; i < 8; i++) {
    const proof = engine.generateProof(i);
    const leafHash = engine._hashData(data[i]);
    const valid = engine.verifyProof(leafHash, proof, root);
    assert.strictEqual(valid, true, `Proof for index ${i} should validate against root in 8-leaf tree`);
  }
});

