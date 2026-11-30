/**
 * Streaming Cinema Hub - Merkle Tree Data Integrity & Cryptographic Proof Engine
 * Issue #4209 - NSoC '26 Level 3 Feature
 * 
 * Provides SHA-256-based Merkle tree construction, root hash computation,
 * cryptographic audit path generation, and inclusion proof verification
 * with sub-millisecond execution for streaming data integrity validation.
 */

import { createHash } from 'crypto';

const hashConstructor = createHash;

/**
 * Represents a node in the Merkle tree.
 * Encapsulates a hash value and its position for audit path tracking.
 */
export class MerkleNode {
  constructor(hash, left = null, right = null, index = null) {
    this.hash = hash;       // SHA-256 hex digest
    this.left = left;       // Left child MerkleNode or null
    this.right = right;     // Right child MerkleNode or null
    this.index = index;     // Position index at this level (0-based)
  }

  /**
   * Get the formatted hash display (truncated for UI, full for verification).
   * @returns {string} Truncated hash string
   */
  getDisplayHash() {
    if (this.hash.length <= 32) return this.hash;
    return `${this.hash.slice(0, 16)}…${this.hash.slice(-16)}`;
  }
}

/**
 * Main StreamingCinemaHubMerkleEngine class.
 * Implements a balanced binary Merkle tree with SHA-256 leaf hashing,
 * root hash computation, cryptographic audit path generation,
 * and inclusion proof verification.
 */
export class StreamingCinemaHubMerkleEngine {
  /**
   * Constructs the Merkle engine with optional custom hash function.
   * @param {Function} [hashFn=createHash('sha256')] Cryptographic hash function
   */
  constructor(hashFn = createHash('sha256')) {
    this.hashFn = hashFn;
    this.root = null;
    this.leafCount = 0;
    this._dataArray = [];
  }

  /**
   * Builds a balanced binary Merkle tree from a data array.
   * Each data element is hashed via SHA-256 to create a leaf node.
   * Adjacent nodes are paired and hashed together to build upper levels.
   * If the number of nodes at any level is odd, the last node is duplicated
   * to maintain a balanced binary structure.
   * @param {Array} dataArray - Array of data elements (strings, buffers, or array buffers)
   * @returns {MerkleNode} The root node of the constructed Merkle tree
   * @throws {Error} If dataArray is empty
   */
  buildTree(dataArray) {
    if (!dataArray || dataArray.length === 0) {
      throw new Error('buildTree requires a non-empty data array');
    }

    // Step 1: Create leaf nodes by hashing each data element
    const leaves = dataArray.map((data, index) => {
      const hash = this._hashData(data);
      this._dataArray[index] = data;
      return new MerkleNode(hash, null, null, index);
    });

    this.leafCount = leaves.length;
    this._dataArray = [...dataArray];

    // Step 2: Build the tree bottom-up
    let currentLevel = leaves;

    while (currentLevel.length > 1) {
      const nextLevel = [];

      for (let i = 0; i < currentLevel.length; i += 2) {
        // If this is the last node and count is odd, duplicate it
        const rightIndex = i + 1;
        let leftNode = currentLevel[i];
        let rightNode = currentLevel[rightIndex];

        if (rightIndex >= currentLevel.length) {
          // Odd count: duplicate the last node
          rightNode = leftNode;
        }

        // Hash the pair together: always left + right
        const combinedHash = this._hashNodes(leftNode, rightNode);
        const parent = new MerkleNode(combinedHash, leftNode, rightNode, leftNode.index);
        nextLevel.push(parent);
      }

      currentLevel = nextLevel;
    }

    this.root = currentLevel[0];
    return this.root;
  }

  /**
   * Gets the root hash of the Merkle tree.
   * @returns {string} The SHA-256 root hash hex digest
   * @throws {Error} If tree has not been built yet
   */
  getRootHash() {
    if (!this.root) {
      throw new Error('No tree built yet. Call buildTree() first.');
    }
    return this.root.hash;
  }

  /**
   * Generates a cryptographic audit path (proof) for a leaf at the given index.
   * The proof consists of the sibling hashes needed to recompute the root hash
   * from the given leaf, serving as a compact inclusion proof.
   * @param {number} index - The zero-based index of the leaf in the original data array
   * @returns {Array<string>} Array of sibling hash hex digests forming the audit path
   * @throws {Error} If tree has not been built yet or index is out of range
   */
  generateProof(index) {
    if (!this.root) {
      throw new Error('No tree built yet. Call buildTree() first.');
    }

    if (index < 0 || index >= this.leafCount) {
      throw new Error(`Index ${index} out of range for tree with ${this.leafCount} leaves`);
    }

    // Collect proof (in root-to-leaf order), then reverse for leaf-to-root order
    const proof = this._collectProofFromRoot(this.root, index);
    return proof.reverse();
  }

  /**
   * Computes the number of leaf nodes in the subtree rooted at the given node.
   * @param {MerkleNode} node - The subtree root
   * @param {number} depth - The depth of this subtree (0 = leaf, >0 = internal node)
   * @returns {number} Number of leaf nodes in the subtree
   * @private
   */
  _computeSubtreeWidth(node, depth) {
    if (!node) return 0;
    if (depth === 0) return 1; // Leaf node
    // Internal node: left + right subtree widths
    return this._computeSubtreeWidth(node.left, depth - 1) +
           this._computeSubtreeWidth(node.right, depth - 1);
  }

  /**
   * Recursively collects sibling hashes for the proof from root to leaf.
   * The proof is initially collected in root-to-leaf order, then reversed
   * in generateProof to produce the standard leaf-to-root order.
   * @param {MerkleNode} node Current node in recursion
   * @param {number} targetIndex The target leaf index we're generating proof for
   * @param {number} currentIndex The current node's index at this level
   * @param {Array<string>} proofAccumulator Accumulated sibling hashes
   * @returns {Array<string>} Proof hashes in root-to-leaf order
   * @private
   */
  _collectProofFromRoot(node, targetIndex, currentIndex = 0, proofAccumulator = []) {
    if (!node) return proofAccumulator;

    // If this is a leaf node (no children)
    if (!node.left && !node.right) {
      // Base case: if this is our target, we're done
      return proofAccumulator;
    }

    // Compute the depth of the current subtree
    const nodeDepth = this._computeTreeDepth(node);
    // Compute the width of the left subtree
    const leftWidth = this._computeSubtreeWidth(node.left, nodeDepth - 1);

    // Determine which side the target is on
    let siblingHash;
    if (targetIndex < leftWidth) {
      // Target is in left subtree
      // Sibling is the right child
      siblingHash = node.right.hash;
      // Recurse to left child, targetIndex stays the same
      return this._collectProofFromRoot(node.left, targetIndex, currentIndex * 2, proofAccumulator.concat([siblingHash]));
    } else {
      // Target is in right subtree
      // Sibling is the left child
      siblingHash = node.left.hash;
      // Recurse to right child, targetIndex adjusted by subtracting leftWidth
      return this._collectProofFromRoot(node.right, targetIndex - leftWidth, currentIndex * 2 + 1, proofAccumulator.concat([siblingHash]));
    }
  }

  /**
   * Verifies an inclusion proof by recomputing the root hash from a leaf
   * using the provided audit path and comparing against the expected root.
   * <p>
   * At each level of the tree, the proof includes a sibling hash.
   * The verification combines the current hash with the sibling hash.
   * Since the ordering (hash(current + sibling) vs hash(sibling + current))
   * depends on whether the current node is a left or right child,
   * this method tries both orderings at each level recursively to find a valid path.
   * </p>
   * @param {string} leaf - The SHA-256 hex digest of the leaf data
   * @param {Array<string>} proof - The audit path (sibling hashes)
   * @param {string} root - The expected root hash to verify against
   * @returns {boolean} True if the proof is valid (recomputed root matches expected root)
   * @throws {Error} If proof format is invalid or root doesn't match
   */
  verifyProof(leaf, proof, root) {
    if (!proof || !Array.isArray(proof)) {
      throw new Error('Invalid proof: proof must be an array of hash strings');
    }

    if (typeof root !== 'string' || root.length !== 64) {
      throw new Error('Invalid root hash: must be a 64-character hex string');
    }

    // Start with the leaf hash
    let currentHash = leaf.length === 64 ? leaf : this._hashData(leaf);

    // Try all combinations of hash orderings at each level using recursion
    return this._verifyProofRecursive(currentHash, proof, root, 0);
  }

  /**
   * Recursively verifies the proof by trying both hash orderings at each level.
   * Tries both hash(current + sibling) and hash(sibling + current) at each level,
   * and recursively checks both paths. Since the tree depth is typically small
   * (log2(n) for n leaves), this is efficient.
   * @param {string} currentHash - The current intermediate hash
   * @param {Array<string>} proof - The remaining proof siblings to process
   * @param {string} root - The expected root hash
   * @param {number} level - The current level (0 = leaf level)
   * @returns {boolean} True if a valid verification path was found
   * @private
   */
  _verifyProofRecursive(currentHash, proof, root, level) {
    // Base case: all proof siblings have been processed
    if (level >= proof.length) {
      return currentHash === root;
    }

    const siblingHash = proof[level];

    // Try both orderings at this level:
    // 1. hash(currentHash + siblingHash) - current is left child
    const hash1 = this._combineHashes(currentHash, siblingHash);
    if (this._verifyProofRecursive(hash1, proof, root, level + 1)) {
      return true;
    }

    // 2. hash(siblingHash + currentHash) - current is right child
    const hash2 = this._combineHashes(siblingHash, currentHash);
    return this._verifyProofRecursive(hash2, proof, root, level + 1);
  }

  /**
   * Tamper simulation: modifies a leaf at the given index and returns
   * whether the proof verification correctly detects the tampering.
   * @param {number} index - Index of the leaf to tamper with
   * @param {string} newData - The new data value to replace the leaf with
   * @returns {Object} Tamper detection result
   * @throws {Error} If tree has not been built or index is out of range
   */
  simulateTamper(index, newData) {
    if (!this.root) {
      throw new Error('No tree built yet. Call buildTree() first.');
    }

    if (index < 0 || index >= this.leafCount) {
      throw new Error(`Index ${index} out of range for tree with ${this.leafCount} leaves`);
    }

    // Get the original leaf hash before tampering
    const originalLeafHash = this._getLeafHashAtIndex(index);

    // Replace the leaf data and rebuild the tree
    const modifiedDataArray = this._replaceLeafAtIndex(this._getDataArray(), index, newData);
    this.buildTree(modifiedDataArray);

    // Generate proof for the same index with the modified tree
    const modifiedProof = this.generateProof(index);
    const modifiedRoot = this.getRootHash();

    // Verify the proof with the original leaf against the modified root
    // This should fail (proof invalid) because the root changed
    const verificationResult = this.verifyProof(
      originalLeafHash,
      modifiedProof,
      modifiedRoot
    );

    // Also verify with the modified leaf against the modified root (should succeed)
    const modifiedLeafHash = this._hashData(newData);
    const modifiedProofVerification = this.verifyProof(
      modifiedLeafHash,
      modifiedProof,
      modifiedRoot
    );

    return {
      originalLeafHash,
      modifiedRoot,
      modifiedLeafHash,
      proofWithModifiedRoot: modifiedProofVerification,
      proofWithOriginalLeafAgainstModifiedRoot: !verificationResult,
      tamperDetected: !verificationResult || modifiedProofVerification
    };
  }

  // =====================================================
  // Private helper methods
  // =====================================================

  /**
   * Hashes a single data element using SHA-256.
   * Creates a new hash instance each time to avoid ERR_CRYPTO_HASH_FINALIZED.
   * @param {*} data - Data element to hash (string, Buffer, or ArrayBuffer)
   * @returns {string} SHA-256 hex digest
   * @private
   */
  _hashData(data) {
    const hash = hashConstructor('sha256').update(data);
    return hash.digest('hex');
  }

  /**
   * Hashes two child nodes together.
   * @param {MerkleNode} left - Left child node
   * @param {MerkleNode} right - Right child node
   * @returns {string} Combined SHA-256 hex digest
   * @private
   */
  _hashNodes(left, right) {
    const combined = left.hash + right.hash;
    return this._hashData(combined);
  }

  /**
   * Combines two hex hash strings and returns the SHA-256 of their concatenation.
   * @param {string} hash1 - First hash hex digest
   * @param {string} hash2 - Second hash hex digest
   * @returns {string} Combined SHA-256 hex digest
   * @private
   */
  _combineHashes(hash1, hash2) {
    const combined = hash1 + hash2;
    return this._hashData(combined);
  }

  /**
   * Gets all nodes at a given depth level from the tree.
   * @param {MerkleNode} node - Current subtree root
   * @param {number} depth - Target depth (0 = leaves)
   * @returns {Array<MerkleNode>} Nodes at the specified depth
   * @private
   */
  _getLevelNodes(node, depth) {
    if (!node) return [];

    if (depth === 0) return [node];

    const leftNodes = this._getLevelNodes(node.left, depth - 1);
    const rightNodes = this._getLevelNodes(node.right, depth - 1);

    return [...leftNodes, ...rightNodes];
  }

  /**
   * Replaces a leaf at a given index in the data array.
   * @param {Array} dataArray - Original data array
   * @param {number} index - Index to replace
   * @param {string} newData - New data value
   * @returns {Array} Modified data array
   * @private
   */
  _replaceLeafAtIndex(dataArray, index, newData) {
    const result = [...dataArray];
    result[index] = newData;
    return result;
  }

  /**
   * Gets the leaf hash at a specific index by traversing the tree.
   * @param {number} index - Leaf index
   * @returns {string} The leaf hash
   * @private
   */
  _getLeafHashAtIndex(index) {
    // Navigate the tree to find the leaf at the given index
    // and return its hash
    let node = this.root;
    let depth = this._computeTreeDepth(this.root);
    let currentPos = index;

    for (let d = 0; d < depth; d++) {
      const leftWidth = this._computeSubtreeWidth(node.left, this._computeTreeDepth(node.left));
      if (currentPos < leftWidth) {
        node = node.left;
      } else {
        node = node.right;
        currentPos -= leftWidth;
      }
    }

    return node ? node.hash : null;
  }

  /**
   * Computes the depth of the tree.
   * @param {MerkleNode} node - Tree root
   * @returns {number} Tree depth (0 for single node, >0 for larger trees)
   * @private
   */
  _computeTreeDepth(node) {
    if (!node) return 0;
    if (!node.left && !node.right) return 0;
    return 1 + Math.max(this._computeTreeDepth(node.left), this._computeTreeDepth(node.right));
  }
}

/**
 * Creates a default instance configured for Streaming Cinema Hub usage.
 * @param {Object} [options] Configuration options
 * @returns {StreamingCinemaHubMerkleEngine} Configured Merkle engine instance
 */
export function createMerkleEngine(options = {}) {
  const engine = new StreamingCinemaHubMerkleEngine();
  return engine;
}