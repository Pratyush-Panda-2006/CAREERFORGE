/**
 * Neurotech Interface — Merkle Tree Data Integrity & Cryptographic Proof Verification
 * Issue #4201 — NSoC '26 Level 3 Feature
 * Isolated module: All code resides exclusively in merkle-verifier.{html,css,js,test.mjs}
 */

import { createHash } from 'crypto';

/**
 * Core Merkle Tree Engine for Neurotech Interface
 * Calculates SHA-256 leaf hashes, builds balanced binary hash trees,
 * generates cryptographic audit paths, and verifies inclusion proofs.
 */
export class NeurotechInterfaceMerkleEngine {
  /**
   * Static private state tracking the last built tree.
   * @type {object|null}
   * @private
   */
  static _lastTree = null;
  static _rootHash = null;

  /**
   * Build the Merkle tree from a data array.
   * Calculates SHA-256 leaf hashes, builds a balanced binary hash tree,
   * and sets internal state for subsequent method calls.
   * @param {Array<string|Buffer|Uint8Array>} dataArray - Array of data items
   * @returns {object} - Tree structure {nodes, rootHash, depth, leafCount, dataArray}
   */
  static buildTree(dataArray) {
    if (!Array.isArray(dataArray) || dataArray.length === 0) {
      this._lastTree = null;
      this._rootHash = null;
      return { nodes: [], rootHash: null, depth: 0, leafCount: 0, dataArray: [] };
    }

    // Step 1: Hash each leaf node using SHA-256
    const leaves = dataArray.map((item) => {
      const buf = Buffer.isBuffer(item) ? item : Buffer.from(String(item));
      return createHash('sha256').update(buf).digest('hex');
    });

    // Step 2: Build balanced binary tree bottom-up
    // If odd number of nodes at any level, duplicate the last node
    let currentLevel = [...leaves];
    const levels = [[...leaves]]; // store levels bottom-up

    while (currentLevel.length > 1) {
      const nextLevel = [];

      for (let i = 0; i < currentLevel.length; i += 2) {
        const left = currentLevel[i];
        const right = currentLevel[i + 1] || left; // duplicate last if odd
        const parentHash = createHash('sha256')
          .update(left + right)
          .digest('hex');
        nextLevel.push(parentHash);
      }

      currentLevel = nextLevel;
      levels.push(currentLevel);
    }

    // levels currently: [leaves, level_above, ..., root] (bottom-up)
    // Reverse so that levels[0] = root, levels[levels.length-1] = leaves (top-down)
    const levelsTopDown = levels.reverse();

    const rootHash = levelsTopDown[0][0];
    const depth = levelsTopDown.length; // number of levels from root to leaves

    this._lastTree = {
      nodes: levelsTopDown,
      rootHash,
      depth,
      leafCount: dataArray.length,
      dataArray,
    };
    this._rootHash = rootHash;

    return {
      nodes: levelsTopDown,
      rootHash,
      depth,
      leafCount: dataArray.length,
    };
  }

  /**
   * Gets the root hash of the currently built tree.
   * @returns {string|null} - The root hash hex string, or null if no tree built
   */
  static getRootHash() {
    return this._rootHash || null;
  }

  /**
   * Generates a cryptographic proof (audit path) for a leaf at the given index.
   * The proof consists of sibling hashes needed to recompute the root hash.
   * @param {number} index - Index of the leaf in the original data array
   * @returns {Array<string>} - Array of sibling hashes (the proof path)
   */
  static generateProof(index) {
    const tree = this._lastTree;
    if (!tree || !tree.nodes) {
      return [];
    }

    const { nodes, leafCount } = tree;

    if (index < 0 || index >= leafCount) {
      throw new Error(`Index ${index} out of range for data array of length ${leafCount}`);
    }

    const proof = [];
    let currentIndex = index;

    // Traverse from leaf level up to root level
    // nodes[0] = root, nodes[nodes.length-1] = leaves
    // We go from the bottom level (leaves) up to level 1 (just below root)
    for (let level = nodes.length - 1; level > 0; level--) {
      const currentLevel = nodes[level];
      // Parent level is nodes[level - 1]

      // Determine sibling index: if currentIndex is even, it's a left child -> sibling is currentIndex+1
      // If currentIndex is odd, it's a right child -> sibling is currentIndex-1
      const siblingIndex = currentIndex % 2 === 0 ? currentIndex + 1 : currentIndex - 1;

      // Bounds check: if sibling index beyond current level, duplicate current node
      let siblingHash;
      if (siblingIndex < currentLevel.length) {
        siblingHash = currentLevel[siblingIndex];
      } else {
        // Duplicate the current node (odd level handling)
        siblingHash = currentLevel[currentIndex];
      }

      proof.push(siblingHash);

      // Move up to parent level: parent index = floor(currentIndex / 2)
      currentIndex = Math.floor(currentIndex / 2);
    }

    return proof;
  }

  /**
   * Verifies a Merkle inclusion proof.
   * Starts with the leaf hash, combines with sibling hashes from the proof,
   * and checks if the computed hash matches the root hash.
   * Position tracking is used to determine hash ordering (left+right vs right+left).
   * @param {string} leaf - The hex hash of the leaf data
   * @param {Array<string>} proof - Array of sibling hashes (the proof path)
   * @param {string} root - The expected root hash
   * @returns {boolean} - True if the proof is valid, false otherwise
   */
  static verifyProof(leaf, proof, root) {
    if (!leaf || !root || typeof leaf !== 'string' || typeof root !== 'string' ||
        !Array.isArray(proof)) {
      return false;
    }

    // Determine the leaf's original index to track position through the tree
    const tree = this._lastTree;
    let currentIndex = -1;
    if (tree) {
      const leafLevel = tree.nodes[tree.nodes.length - 1]; // bottom level = leaves
      currentIndex = leafIndexInLevel(leaf, leafLevel);
    }

    let currentHash = leaf;
    let currentIdx = currentIndex;

    for (let i = 0; i < proof.length; i++) {
      const sibling = proof[i];
      if (!sibling || typeof sibling !== 'string') {
        return false;
      }

      // Determine hash ordering based on current position
      // If current index is even (left child), hash(current + sibling)
      // If current index is odd (right child), hash(sibling + current)
      if (currentIdx % 2 === 0) {
        currentHash = createHash('sha256')
          .update(currentHash + sibling)
          .digest('hex');
      } else {
        currentHash = createHash('sha256')
          .update(sibling + currentHash)
          .digest('hex');
      }

      // Move to parent index at next level
      currentIdx = Math.floor(currentIdx / 2);
    }

    return currentHash === root;
  }
}

/**
 * Helper: find the index of a hash value within a level array.
 * @param {string} hash - The hash to find
 * @param {Array<string>} level - The level array to search
 * @returns {number} - Index of the hash, or -1 if not found
 */
function leafIndexInLevel(hash, level) {
  for (let i = 0; i < level.length; i++) {
    if (level[i] === hash) return i;
  }
  return -1;
}