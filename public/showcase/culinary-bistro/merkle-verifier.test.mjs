import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { CulinaryBistroMerkleEngine } from './merkle-verifier.js';

describe('CulinaryBistroMerkleEngine (Issue #4080)', () => {
  let engine;

  beforeEach(() => {
    engine = new CulinaryBistroMerkleEngine();
  });

  describe('initialization', () => {
    it('creates engine with default SHA-256 hash function', () => {
      assert.ok(engine instanceof CulinaryBistroMerkleEngine);
    });

    it('has null root hash before tree is built', () => {
      assert.strictEqual(engine.getRootHash(), null);
    });
  });

  describe('buildTree', () => {
    it('builds tree from single data item', () => {
      const tree = engine.buildTree(['hello']);
      assert.ok(tree);
      assert.equal(tree.leafCount, 1);
      assert.ok(tree.rootHash !== null);
      assert.equal(tree.levels.length, 1);
      assert.equal(tree.levels[0].length, 1);
    });

    it('builds tree from multiple data items', () => {
      const data = ['apple', 'banana', 'cherry', 'date'];
      const tree = engine.buildTree(data);
      assert.ok(tree);
      assert.equal(tree.leafCount, 4);
      assert.ok(tree.rootHash !== null);
      assert.equal(tree.levels.length, 3); // 4 leaves -> 2 -> 1 = 3 levels
      assert.equal(tree.levels[0].length, 4);
      assert.equal(tree.levels[1].length, 2);
      assert.equal(tree.levels[2].length, 1);
    });

    it('builds tree with odd number of leaves (duplicates last)', () => {
      const data = ['apple', 'banana', 'cherry'];
      const tree = engine.buildTree(data);
      assert.ok(tree);
      assert.equal(tree.leafCount, 3);

      // With 3 leaves: level 0 has 3, level 1 should have 2 (duplicate last for odd)
      assert.equal(tree.levels[0].length, 3);
      assert.equal(tree.levels[1].length, 2);

      // Root should exist
      assert.ok(tree.rootHash !== null);
    });

    it('consistently produces same root hash for same data', () => {
      const data = ['test', 'data', 'more', 'stuff'];
      const tree1 = engine.buildTree(data);
      const tree2 = engine.buildTree(data);

      assert.strictEqual(tree1.rootHash, tree2.rootHash);
      assert.strictEqual(tree1.levels.length, tree2.levels.length);
    });

    it('leaf hashes are SHA-256 hex strings', () => {
      const data = ['hello', 'world'];
      const tree = engine.buildTree(data);

      tree.leafHashes.forEach((hash) => {
        assert.ok(typeof hash === 'string');
        assert.ok(hash.length === 64, `Expected 64-char hex string, got ${hash.length}`);
        assert.ok(/^[0-9a-f]+$/.test(hash));
      });
    });

    it('internal node hashes are also SHA-256 hex strings', () => {
      const data = ['foo', 'bar', 'baz', 'qux', 'quux'];
      const tree = engine.buildTree(data);

      // All levels should have valid hex hashes
      tree.levels.forEach((level, levelIdx) => {
        level.forEach((hash, idx) => {
          assert.ok(typeof hash === 'string');
          assert.ok(hash.length === 64, `Level ${levelIdx}, node [${idx}]: expected 64-char hex, got ${hash.length}`);
          /^[0-9a-f]+$/.test(hash);
        });
      });
    });

    it('root hash is consistent across builds', () => {
      const data = ['zeta', 'eta', 'theta', 'iota'];
      const tree1 = engine.buildTree(data);
      const tree2 = engine.buildTree(data);

      assert.strictEqual(tree1.rootHash, tree2.rootHash);
    });
  });

  describe('getRootHash', () => {
    it('returns null when no tree built', () => {
      assert.strictEqual(engine.getRootHash(), null);
    });

    it('returns the root hash after building a tree', () => {
      const tree = engine.buildTree(['data', 'integrity']);
      assert.notStrictEqual(engine.getRootHash(), null);
      assert.strictEqual(engine.getRootHash(), tree.rootHash);
    });
  });

  describe('generateProof', () => {
    beforeEach(() => {
      engine.buildTree(['alpha', 'beta', 'gamma', 'delta']);
    });

    it('generates proof for first leaf (index 0)', () => {
      const proof = engine.generateProof(0);
      assert.ok(Array.isArray(proof));
      assert.ok(proof.length > 0);
      proof.forEach((sibling) => {
        assert.ok(typeof sibling === 'string');
        assert.ok(sibling.length === 64, `Expected 64-char hex string, got ${sibling.length}`);
        assert.ok(/^[0-9a-f]+$/.test(sibling));
      });
    });

    it('generates proof for last leaf', () => {
      const proof = engine.generateProof(3);
      assert.ok(Array.isArray(proof));
      proof.forEach((sibling) => {
        assert.ok(typeof sibling === 'string');
        assert.ok(sibling.length === 64);
      });
    });

    it('generates proof for middle leaf', () => {
      const proof = engine.generateProof(2);
      assert.ok(Array.isArray(proof));
      proof.forEach((sibling) => {
        assert.ok(typeof sibling === 'string');
        assert.ok(sibling.length === 64);
      });
    });

    it('proof validates correctly for all leaves', () => {
      const data = ['zeta', 'eta', 'theta', 'iota'];
      engine.buildTree(data);
      const rootHash = engine.getRootHash();

      for (let i = 0; i < data.length; i++) {
        const proof = engine.generateProof(i);
        const leafHash = engine.tree.leafHashes[i];
        const isValid = engine.verifyProof(leafHash, proof, rootHash);
        assert.ok(isValid, `Proof for index ${i} should be valid, but got invalid`);
      }
    });

    it('proof length matches tree depth minus one', () => {
      const proof0 = engine.generateProof(0);
      const proof3 = engine.generateProof(3);
      // 4 leaves: depth is 3 levels, proof has 2 siblings
      assert.equal(proof0.length, 2);
      assert.equal(proof3.length, 2);
    });
  });

  describe('verifyProof', () => {
    beforeEach(() => {
      engine.buildTree(['mango', 'kiwi', 'papaya', 'plum']);
    });

    it('returns true for valid proof', () => {
      const proof = engine.generateProof(1);
      const leafHash = engine.tree.leafHashes[1];
      const rootHash = engine.getRootHash();
      const result = engine.verifyProof(leafHash, proof, rootHash);
      assert.strictEqual(result, true);
    });

    it('returns false for invalid proof (wrong root)', () => {
      const proof = engine.generateProof(1);
      const leafHash = engine.tree.leafHashes[1];
      const fakeRoot = '0'.repeat(64);
      const result = engine.verifyProof(leafHash, proof, fakeRoot);
      assert.strictEqual(result, false);
    });

    it('returns false for empty proof with mismatched root', () => {
      const result = engine.verifyProof('abc', [], 'def');
      assert.strictEqual(result, false);
    });

    it('returns true when leaf hash equals root (single leaf)', () => {
      engine.buildTree(['solo']);
      const proof = engine.generateProof(0);
      // Single leaf: proof should be empty, root is the leaf hash itself
      assert.strictEqual(proof.length, 0);
      const result = engine.verifyProof(engine.tree.leafHashes[0], proof, engine.getRootHash());
      assert.strictEqual(result, true);
    });

    it('returns false when proof does not match leaf', () => {
      engine.buildTree(['a', 'b']);
      const proof = engine.generateProof(0);
      const result = engine.verifyProof('different_leaf_hash', proof, engine.getRootHash());
      assert.strictEqual(result, false);
    });
  });

  describe('tamper detection', () => {
    it('detects tampering by verifying proof against modified root', () => {
      engine.buildTree(['orange', 'peach', 'pear', 'plum']);

      // Get original leaf hash
      const originalLeafHash = engine.tree.leafHashes[1];

      // Build tree with tampered data (modify leaf at index 1)
      const data = ['orange', 'tampered_val', 'pear', 'plum'];
      const tamperedTree = engine.buildTree(data);
      const newRoot = engine.getRootHash();

      // Generate proof for index 1 on the tampered tree
      const proof = engine.generateProof(1);

      // Verify original leaf hash against new (tampered) root
      const isValid = engine.verifyProof(originalLeafHash, proof, newRoot);

      // Original leaf hash should NOT validate against tampered root
      assert.strictEqual(isValid, false);
    });

    it('valid proof works for original unmodified tree', () => {
      engine.buildTree(['a', 'b', 'c', 'd']);

      // Verify all proofs are valid for the original tree
      for (let i = 0; i < 4; i++) {
        const proof = engine.generateProof(i);
        const isValid = engine.verifyProof(engine.tree.leafHashes[i], proof, engine.getRootHash());
        assert.strictEqual(isValid, true);
      }
    });
  });

  describe('edge cases', () => {
    it('handles empty array', () => {
      const tree = engine.buildTree([]);
      assert.equal(tree.leafCount, 0);
      assert.strictEqual(tree.rootHash, null);
    });

    it('handles duplicate data values', () => {
      const data = ['same', 'same', 'same', 'same'];
      const tree = engine.buildTree(data);
      assert.equal(tree.leafCount, 4);
      assert.ok(tree.rootHash !== null);

      // All leaves have same source data but different positions
      assert.ok(tree.levels[0][0] === tree.levels[0][1]);
      assert.ok(tree.levels[0][0] === tree.levels[0][2]);
      assert.ok(tree.levels[0][0] === tree.levels[0][3]);
    });

    it('verifyProof works with manually crafted proof', () => {
      engine.buildTree(['hello', 'world']);
      const rootHash = engine.getRootHash();
      const proof = engine.generateProof(0);

      // Tamper with the proof by adding a wrong sibling
      const badProof = [...proof, '0'.repeat(64)];
      const result = engine.verifyProof(engine.tree.leafHashes[0], badProof, rootHash);
      assert.strictEqual(result, false);
    });

    it('verifyProof rejects proof that leads to different root', () => {
      engine.buildTree(['one', 'two']);
      const rootHash = engine.getRootHash();
      const proof = engine.generateProof(1);

      // Use a completely different root
      const result = engine.verifyProof(engine.tree.leafHashes[1], proof, 'abcdef'.repeat(8));
      assert.strictEqual(result, false);
    });
  });
});
