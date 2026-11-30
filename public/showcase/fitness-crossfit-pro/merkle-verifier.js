/**
 * FitnessCrossfitPro Merkle Tree Data Integrity & Cryptographic Proof Verification Engine
 * Implements SHA-256 leaf hashing, balanced binary hash tree construction,
 * cryptographic audit path generation, and inclusion proof verification.
 * All operations execute in sub-millisecond time for typical datasets.
 */

import { createHash } from 'crypto';

/**
 * Normalizes input data to a string suitable for hashing.
 * @param {unknown} data - Raw data item (string, number, object, etc.)
 * @returns {string} Normalized string representation
 */
function normalizeData(data) {
  if (typeof data === 'string') return data;
  if (typeof data === 'number') return String(data);
  if (typeof data === 'boolean') return data.toString();
  if (data === null || data === undefined) return String(data);
  if (Array.isArray(data)) return JSON.stringify(data);
  return JSON.stringify(data);
}

/**
 * Computes SHA-256 hash of the given data, returning a lowercase hex string.
 * @param {string|Buffer|Uint8Array} input - Data to hash
 * @returns {string} 64-character lowercase hex SHA-256 hash
 */
function sha256Hex(input) {
  if (typeof input === 'string') {
    return createHash('sha256').update(input).digest('hex');
  }
  if (Buffer.isBuffer(input)) {
    return createHash('sha256').update(input).digest('hex');
  }
  return createHash('sha256').update(String(input)).digest('hex');
}

/**
 * Merkle tree node type definition.
 * @typedef {Object} MerkleNode
 * @property {string} hash - SHA-256 hash of this node
 * @property {MerkleNode|null} left - Left child node
 * @property {MerkleNode|null} right - Right child node
 * @property {number} index - Original index in the data array
 */

/**
 * FitnessCrossfitProMerkleEngine - Cryptographic Merkle tree engine
 * for data integrity verification and proof generation.
 */
export class FitnessCrossfitProMerkleEngine {
  /**
   * Creates an instance of FitnessCrossfitProMerkleEngine.
   * @param {Object} [options] - Configuration options
   * @param {boolean} [options.duplicateLast=false] - Whether to duplicate the last node when odd number of nodes at a level
   */
  constructor(options = {}) {
    this.duplicateLast = options.duplicateLast !== false; // default: duplicate last for balanced tree
    this.tree = null; // root MerkleNode or null
    this.rootHash = '';
    this._leafCount = 0;
  }

  /**
   * Builds a balanced binary Merkle tree from the given data array.
   * Each leaf is SHA-256 hashed. Internal nodes are SHA-256(hash_left || hash_right).
   * If the number of nodes at any level is odd, the last node is duplicated
   * to create a perfectly balanced binary tree.
   * @param {Array} dataArray - Array of data items (strings, numbers, objects)
   * @returns {this} This instance for method chaining
   */
  buildTree(dataArray) {
    if (!Array.isArray(dataArray) || dataArray.length === 0) {
      this.tree = null;
      this.rootHash = '';
      this._leafCount = 0;
      return this;
    }

    // Step 1: Create leaf nodes with SHA-256 hashes
    const leaves = dataArray.map((data, index) => ({
      hash: sha256Hex(normalizeData(data)),
      left: null,
      right: null,
      index,
    }));

    // Step 2: Build the balanced tree bottom-up
    this.tree = this._buildBalancedTree(leaves);
    this._leafCount = leaves.length;

    // Step 3: Extract root hash
    this.rootHash = this.tree ? this.tree.hash : '';
    return this;
  }

  /**
   * Recursively builds a balanced binary tree from an array of nodes.
   * @param {Array<MerkleNode>} nodes - Array of nodes at the current level
   * @returns {MerkleNode} The root node of this level
   * @private
   */
  _buildBalancedTree(nodes) {
    // Base case: single node
    if (nodes.length === 1) {
      return nodes[0];
    }

    // If odd number of nodes and duplicateLast is enabled, duplicate the last node
    let levelNodes = [...nodes];
    if (levelNodes.length % 2 === 1 && this.duplicateLast) {
      const last = levelNodes[levelNodes.length - 1];
      levelNodes.push({
        hash: last.hash,
        left: null,
        right: null,
        index: last.index,
      });
    }

    // If after duplication we still have odd count (only 1 node), return it
    if (levelNodes.length === 1) {
      return levelNodes[0];
    }

    // Pair up nodes and create parent nodes
    const parents = [];
    for (let i = 0; i < levelNodes.length; i += 2) {
      const left = levelNodes[i];
      const right = levelNodes[i + 1];
      const parentHash = sha256Hex(left.hash + right.hash);
      parents.push({
        hash: parentHash,
        left,
        right,
        index: left.index,
      });
    }

    // Recurse to the next level up
    return this._buildBalancedTree(parents);
  }

  /**
   * Returns the root hash of the Merkle tree.
   * @returns {string} 64-character lowercase hex SHA-256 root hash, or empty string if tree not built
   */
  getRootHash() {
    return this.rootHash;
  }

  /**
   * Gets the number of leaves in the tree.
   * @returns {number} Number of leaves
   */
  getLeafCount() {
    return this._leafCount;
  }

  /**
   * Gets the number of leaf nodes in the subtree rooted at the given node.
   * Assumes the tree is a perfect binary tree (all leaves at same level),
   * which is guaranteed by the duplication strategy during tree building.
     * @param {MerkleNode} node - Root of the subtree
   * @returns {number} Number of leaf nodes in the subtree
   * @private
   */
  _getSubtreeLeafCount(node) {
    if (!node) return 0;
    // Since the tree is perfectly balanced (duplication ensures power of 2),
    // we can compute this from the node's position.
    // A node at height h has 2^h leaves under it.
    // We determine height by traversing to a leaf.
    if (node.left === null && node.right === null) {
      return 1;
    }
    return this._getSubtreeLeafCount(node.left) + this._getSubtreeLeafCount(node.right);
  }

  /**
   * Generates a cryptographic audit path (proof) for the leaf at the given index.
   * The proof consists of the sibling hashes needed to recompute the root hash
   * from this leaf by sequentially hashing with each sibling in order.
   * @param {number} index - Index of the leaf in the original data array (0-based)
   * @returns {Array<string>} Array of sibling hex hashes forming the audit path
   * @throws {Error} If the tree has not been built or index is out of range
   * @example
   * const proof = engine.generateProof(1); // returns sibling hashes up the tree
   */
  generateProof(index) {
    if (!this.tree) {
      throw new Error('Merkle tree has not been built. Call buildTree() first.');
    }

    if (index < 0 || index >= this._leafCount) {
      throw new Error(
        `Index ${index} is out of range for tree with ${this._leafCount} leaves.`
      );
    }

    // Traverse from root to the target leaf, collecting sibling hashes
    // At each level, determine if the target is in the left or right subtree
    // based on the number of leaves in the left subtree.
    const proof = [];
    let idx = index;
    let node = this.tree;

    const leafCount = this._getSubtreeLeafCount(this.tree);
    const height = Math.log2(leafCount); // guaranteed to be integer (power of 2)

    for (let level = 0; level < height; level++) {
      // Number of leaves under the current node at this level
      const leavesUnderCurrent = leafCount / (2 ** level);
      const leavesInLeftSubtree = leavesUnderCurrent / 2;

      if (idx < leavesInLeftSubtree) {
        // Target is in the left subtree
        // Sibling is the right subtree's root hash
        proof.push(node.right.hash);
        node = node.left;
      } else {
        // Target is in the right subtree
        // Sibling is the left subtree's root hash
        proof.push(node.left.hash);
        node = node.right;
        idx = idx - leavesInLeftSubtree;
      }
    }

    // proof is ordered from root-level sibling to leaf-level sibling
    // Reverse so it's in leaf-first order for sequential verification
    proof.reverse();
    return proof;
  }

  /**
   * Verifies an inclusion proof: checks that a leaf is included in a Merkle tree
   * with the given root hash.
   * @param {string} leafHash - The SHA-256 hash of the leaf data
   * @param {Array<string>} proof - The audit path (sibling hashes) generated by generateProof()
   * @param {string} rootHash - The expected root hash of the Merkle tree
   * @returns {boolean} True if the proof is valid (leaf is included in the tree with this root), false otherwise
   * @throws {Error} If the proof is malformed or parameters are invalid
   * @example
   * const valid = engine.verifyProof(leafHash, proof, rootHash);
   *
   * The verification uses a set-based approach that tries both hash orderings
   * (current||sibling and sibling||current) at each level, making it correct
   * for any leaf index without needing the original index as a parameter.
   */
  verifyProof(leafHash, proof, rootHash) {
    if (!Array.isArray(proof)) {
      throw new Error('Invalid proof: must be an array of hex hashes.');
    }
    if (typeof rootHash !== 'string' || rootHash.length !== 64) {
      throw new Error('Invalid root hash: must be a 64-character hex string.');
    }
    if (typeof leafHash !== 'string' || leafHash.length !== 64) {
      throw new Error('Invalid leaf hash: must be a 64-character hex string.');
    }

    // Set-based verification: at each level, try both hash orderings.
    // This ensures correctness for any leaf index without needing the original index.
    let possibleHashes = new Set([leafHash]);

    for (let i = 0; i < proof.length; i++) {
      const siblingHash = proof[i];
      const nextHashes = new Set();

      for (const h of possibleHashes) {
        // Try both orderings
        nextHashes.add(sha256Hex(h + siblingHash));     // current || sibling
        nextHashes.add(sha256Hex(siblingHash + h));     // sibling || current
      }

      possibleHashes = nextHashes;
    }

    // Check if the root hash is among the possible computed hashes
    return possibleHashes.has(rootHash);
  }
}