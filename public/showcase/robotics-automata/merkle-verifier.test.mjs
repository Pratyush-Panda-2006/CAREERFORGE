import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'crypto';
import { RoboticsAutomataMerkleEngine } from './merkle-verifier.js';

// Sample test data
const SAMPLE_TRANSACTIONS = [
  'robot-arm-calibration-2026-01',
  'sensor-fusion-lidar-scan',
  'joint-torque-measurement',
  'battery-voltage-reading',
  'end-effector-position',
];

const SAMPLE_OBJECT_DATA = [
  { id: 'BOT-001', torqueNm: 45.2, status: 'ONLINE' },
  { id: 'BOT-002', torqueNm: 12.8, status: 'CALIBRATING' },
  { id: 'BOT-003', torqueNm: 78.5, status: 'ONLINE' },
  { id: 'BOT-004', torqueNm: 33.1, status: 'OFFLINE' },
];

function createEngine() {
  return new RoboticsAutomataMerkleEngine();
}

// --- Tree Build Tests ---

test('RoboticsAutomataMerkleEngine - builds tree from string array', () => {
  const engine = createEngine();
  const tree = engine.buildTree(SAMPLE_TRANSACTIONS);

  // Verify root hash exists and is 32 bytes
  assert.ok(tree.rootHash);
  assert.strictEqual(tree.rootHash.length, 32);
  assert.ok(Array.isArray(tree.levels));
  assert.strictEqual(tree.leafCount, 5);
});

test('RoboticsAutomataMerkleEngine - builds tree from object array', () => {
  const engine = createEngine();
  const tree = engine.buildTree(SAMPLE_OBJECT_DATA);

  assert.ok(tree.rootHash);
  assert.strictEqual(tree.rootHash.length, 32);
  assert.ok(Array.isArray(tree.levels));
  assert.strictEqual(tree.leafCount, 4);
});

test('RoboticsAutomataMerkleEngine - single element tree', () => {
  const engine = createEngine();
  const tree = engine.buildTree(['single-item']);

  assert.ok(tree.rootHash);
  assert.strictEqual(tree.rootHash.length, 32);
  assert.strictEqual(tree.leafCount, 1);
  // Single element: level 0 has 1 element, which IS the root
  assert.strictEqual(tree.levels.length, 1);
  assert.strictEqual(tree.levels[0].length, 1);
  // Proof for the single leaf is empty since the leaf IS the root
  const proof = engine.generateProof(0);
  assert.strictEqual(proof.length, 0, 'Proof for single leaf should be empty (leaf is root)');
});

test('RoboticsAutomataMerkleEngine - two element tree', () => {
  const engine = createEngine();
  const tree = engine.buildTree(['a', 'b']);

  assert.ok(tree.rootHash);
  assert.strictEqual(tree.rootHash.length, 32);
  assert.strictEqual(tree.leafCount, 2);
  // 2 leaves -> 1 internal node -> root
  assert.strictEqual(tree.levels.length, 2);
  assert.strictEqual(tree.levels[0].length, 2); // leaf level
  assert.strictEqual(tree.levels[1].length, 1); // root level
});

// --- Proof Generation Tests ---

test('RoboticsAutomataMerkleEngine - generates correct proof for all indices', () => {
  const engine = createEngine();
  const tree = engine.buildTree(SAMPLE_TRANSACTIONS);

  // Generate proof for each leaf index
  for (let i = 0; i < tree.leafCount; i++) {
    const proof = engine.generateProof(i);
    assert.ok(Array.isArray(proof), `Proof for index ${i} should be an array`);
    assert.ok(proof.length > 0, `Proof for index ${i} should not be empty`);
  }
});

test('RoboticsAutomataMerkleEngine - valid proof returns true for index 0', () => {
  const engine = createEngine();
  const tree = engine.buildTree(SAMPLE_TRANSACTIONS);

  const proof = engine.generateProof(0);
  const isValid = engine.verifyProof(tree.levels[0][0], proof, tree.rootHash);

  assert.strictEqual(isValid, true, 'Proof for index 0 should validate against root hash');
});

test('RoboticsAutomataMerkleEngine - valid proof returns true for middle index', () => {
  const engine = createEngine();
  const tree = engine.buildTree(SAMPLE_TRANSACTIONS);

  const proof = engine.generateProof(2); // middle leaf
  const isValid = engine.verifyProof(tree.levels[0][2], proof, tree.rootHash, 2);

  assert.strictEqual(isValid, true, 'Proof for middle index should validate against root hash');
});

test('RoboticsAutomataMerkleEngine - valid proof returns true for last index', () => {
  const engine = createEngine();
  const tree = engine.buildTree(SAMPLE_TRANSACTIONS);

  const proof = engine.generateProof(tree.leafCount - 1); // last leaf
  const isValid = engine.verifyProof(tree.levels[0][tree.leafCount - 1], proof, tree.rootHash, tree.leafCount - 1);

  assert.strictEqual(isValid, true, 'Proof for last index should validate against root hash');
});

// --- Tamper Detection Tests ---

test('RoboticsAutomataMerkleEngine - tamper detection modifies proof verification', () => {
  const engine = createEngine();
  const tree = engine.buildTree(SAMPLE_TRANSACTIONS);

  const originalProof = engine.generateProof(0);

  // Tamper with the leaf hash by flipping the first bit
  const tamperedHash = new Uint8Array(tree.levels[0][0].length);
  const originalBuf = new Uint8Array(tree.levels[0][0]);
  for (let i = 0; i < originalBuf.length; i++) {
    tamperedHash[i] = originalBuf[i] ^ 0x01; // flip LSB
  }

  const isValid = engine.verifyProof(tamperedHash, originalProof, tree.rootHash);

  assert.strictEqual(isValid, false, 'Tampered leaf hash should NOT validate against root hash');
});

test('RoboticsAutomataMerkleEngine - proof verification with wrong root hash', () => {
  const engine = createEngine();
  const tree = engine.buildTree(SAMPLE_TRANSACTIONS);

  const proof = engine.generateProof(0);

  // Use a wrong root hash (all zeros)
  const wrongRoot = new Uint8Array(32);

  const isValid = engine.verifyProof(tree.levels[0][0], proof, wrongRoot);

  assert.strictEqual(isValid, false, 'Proof should not validate with wrong root hash');
});

test('RoboticsAutomataMerkleEngine - proof verification with modified leaf data', () => {
  const engine = createEngine();
  const tree = engine.buildTree(SAMPLE_TRANSACTIONS);

  const originalProof = engine.generateProof(1);

  // Use hash of completely different data
  const modifiedHash = createHash('sha256').update('completely-different-data-xyz').digest();

  const isValid = engine.verifyProof(modifiedHash, originalProof, tree.rootHash, 1);

  assert.strictEqual(isValid, false, 'Modified leaf data should not validate against original root');
});

// --- Determinism & Consistency Tests ---

test('RoboticsAutomataMerkleEngine - deterministic tree builds same root', () => {
  const engine = createEngine();
  const tree1 = engine.buildTree(SAMPLE_TRANSACTIONS);
  const tree2 = engine.buildTree([...SAMPLE_TRANSACTIONS]); // copy

  assert.strictEqual(tree1.rootHash.equals(tree2.rootHash), true, 'Same data should produce identical root hashes');
});

test('RoboticsAutomataMerkleEngine - getRootHash returns correct value', () => {
  const engine = createEngine();
  const tree = engine.buildTree(SAMPLE_TRANSACTIONS);

  const root = engine.getRootHash();

  assert.strictEqual(root.equals(tree.rootHash), true, 'getRootHash() should return the same as buildTree() rootHash');
});

test('RoboticsAutomataMerkleEngine - edge case: empty data array', () => {
  const engine = createEngine();
  const tree = engine.buildTree([]);

  assert.ok(tree.rootHash);
  assert.strictEqual(tree.rootHash.length, 32);
  assert.strictEqual(tree.leafCount, 0);
});

test('RoboticsAutomataMerkleEngine - consistent proof lengths across tree sizes', () => {
  // Test various sizes
  const sizes = [1, 2, 3, 4, 5, 7, 8, 9, 15, 16, 31, 32, 64, 100];

  for (const size of sizes) {
    const data = Array.from({ length: size }, (_, i) => `data-${i}`);
    const engine = createEngine();
    const tree = engine.buildTree(data);

    for (let i = 0; i < size; i++) {
      const proof = engine.generateProof(i);
      assert.ok(Array.isArray(proof), `Proof array should be returned for size ${size}, index ${i}`);
      // For single-leaf tree, proof is empty (leaf is root); for others, proof has siblings
      if (size === 1) {
        assert.strictEqual(proof.length, 0, `Proof for size ${size}, index ${i} should be empty (leaf is root)`);
      } else {
        assert.ok(proof.length > 0, `Proof should have at least 1 element for size ${size}, index ${i}`);
      }
    }
  }
});