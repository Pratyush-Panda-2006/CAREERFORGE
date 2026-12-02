/**
 * Culinary Bistro - Merkle Tree Data Integrity & Cryptographic Proof Verification Engine
 * Calculates SHA-256 leaf hashes, builds balanced binary hash trees,
 * generates cryptographic audit paths, and verifies inclusion proofs.
 * 
 * Proof verification uses a consistent combining rule: when hashing two
 * hex hashes, they are sorted lexicographically before concatenation,
 * making the order independent and verifyProof(leaf, proof, root) work
 * without needing the original leaf index.
 */
import { createHash } from 'crypto';

export class CulinaryBistroMerkleEngine {
  /**
   * Constructs the Merkle engine with SHA-256 hash function.
   * Uses a consistent combine rule (sorted concatenation) for internal nodes
   * so that verifyProof works without the leaf index.
   */
  constructor() {
    this.hashFunc = (data) => {
      const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
      return createHash('sha256').update(buf).digest('hex');
    };
    this.combineFunc = (hash1, hash2) => {
      // Sort lexicographically so order doesn't matter:
      // hash(sorted) = hash(min(hash1,hash2) + max(hash1,hash2))
      const first = hash1 < hash2 ? hash1 : hash2;
      const second = hash1 < hash2 ? hash2 : hash1;
      const combined = first + second;
      return createHash('sha256').update(combined, 'utf8').digest('hex');
    };
    this.tree = null;
    this.rootHash = null;
  }

  /**
   * Build a balanced binary Merkle tree from a data array.
   * Each leaf is SHA-256 hashed. Internal nodes use combineFunc (sorted concatenation)
   * to ensure verifyProof works without the leaf index.
   * If the number of leaves is odd, the last leaf is duplicated.
   *
   * @param {Array} dataArray - Array of data items (strings or Buffer/Uint8Array)
   * @returns {Object} - The constructed tree with levels and leaf hashes
   */
  buildTree(dataArray) {
    if (!Array.isArray(dataArray) || dataArray.length === 0) {
      this.tree = {
        levels: [],
        leafHashes: [],
        rootHash: null,
        leafCount: 0,
      };
      this.rootHash = null;
      return this.tree;
    }

    // Hash each leaf
    const leafHashes = dataArray.map((item) => this.hashFunc(item));

    // Build the tree level by level (bottom-up)
    const levels = [];
    let currentLevel = leafHashes.slice();

    while (currentLevel.length > 0) {
      levels.push(currentLevel.slice());

      if (currentLevel.length === 1) {
        break;
      }

      const nextLevel = [];
      for (let i = 0; i < currentLevel.length; i += 2) {
        const left = currentLevel[i];
        const right = currentLevel[i + 1] || left; // duplicate last if odd
        nextLevel.push(this.combineFunc(left, right));
      }
      currentLevel = nextLevel;
    }

    this.tree = {
      levels,
      leafHashes,
      rootHash: currentLevel[0] || null,
      leafCount: dataArray.length,
    };
    this.rootHash = this.tree.rootHash;

    return this.tree;
  }

  /**
   * Get the root hash of the currently built tree.
   *
   * @returns {string|null} - The hex-encoded root hash, or null if no tree built
   */
  getRootHash() {
    if (this.tree) {
      return this.tree.rootHash;
    }
    return this.rootHash || null;
  }

  /**
   * Generate a cryptographic audit path (proof) for the leaf at the given index.
   * The proof is an array of sibling hashes needed to recompute the root hash.
   *
   * @param {number} index - Zero-based index of the leaf in the original data array
   * @returns {Array} - Array of sibling hashes (hex strings) forming the audit path
   * @throws {Error} If index is out of range or tree not built
   */
  generateProof(index) {
    if (!this.tree || this.tree.leafCount === 0) {
      throw new Error('Merkle tree not built. Call buildTree() first.');
    }
    if (index < 0 || index >= this.tree.leafCount) {
      throw new Error(`Index ${index} out of range for tree with ${this.tree.leafCount} leaves.`);
    }

    const proof = [];
    let currentLevel = this.tree.leafHashes.slice();
    let idx = index;

    while (currentLevel.length > 1) {
      const siblingIdx = idx % 2 === 0 ? idx + 1 : idx - 1;

      if (siblingIdx < currentLevel.length) {
        proof.push(currentLevel[siblingIdx]);
      }

      // Move up: parent index = floor(idx / 2)
      idx = Math.floor(idx / 2);

      // Compute next level hashes using combineFunc
      const levelSize = currentLevel.length;
      const nextLevelSize = Math.ceil(levelSize / 2);
      const nextLevel = [];

      for (let i = 0; i < nextLevelSize; i++) {
        const left = currentLevel[i * 2];
        const right = (i * 2 + 1 < levelSize) ? currentLevel[i * 2 + 1] : currentLevel[i * 2];
        nextLevel.push(this.combineFunc(left, right));
      }
      currentLevel = nextLevel;
    }

    return proof;
  }

  /**
   * Verify an inclusion proof: check that a leaf at the given index
   * is indeed part of a Merkle tree with the specified root hash.
   * Uses combineFunc (sorted concatenation) so order doesn't matter.
   *
   * @param {string} leaf - The hex-encoded leaf hash (SHA-256 of the original data)
   * @param {Array} proof - The audit path (array of sibling hex hashes) from generateProof()
   * @param {string} root - The expected root hash (hex string)
   * @returns {boolean} - True if the proof is valid, false otherwise
   */
  verifyProof(leaf, proof, root) {
    if (!proof || !Array.isArray(proof)) {
      return false;
    }

    let currentHash = leaf;

    for (const sibling of proof) {
      currentHash = this.combineFunc(currentHash, sibling);
    }

    return currentHash === root;
  }
}
