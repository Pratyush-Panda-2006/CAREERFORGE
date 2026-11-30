/**
 * Supply Chain Logistics — Merkle Tree Data Integrity & Cryptographic Proof Verification Engine
 *
 * Implements a zero-dependency, synchronous FIPS 180-4 SHA-256 Merkle tree
 * engine supporting balanced binary tree construction, cryptographic audit
 * path generation, and sub-millisecond inclusion verification for freight manifests,
 * bill-of-lading (BOL) records, customs declarations, and RFID cargo scans.
 */

const SHA256_INITIAL_HASH = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
]);

const SHA256_ROUND_CONSTANTS = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

const TEXT_ENCODER = new TextEncoder();
const HEX_HASH_PATTERN = /^[a-f0-9]{64}$/i;

function rotr(value, bits) {
  return (value >>> bits) | (value << (32 - bits));
}

function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function canonicalSerialize(value) {
  if (value === null || value === undefined) {
    throw new TypeError('Leaf data cannot be null or undefined.');
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (typeof value === 'object') {
    if (Array.isArray(value)) {
      return `[${value.map((item) => canonicalSerialize(item)).join(',')}]`;
    }
    const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
    const entries = keys.map((key) => `${JSON.stringify(key)}:${canonicalSerialize(value[key])}`);
    return `{${entries.join(',')}}`;
  }
  throw new TypeError(`Unsupported leaf data type: ${typeof value}`);
}

/**
 * Computes a FIPS 180-4 SHA-256 hex digest synchronously for a UTF-8 string.
 * @param {string} input
 * @returns {string} 64-character lowercase hexadecimal digest
 */
export function sha256Hex(input) {
  const bytes = TEXT_ENCODER.encode(String(input));
  const bitLength = bytes.length * 8;

  // Pad to 512-bit (64-byte) block boundary with 0x80 + 8-byte big-endian length
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLength / 0x100000000);
  const lowBits = bitLength >>> 0;
  view.setUint32(paddedLength - 8, highBits, false);
  view.setUint32(paddedLength - 4, lowBits, false);

  const hash = new Uint32Array(SHA256_INITIAL_HASH);
  const schedule = new Uint32Array(64);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i++) {
      schedule[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(schedule[i - 15], 7) ^ rotr(schedule[i - 15], 18) ^ (schedule[i - 15] >>> 3);
      const s1 = rotr(schedule[i - 2], 17) ^ rotr(schedule[i - 2], 19) ^ (schedule[i - 2] >>> 10);
      schedule[i] = (schedule[i - 16] + s0 + schedule[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = hash;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_ROUND_CONSTANTS[i] + schedule[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    hash[0] = (hash[0] + a) >>> 0;
    hash[1] = (hash[1] + b) >>> 0;
    hash[2] = (hash[2] + c) >>> 0;
    hash[3] = (hash[3] + d) >>> 0;
    hash[4] = (hash[4] + e) >>> 0;
    hash[5] = (hash[5] + f) >>> 0;
    hash[6] = (hash[6] + g) >>> 0;
    hash[7] = (hash[7] + h) >>> 0;
  }

  let hex = '';
  for (let i = 0; i < 8; i++) {
    hex += hash[i].toString(16).padStart(8, '0');
  }
  return hex;
}

/**
 * SupplyChainLogisticsMerkleEngine
 * High-performance, cryptographically sound Merkle tree engine for freight
 * tracking, intermodal shipping manifests, customs proofs, and audit trails.
 */
export class SupplyChainLogisticsMerkleEngine {
  constructor() {
    this.leaves = [];
    this.leafHashes = [];
    this.levels = [];
    this.rootHash = null;
    this.lastBuildTimeMs = 0;
    this.lastVerificationTimeMs = 0;
  }

  /**
   * Computes a SHA-256 hash for a raw string or canonicalized payload.
   * @param {string} input
   * @returns {string}
   */
  sha256(input) {
    return sha256Hex(input);
  }

  /**
   * Computes the SHA-256 hash of a leaf payload.
   * @param {string|number|boolean|object} leafData
   * @returns {string}
   */
  hashLeaf(leafData) {
    return this.sha256(canonicalSerialize(leafData));
  }

  /**
   * Combines two child SHA-256 digests into their parent node hash.
   * @param {string} leftHash
   * @param {string} rightHash
   * @returns {string}
   */
  hashPair(leftHash, rightHash) {
    return this.sha256(`${leftHash}${rightHash}`);
  }

  /**
   * Calculates SHA-256 leaf hashes and constructs a balanced binary Merkle tree.
   * Odd-length levels duplicate their trailing node to preserve binary pairing.
   * @param {Array<string|number|boolean|object>} dataArray
   * @returns {{ rootHash: string, leafCount: number, depth: number, levels: string[][], buildTimeMs: number }}
   */
  buildTree(dataArray) {
    if (!Array.isArray(dataArray)) {
      throw new TypeError('buildTree requires an array of data records.');
    }
    if (dataArray.length === 0) {
      throw new RangeError('buildTree requires at least one data record.');
    }

    const start = nowMs();

    const normalizedLeaves = dataArray.map((item) => canonicalSerialize(item));
    const leafHashes = normalizedLeaves.map((serialized) => this.sha256(serialized));

    const levels = [leafHashes];
    let currentLevel = leafHashes;

    while (currentLevel.length > 1) {
      const nextLevel = [];
      for (let i = 0; i < currentLevel.length; i += 2) {
        const left = currentLevel[i];
        const right = i + 1 < currentLevel.length ? currentLevel[i + 1] : currentLevel[i];
        nextLevel.push(this.hashPair(left, right));
      }
      levels.push(nextLevel);
      currentLevel = nextLevel;
    }

    this.leaves = [...dataArray];
    this.leafHashes = [...leafHashes];
    this.levels = levels.map((lvl) => [...lvl]);
    this.rootHash = currentLevel[0];
    this.lastBuildTimeMs = nowMs() - start;

    return {
      rootHash: this.rootHash,
      leafCount: this.leaves.length,
      depth: this.getDepth(),
      levels: this.levels.map((lvl) => [...lvl]),
      buildTimeMs: this.lastBuildTimeMs
    };
  }

  /**
   * Returns the Merkle root hash, or null if no tree has been built yet.
   * @returns {string|null}
   */
  getRootHash() {
    return this.rootHash;
  }

  /**
   * Returns the depth (edge count from root to leaves) of the current tree.
   * @returns {number}
   */
  getDepth() {
    return this.levels.length > 0 ? this.levels.length - 1 : 0;
  }

  /**
   * Generates a cryptographic inclusion proof (audit path) for the leaf at index.
   * @param {number} index
   * @returns {Array<{ position: 'left'|'right', hash: string, level: number, siblingIndex: number }>}
   */
  generateProof(index) {
    if (this.levels.length === 0 || !this.rootHash) {
      throw new Error('Cannot generate proof before building a Merkle tree.');
    }
    if (!Number.isInteger(index) || index < 0 || index >= this.leaves.length) {
      throw new RangeError(`Leaf index ${index} is out of bounds (0..${this.leaves.length - 1}).`);
    }

    const proof = [];
    let currentIndex = index;

    for (let levelIdx = 0; levelIdx < this.levels.length - 1; levelIdx++) {
      const level = this.levels[levelIdx];
      const isRightNode = currentIndex % 2 === 1;
      const siblingIndex = isRightNode
        ? currentIndex - 1
        : Math.min(currentIndex + 1, level.length - 1);

      proof.push({
        position: isRightNode ? 'left' : 'right',
        hash: level[siblingIndex],
        level: levelIdx,
        siblingIndex
      });

      currentIndex = Math.floor(currentIndex / 2);
    }

    return proof;
  }

  /**
   * Reconstructs the candidate Merkle root from a leaf and audit proof, returning
   * true if and only if the reconstructed digest matches the expected root hash.
   * @param {string|number|boolean|object} leaf
   * @param {Array<{ position: 'left'|'right', hash: string }>} proof
   * @param {string} root
   * @returns {boolean}
   */
  verifyProof(leaf, proof, root) {
    const start = nowMs();

    try {
      if (leaf === null || leaf === undefined) {
        return false;
      }
      if (!Array.isArray(proof)) {
        return false;
      }
      if (typeof root !== 'string' || !HEX_HASH_PATTERN.test(root)) {
        return false;
      }

      let currentHash = this.hashLeaf(leaf);

      for (const step of proof) {
        if (
          !step ||
          typeof step.hash !== 'string' ||
          !HEX_HASH_PATTERN.test(step.hash) ||
          (step.position !== 'left' && step.position !== 'right')
        ) {
          return false;
        }

        const siblingHash = step.hash.toLowerCase();
        currentHash =
          step.position === 'left'
            ? this.hashPair(siblingHash, currentHash)
            : this.hashPair(currentHash, siblingHash);
      }

      return currentHash === root.toLowerCase();
    } catch {
      return false;
    } finally {
      this.lastVerificationTimeMs = nowMs() - start;
    }
  }

  /**
   * Computes the intermediate reconstructed hashes from leaf to root for auditing & UI.
   * @param {string|number|boolean|object} leaf
   * @param {Array<{ position: 'left'|'right', hash: string }>} proof
   * @returns {string[]} Array of hashes from leaf hash (index 0) up to candidate root
   */
  traceVerificationPath(leaf, proof) {
    if (leaf === null || leaf === undefined || !Array.isArray(proof)) {
      return [];
    }
    let currentHash = this.hashLeaf(leaf);
    const trace = [currentHash];

    for (const step of proof) {
      if (!step || typeof step.hash !== 'string' || !HEX_HASH_PATTERN.test(step.hash)) {
        break;
      }
      const siblingHash = step.hash.toLowerCase();
      currentHash =
        step.position === 'left'
          ? this.hashPair(siblingHash, currentHash)
          : this.hashPair(currentHash, siblingHash);
      trace.push(currentHash);
    }

    return trace;
  }

  /**
   * Returns a top-down structural snapshot of the tree for hierarchical visualization.
   * @returns {{ rootHash: string|null, depth: number, leafCount: number, levels: Array<Array<{ level: number, index: number, hash: string, isLeaf: boolean, isRoot: boolean, isOddTrailing: boolean, rawLeaf: any }>> }}
   */
  getTreeStructure() {
    if (!this.rootHash || this.levels.length === 0) {
      return { rootHash: null, depth: 0, leafCount: 0, levels: [] };
    }

    const totalLevels = this.levels.length;
    const topDownLevels = [];

    for (let levelIdx = totalLevels - 1; levelIdx >= 0; levelIdx--) {
      const hashes = this.levels[levelIdx];
      const nodes = hashes.map((hash, nodeIdx) => ({
        level: levelIdx,
        index: nodeIdx,
        hash,
        isLeaf: levelIdx === 0,
        isRoot: levelIdx === totalLevels - 1,
        isOddTrailing: levelIdx < totalLevels - 1 && hashes.length % 2 === 1 && nodeIdx === hashes.length - 1,
        rawLeaf: levelIdx === 0 ? this.leaves[nodeIdx] : null
      }));
      topDownLevels.push(nodes);
    }

    return {
      rootHash: this.rootHash,
      depth: this.getDepth(),
      leafCount: this.leaves.length,
      levels: topDownLevels
    };
  }
}
