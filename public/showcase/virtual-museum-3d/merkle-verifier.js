/**
 * Virtual Museum 3D - Merkle Tree Data Integrity & Cryptographic Proof Verification Engine
 * 
 * Provides SHA-256 based Merkle tree construction, root hash computation,
 * cryptographic audit path generation, and inclusion proof verification.
 * 
 * All operations execute in sub-millisecond time for typical museum dataset sizes.
 */

import { createHash } from 'crypto';

/**
 * Core Merkle tree engine for Virtual Museum 3D data integrity verification.
 * 
 * Calculates SHA-256 leaf hashes, builds balanced binary hash trees,
 * generates cryptographic audit paths, and verifies inclusion proofs.
 */
export class VirtualMuseum3dMerkleEngine {
  /**
   * Build a balanced binary Merkle tree from the given data array.
   * 
   * @param {Array<string|Buffer|Uint8Array>} dataArray - Array of data entries (strings, Buffers, or Uint8Arrays)
   * @returns {Array<Array<string>>} - The Merkle tree layers. Each layer is an array of hex string hashes.
   *         The first layer (index 0) contains leaf hashes, and the last layer contains the root hash.
   * @throws {Error} If dataArray is empty
   */
  static buildTree(dataArray) {
    if (!Array.isArray(dataArray) || dataArray.length === 0) {
      throw new Error('Merkle engine: data array must contain at least one entry');
    }

    // Normalize all data entries to Buffer objects and compute leaf hashes
    const leaves = dataArray.map(entry => {
      const buf = Buffer.isBuffer(entry) ? entry : Buffer.from(String(entry));
      return createHash('sha256').update(buf).digest();
    });

    // Store tree layers as hex strings. Layer 0 = leaves.
    const layers = [leaves.map(leaf => leaf.toString('hex'))];

    // Build the tree bottom-up until we have a single root hash
    let currentLayerNodes = [...leaves];

    while (currentLayerNodes.length > 1) {
      const nextLayer = [];
      
      // Process pairs of nodes; if odd count, duplicate the last node
      for (let i = 0; i < currentLayerNodes.length; i += 2) {
        const left = currentLayerNodes[i];
        const right = (i + 1 < currentLayerNodes.length) ? currentLayerNodes[i + 1] : left;
        
        const combined = createHash('sha256')
          .update(Buffer.concat([left, right]))
          .digest();
        nextLayer.push(combined);
      }
      
      currentLayerNodes = nextLayer;
      layers.push(currentLayerNodes.map(node => node.toString('hex')));
    }

    return layers;
  }

  /**
   * Get the root hash of the Merkle tree.
   * 
   * @param {Array<string|Buffer|Uint8Array>} dataArray - Array of data entries
   * @returns {string} - Hex string of the root hash
   * @throws {Error} If dataArray is empty
   */
  static getRootHash(dataArray) {
    const layers = VirtualMuseum3dMerkleEngine.buildTree(dataArray);
    return layers[layers.length - 1][0];
  }

  /**
   * Generate a cryptographic proof (audit path) for the leaf at the given index.
   * 
   * The proof consists of the sibling hashes needed to verify the leaf's inclusion
   * in the Merkle tree, along with the direction (left/right) at each level.
   * 
   * @param {Array<string|Buffer|Uint8Array>} dataArray - Array of data entries
   * @param {number} index - Index of the leaf for which to generate the proof
   * @returns {Array<{ siblingHex: string, direction: 'left' | 'right' }>} - Proof path
   * @throws {Error} If index is out of bounds
   */
  static generateProof(dataArray, index) {
    if (!Array.isArray(dataArray) || dataArray.length === 0) {
      throw new Error('Merkle engine: data array must contain at least one entry');
    }
    if (typeof index !== 'number' || index < 0 || index >= dataArray.length) {
      throw new Error(`Merkle engine: index ${index} is out of bounds for data array of length ${dataArray.length}`);
    }

    // Build the tree to access sibling hashes at each level
    const layers = VirtualMuseum3dMerkleEngine.buildTree(dataArray);

    const proof = [];
    let currentIndex = index;
    const totalLayers = layers.length;

    // Traverse from leaf level (layer 0) up to the root layer
    for (let level = 0; level < totalLayers - 1; level++) {
      const currentLayer = layers[level];
      
      if (currentIndex >= currentLayer.length) {
        throw new Error(`Merkle engine: index ${currentIndex} out of bounds at level ${level}`);
      }

      // Determine sibling based on current index parity
      let siblingHex;
      let direction;

      if (currentIndex % 2 === 0) {
        // Current node is a left child; sibling is to the right
        const siblingIndex = currentIndex + 1;
        if (siblingIndex < currentLayer.length) {
          siblingHex = currentLayer[siblingIndex];
          direction = 'left';  // parent = hash(current, sibling)
        } else {
          // Odd node count: duplicate the last node; sibling is itself
          siblingHex = currentLayer[currentIndex].toString('hex');
          direction = 'left';
        }
      } else {
        // Current node is a right child; sibling is to the left
        const siblingIndex = currentIndex - 1;
        siblingHex = currentLayer[siblingIndex];
        direction = 'right';  // parent = hash(sibling, current)
      }

      proof.push({
        siblingHex,
        direction
      });

      // Move to parent index at next level
      currentIndex = Math.floor(currentIndex / 2);
    }

    return proof;
  }

  /**
   * Verify a cryptographic inclusion proof.
   * 
   * Starting from the leaf hash, sequentially combine with sibling hashes
   * according to the proof path directions. If the final computed hash matches
   * the root hash, the proof is valid.
   * 
   * @param {string} leafHex - Hex string of the leaf hash
   * @param {Array<{ siblingHex: string, direction: 'left' | 'right' }>} proof - Proof path generated by generateProof()
   * @param {string} rootHex - Hex string of the expected root hash
   * @returns {boolean} - True if the proof is valid, false otherwise
   */
  static verifyProof(leafHex, proof, rootHex) {
    if (typeof leafHex !== 'string' || !leafHex) {
      throw new Error('Merkle engine: leaf hash must be a non-empty hex string');
    }
    if (!Array.isArray(proof)) {
      throw new Error('Merkle engine: proof must be an array');
    }
    if (typeof rootHex !== 'string' || !rootHex) {
      throw new Error('Merkle engine: root hash must be a non-empty hex string');
    }

    // Empty proof: valid only if leaf hash directly equals root hash
    // This handles the single-element Merkle tree case
    if (proof.length === 0) {
      return leafHex === rootHex;
    }

    let currentHash = Buffer.from(leafHex, 'hex');

    for (const step of proof) {
      const siblingHash = Buffer.from(step.siblingHex, 'hex');

      if (step.direction === 'left') {
        // currentHash is on the left, sibling is on the right
        currentHash = createHash('sha256')
          .update(Buffer.concat([currentHash, siblingHash]))
          .digest();
      } else {
        // sibling is on the left, currentHash is on the right
        currentHash = createHash('sha256')
          .update(Buffer.concat([siblingHash, currentHash]))
          .digest();
      }
    }

    const computedRoot = currentHash.toString('hex');
    return computedRoot === rootHex;
  }
}

// Export for Node.js and browser environments
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { VirtualMuseum3dMerkleEngine };
}