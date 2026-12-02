/**
 * Streaming Cinema Hub — Merkle Tree Data Integrity & Cryptographic Proof Verification Engine
 * Issue #4209 - NSoC '26 Level 3 Core Engine Feature
 *
 * Implements a zero-dependency, pure-JS FIPS 180-4 SHA-256 Merkle tree engine
 * supporting balanced binary tree construction, cryptographic audit proof generation,
 * sub-millisecond inclusion verification, and interactive UI visualizer for cinema stream integrity.
 */

const TEXT_ENCODER = new TextEncoder();

const SHA256_INIT = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
]);

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

const W_BUFFER = new Uint32Array(64);
const HEX64_REGEX = /^[0-9a-f]{64}$/i;

function rotr(value, bits) {
  return (value >>> bits) | (value << (32 - bits));
}

/**
 * Pure-JS FIPS 180-4 SHA-256 returning a 64-character lowercase hex digest.
 * Runs synchronously in both browser and Node.js in sub-millisecond execution time.
 * @param {string|Uint8Array} message
 * @returns {string} SHA-256 hex string
 */
export function sha256Hex(message) {
  const inputBytes = typeof message === 'string'
    ? TEXT_ENCODER.encode(message)
    : (message instanceof Uint8Array ? message : TEXT_ENCODER.encode(String(message)));

  const bitLen = inputBytes.length * 8;
  const paddedLength = Math.ceil((inputBytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(inputBytes);
  padded[inputBytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLength - 4, bitLen >>> 0, false);

  let h0 = SHA256_INIT[0];
  let h1 = SHA256_INIT[1];
  let h2 = SHA256_INIT[2];
  let h3 = SHA256_INIT[3];
  let h4 = SHA256_INIT[4];
  let h5 = SHA256_INIT[5];
  let h6 = SHA256_INIT[6];
  let h7 = SHA256_INIT[7];

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i++) {
      W_BUFFER[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W_BUFFER[i - 15], 7) ^ rotr(W_BUFFER[i - 15], 18) ^ (W_BUFFER[i - 15] >>> 3);
      const s1 = rotr(W_BUFFER[i - 2], 17) ^ rotr(W_BUFFER[i - 2], 19) ^ (W_BUFFER[i - 2] >>> 10);
      W_BUFFER[i] = (W_BUFFER[i - 16] + s0 + W_BUFFER[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + W_BUFFER[i]) >>> 0;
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

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const words = [h0, h1, h2, h3, h4, h5, h6, h7];
  let hex = '';
  for (let i = 0; i < words.length; i++) {
    hex += words[i].toString(16).padStart(8, '0');
  }
  return hex;
}

/**
 * Deterministically serializes values with canonical key order for nested objects.
 * @param {*} value
 * @returns {string}
 */
export function canonicalSerialize(value) {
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
      return `[${value.map(canonicalSerialize).join(',')}]`;
    }
    const keys = Object.keys(value).sort();
    const entries = keys.map((k) => `${JSON.stringify(k)}:${canonicalSerialize(value[k])}`);
    return `{${entries.join(',')}}`;
  }
  return String(value);
}

function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

/**
 * Proof Step representation supporting both object property access and string conversion.
 */
export class MerkleProofStep {
  constructor(hash, position, level, index) {
    this.hash = hash;
    this.position = position; // 'left' or 'right'
    this.level = level;
    this.index = index;
  }

  toString() {
    return this.hash;
  }

  [Symbol.toPrimitive](hint) {
    if (hint === 'number') return NaN;
    return this.hash;
  }
}

/**
 * Main StreamingCinemaHubMerkleEngine
 * Manages balanced binary Merkle tree creation, cryptographic audit path generation,
 * and inclusion proof verification for cinema stream video chunk verification.
 */
export class StreamingCinemaHubMerkleEngine {
  constructor(dataArray = null) {
    this.rawLeaves = [];
    this.leaves = [];
    this.levels = [];
    this.root = null;
    this.lastBuildTimeMs = 0;
    this.lastVerifyTimeMs = 0;

    if (dataArray !== null) {
      this.buildTree(dataArray);
    }
  }

  static sha256(value) {
    return sha256Hex(canonicalSerialize(value));
  }

  hashLeaf(data) {
    return sha256Hex(canonicalSerialize(data));
  }

  hashPair(leftHash, rightHash) {
    return sha256Hex(`${leftHash}${rightHash}`);
  }

  /**
   * Builds a balanced binary Merkle tree from a dataset array.
   * Duplicate trailing odd node to preserve balanced binary tree structure.
   * @param {Array} dataArray
   * @returns {string} Root hash hex
   */
  buildTree(dataArray) {
    if (!Array.isArray(dataArray)) {
      throw new TypeError('buildTree requires an array of data elements.');
    }
    if (dataArray.length === 0) {
      throw new RangeError('Dataset must contain at least one leaf record.');
    }

    const start = nowMs();
    const serialized = dataArray.map(canonicalSerialize);
    const leafHashes = serialized.map((item) => sha256Hex(item));
    const levels = [leafHashes];

    let currentLevel = leafHashes;
    while (currentLevel.length > 1) {
      const nextLevel = [];
      for (let i = 0; i < currentLevel.length; i += 2) {
        const left = currentLevel[i];
        const right = i + 1 < currentLevel.length ? currentLevel[i + 1] : currentLevel[i];
        nextLevel.push(sha256Hex(`${left}${right}`));
      }
      levels.push(nextLevel);
      currentLevel = nextLevel;
    }

    this.rawLeaves = serialized;
    this.leaves = leafHashes;
    this.levels = levels;
    this.root = currentLevel[0];
    this.lastBuildTimeMs = Math.max(0, nowMs() - start);

    return this.root;
  }

  /**
   * Returns the 64-character lowercase root hash, or null if unbuilt.
   * @returns {string|null}
   */
  getRootHash() {
    return this.root;
  }

  /**
   * Returns tree depth (0 for single leaf, or levels.length - 1).
   * @returns {number}
   */
  getDepth() {
    return this.levels.length > 0 ? this.levels.length - 1 : 0;
  }

  /**
   * Returns a copy of the levels array.
   * @returns {Array<Array<string>>}
   */
  getLevels() {
    return this.levels.map((lvl) => [...lvl]);
  }

  /**
   * Returns leaf count.
   * @returns {number}
   */
  getLeafCount() {
    return this.leaves.length;
  }

  /**
   * Generates cryptographic audit path (proof) for leaf at index.
   * @param {number} index
   * @returns {Array<MerkleProofStep>}
   */
  generateProof(index) {
    if (!this.root || this.levels.length === 0) {
      throw new Error('Cannot generate proof before building a Merkle tree.');
    }
    if (typeof index !== 'number' || !Number.isInteger(index)) {
      throw new TypeError(`Leaf index must be an integer, got: ${index}`);
    }
    if (index < 0 || index >= this.leaves.length) {
      throw new RangeError(`Leaf index ${index} out of range [0, ${this.leaves.length - 1}].`);
    }

    const proof = [];
    let currentIndex = index;

    for (let levelIndex = 0; levelIndex < this.levels.length - 1; levelIndex++) {
      const level = this.levels[levelIndex];
      const isRight = currentIndex % 2 === 1;
      const siblingIndex = isRight
        ? currentIndex - 1
        : (currentIndex + 1 < level.length ? currentIndex + 1 : currentIndex);
      const position = isRight ? 'left' : 'right';

      proof.push(new MerkleProofStep(level[siblingIndex], position, levelIndex, siblingIndex));
      currentIndex = Math.floor(currentIndex / 2);
    }

    return proof;
  }

  /**
   * Detailed verification computing intermediate hash trace and execution time.
   * @param {*} leaf - Raw leaf value or 64-character hex hash
   * @param {Array} proof - Array of proof steps or hashes
   * @param {string} [root=this.root] - Expected root hash
   * @returns {Object}
   */
  verifyProofDetailed(leaf, proof, root = this.root) {
    const start = nowMs();

    if (leaf === null || leaf === undefined) {
      const durationMs = Math.max(0, nowMs() - start);
      this.lastVerifyTimeMs = durationMs;
      return {
        valid: false,
        reason: 'Leaf cannot be null or undefined',
        durationMs
      };
    }

    if (!Array.isArray(proof)) {
      const durationMs = Math.max(0, nowMs() - start);
      this.lastVerifyTimeMs = durationMs;
      return {
        valid: false,
        reason: 'Proof must be an array',
        durationMs
      };
    }

    // Determine initial leaf hash:
    // If leaf is a 64-character lowercase hex string, verify both direct hash and canonicalized hash.
    const isLeafHex64 = typeof leaf === 'string' && HEX64_REGEX.test(leaf);
    const leafSerialized = isLeafHex64 ? leaf : canonicalSerialize(leaf);
    const initialHash = isLeafHex64 ? leaf.toLowerCase() : sha256Hex(leafSerialized);

    if (typeof root !== 'string' || !HEX64_REGEX.test(root)) {
      const durationMs = Math.max(0, nowMs() - start);
      this.lastVerifyTimeMs = durationMs;
      return {
        valid: false,
        leafHash: initialHash,
        computedRoot: null,
        expectedRoot: root ?? null,
        steps: [],
        durationMs
      };
    }

    const expectedRoot = root.toLowerCase();

    // Verify step by step
    let currentHash = initialHash;
    const steps = [{ level: 0, hash: currentHash, input: leafSerialized }];

    for (let i = 0; i < proof.length; i++) {
      const item = proof[i];
      let siblingHash = null;
      let position = 'right';

      if (typeof item === 'string') {
        siblingHash = item.toLowerCase();
        // If position is not specified, infer or try
        position = 'right';
      } else if (item && typeof item === 'object') {
        siblingHash = typeof item.hash === 'string' ? item.hash.toLowerCase() : String(item);
        position = item.position === 'left' ? 'left' : 'right';
      }

      if (!siblingHash || !HEX64_REGEX.test(siblingHash)) {
        const durationMs = Math.max(0, nowMs() - start);
        this.lastVerifyTimeMs = durationMs;
        return {
          valid: false,
          leafHash: initialHash,
          computedRoot: currentHash,
          expectedRoot,
          steps,
          durationMs
        };
      }

      currentHash = position === 'left'
        ? sha256Hex(`${siblingHash}${currentHash}`)
        : sha256Hex(`${currentHash}${siblingHash}`);

      steps.push({
        level: i + 1,
        hash: currentHash,
        siblingHash,
        position
      });
    }

    let valid = currentHash === expectedRoot;

    // Fallback: If leaf was hex64, but someone passed a raw 64-char string that was meant to be hashed
    if (!valid && isLeafHex64 && typeof leaf === 'string') {
      const hashedAgain = sha256Hex(leaf);
      let testHash = hashedAgain;
      for (let i = 0; i < proof.length; i++) {
        const item = proof[i];
        const sib = (typeof item === 'string' ? item : item.hash).toLowerCase();
        const pos = (item && item.position === 'left') ? 'left' : 'right';
        testHash = pos === 'left' ? sha256Hex(`${sib}${testHash}`) : sha256Hex(`${testHash}${sib}`);
      }
      if (testHash === expectedRoot) {
        currentHash = testHash;
        valid = true;
      }
    }

    const durationMs = Math.max(0, nowMs() - start);
    this.lastVerifyTimeMs = durationMs;

    return {
      valid,
      leafHash: initialHash,
      computedRoot: currentHash,
      expectedRoot,
      steps,
      durationMs
    };
  }

  /**
   * Verifies proof inclusion in sub-millisecond execution time.
   * @param {*} leaf
   * @param {Array} proof
   * @param {string} [root=this.root]
   * @returns {boolean}
   */
  verifyProof(leaf, proof, root = this.root) {
    try {
      return this.verifyProofDetailed(leaf, proof, root).valid;
    } catch {
      return false;
    }
  }
}

// Preset datasets for Streaming Cinema Hub video chunk streams
export const CINEMA_PRESET_DATASETS = {
  compact4: [
    'CHUNK-001 | 4K-HDR | AVC-H264 | 45.2 Mbps | PTS: 00:00:00.000',
    'CHUNK-002 | 4K-HDR | AVC-H264 | 46.1 Mbps | PTS: 00:00:02.000',
    'CHUNK-003 | 4K-HDR | AVC-H264 | 44.8 Mbps | PTS: 00:00:04.000',
    'CHUNK-004 | 4K-HDR | AVC-H264 | 45.9 Mbps | PTS: 00:00:06.000'
  ],
  odd5: [
    'CHUNK-001 | 4K-HDR | Dolby-Vision | 48.2 Mbps | Frame: 000001-000120',
    'CHUNK-002 | 4K-HDR | Dolby-Vision | 49.0 Mbps | Frame: 000121-000240',
    'CHUNK-003 | 4K-HDR | Dolby-Vision | 47.6 Mbps | Frame: 000241-000360',
    'CHUNK-004 | 4K-HDR | Dolby-Vision | 48.9 Mbps | Frame: 000361-000480',
    'CHUNK-005 | 4K-HDR | Dolby-Vision | 48.1 Mbps | Frame: 000481-000600 (Odd-Trailing)'
  ],
  cinema8: [
    'SCENE-A-CHUNK-01 | IMAX Enhanced | Atmos 7.1.4 | Keyframe: IDR-001',
    'SCENE-A-CHUNK-02 | IMAX Enhanced | Atmos 7.1.4 | Keyframe: B-002',
    'SCENE-A-CHUNK-03 | IMAX Enhanced | Atmos 7.1.4 | Keyframe: B-003',
    'SCENE-A-CHUNK-04 | IMAX Enhanced | Atmos 7.1.4 | Keyframe: P-004',
    'SCENE-B-CHUNK-05 | IMAX Enhanced | Atmos 7.1.4 | Keyframe: IDR-005',
    'SCENE-B-CHUNK-06 | IMAX Enhanced | Atmos 7.1.4 | Keyframe: B-006',
    'SCENE-B-CHUNK-07 | IMAX Enhanced | Atmos 7.1.4 | Keyframe: B-007',
    'SCENE-B-CHUNK-08 | IMAX Enhanced | Atmos 7.1.4 | Keyframe: P-008'
  ]
};

/**
 * Browser UI Mount logic for Streaming Cinema Hub Merkle Verifier Showcase
 */
export function mountMerkleVerifier() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  const datasetInput = document.getElementById('dataset-input');
  const buildBtn = document.getElementById('build-tree-btn');
  const datasetError = document.getElementById('dataset-error');
  const leafList = document.getElementById('leaf-list');

  const rootHashPill = document.getElementById('root-hash-pill');
  const rootStatusPill = document.getElementById('root-status-pill');
  const depthPill = document.getElementById('depth-pill');
  const leafCountPill = document.getElementById('leaf-count-pill');
  const latencyPill = document.getElementById('latency-pill');

  const verificationCard = document.getElementById('verification-card');
  const verificationBadge = document.getElementById('verification-badge');
  const verificationTitle = document.getElementById('verification-title');
  const verificationSummary = document.getElementById('verification-summary');

  const leafHashValue = document.getElementById('leaf-hash-value');
  const computedRootValue = document.getElementById('computed-root-value');
  const anchoredRootValue = document.getElementById('anchored-root-value');

  const claimedLeafInput = document.getElementById('claimed-leaf-input');
  const tamperBtn = document.getElementById('tamper-btn');
  const restoreBtn = document.getElementById('restore-btn');
  const proofSteps = document.getElementById('proof-steps');

  const treeVisualizer = document.getElementById('tree-visualizer');
  const treeConnectors = document.getElementById('tree-connectors');

  const presetButtons = document.querySelectorAll('[data-preset]');

  if (!datasetInput || !buildBtn) {
    return;
  }

  const engine = new StreamingCinemaHubMerkleEngine();
  let selectedIndex = 0;
  let simulatedTamperPayload = null;

  function parseInputLines() {
    return datasetInput.value
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  }

  function renderTreeVisualizer(proof, isVerified) {
    if (!treeVisualizer || !treeConnectors) return;

    const levels = engine.getLevels();
    if (levels.length === 0) {
      treeVisualizer.innerHTML = '<div class="empty-tree-state">Build a Merkle tree to inspect structure</div>';
      return;
    }

    const proofHashes = new Set((proof || []).map((step) => (step.hash || String(step)).toLowerCase()));
    const activeLevelIndices = new Map();
    let currIdx = selectedIndex;
    for (let l = 0; l < levels.length; l++) {
      activeLevelIndices.set(l, currIdx);
      currIdx = Math.floor(currIdx / 2);
    }

    // Render tree levels HTML
    let html = '';
    for (let levelIdx = levels.length - 1; levelIdx >= 0; levelIdx--) {
      const level = levels[levelIdx];
      const isRootLevel = levelIdx === levels.length - 1;
      const isLeafLevel = levelIdx === 0;

      html += `<div class="tree-level" data-level="${levelIdx}">`;
      html += `<div class="tree-level-label">${isRootLevel ? 'Root (L' + levelIdx + ')' : isLeafLevel ? 'Leaves (L0)' : 'L' + levelIdx}</div>`;
      html += '<div class="tree-level-nodes">';

      for (let nodeIdx = 0; nodeIdx < level.length; nodeIdx++) {
        const hash = level[nodeIdx];
        const isActivePath = activeLevelIndices.get(levelIdx) === nodeIdx;
        const isProofSibling = proofHashes.has(hash.toLowerCase());

        let nodeClass = 'tree-node';
        if (isRootLevel) nodeClass += ' node-root';
        if (isLeafLevel) nodeClass += ' node-leaf';
        if (isActivePath) {
          nodeClass += isVerified ? ' path-verified' : ' path-tampered';
        } else if (isProofSibling) {
          nodeClass += ' path-sibling';
        }

        const shortHash = `${hash.slice(0, 6)}…${hash.slice(-4)}`;
        html += `
          <div class="${nodeClass}" data-level="${levelIdx}" data-index="${nodeIdx}" title="${hash}">
            <div class="node-badge">${isRootLevel ? 'ROOT' : isLeafLevel ? `#${nodeIdx}` : `N${nodeIdx}`}</div>
            <code class="node-hash">${shortHash}</code>
          </div>
        `;
      }

      html += '</div></div>';
    }

    treeVisualizer.innerHTML = html;

    // Attach click listener to leaf nodes for direct auditing
    const leafNodes = treeVisualizer.querySelectorAll('.node-leaf');
    leafNodes.forEach((node) => {
      node.addEventListener('click', () => {
        const idx = Number(node.getAttribute('data-index'));
        if (Number.isInteger(idx)) {
          selectedIndex = idx;
          simulatedTamperPayload = null;
          evaluateSelectedLeaf();
        }
      });
    });
  }

  function evaluateSelectedLeaf() {
    if (!engine.getRootHash() || engine.leaves.length === 0) return;

    if (selectedIndex < 0 || selectedIndex >= engine.leaves.length) {
      selectedIndex = 0;
    }

    const originalPayload = engine.rawLeaves[selectedIndex];
    const leafPayload = simulatedTamperPayload !== null ? simulatedTamperPayload : originalPayload;

    if (claimedLeafInput) {
      claimedLeafInput.value = leafPayload;
    }

    const proof = engine.generateProof(selectedIndex);
    const result = engine.verifyProofDetailed(leafPayload, proof, engine.getRootHash());
    const isVerified = result.valid;

    // Update status pills
    if (rootHashPill) rootHashPill.textContent = `${engine.getRootHash().slice(0, 8)}…${engine.getRootHash().slice(-6)}`;
    if (rootStatusPill) {
      rootStatusPill.className = `status-pill ${isVerified ? 'is-verified' : 'is-tampered'}`;
      rootStatusPill.textContent = isVerified ? 'Integrity Verified' : 'Integrity Violated';
    }
    if (depthPill) depthPill.textContent = `Depth ${engine.getDepth()} levels`;
    if (leafCountPill) leafCountPill.textContent = `${engine.getLeafCount()} chunks`;
    if (latencyPill) latencyPill.textContent = `${result.durationMs < 0.01 ? '<0.01' : result.durationMs.toFixed(3)} ms verify`;

    // Update verification card
    if (verificationCard) {
      verificationCard.className = `verification-card ${isVerified ? 'state-verified' : 'state-tampered'}`;
    }
    if (verificationBadge) {
      verificationBadge.className = `verification-badge ${isVerified ? 'badge-verified' : 'badge-tampered'}`;
      verificationBadge.textContent = isVerified ? 'CRYPTOGRAPHIC PROOF VERIFIED' : 'TAMPER DETECTED';
    }
    if (verificationTitle) {
      verificationTitle.textContent = isVerified
        ? `Chunk #${selectedIndex} Inclusion Confirmed`
        : `Tampered Chunk #${selectedIndex} Mismatch`;
    }
    if (verificationSummary) {
      verificationSummary.textContent = isVerified
        ? `SHA-256 inclusion path for chunk #${selectedIndex} validated against anchored root in ${result.durationMs.toFixed(3)} ms across ${proof.length} audit steps.`
        : `Integrity failure! The computed hash trace does not match the anchored root hash for this streaming chunk.`;
    }

    if (leafHashValue) leafHashValue.textContent = result.leafHash || '—';
    if (computedRootValue) {
      computedRootValue.textContent = result.computedRoot || '—';
      computedRootValue.className = isVerified ? 'hash-match' : 'hash-mismatch';
    }
    if (anchoredRootValue) anchoredRootValue.textContent = result.expectedRoot || '—';

    // Render proof steps
    if (proofSteps) {
      if (proof.length === 0) {
        proofSteps.innerHTML = '<li class="proof-step">Single leaf tree: leaf hash directly matches the root.</li>';
      } else {
        proofSteps.innerHTML = proof.map((step, idx) => {
          const sibHash = step.hash || String(step);
          const pos = step.position || 'sibling';
          return `
            <li class="proof-step">
              <span class="step-num">Step ${idx + 1}</span>
              <span class="step-badge ${pos === 'left' ? 'badge-left' : 'badge-right'}">${pos.toUpperCase()} SIBLING</span>
              <code class="step-hash">${sibHash}</code>
            </li>
          `;
        }).join('');
      }
    }

    // Render leaf selectors
    renderLeafList();

    // Render visualizer
    renderTreeVisualizer(proof, isVerified);
  }

  function renderLeafList() {
    if (!leafList) return;
    leafList.innerHTML = engine.rawLeaves.map((leaf, idx) => {
      const isSelected = idx === selectedIndex;
      const isTampered = isSelected && simulatedTamperPayload !== null;
      return `
        <button type="button" class="leaf-chip ${isSelected ? 'is-selected' : ''} ${isTampered ? 'is-tampered' : ''}" data-index="${idx}">
          <span class="chip-index">Chunk #${idx}</span>
          <span class="chip-label">${leaf.length > 40 ? leaf.slice(0, 38) + '…' : leaf}</span>
        </button>
      `;
    }).join('');

    leafList.querySelectorAll('.leaf-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        selectedIndex = Number(chip.getAttribute('data-index'));
        simulatedTamperPayload = null;
        evaluateSelectedLeaf();
      });
    });
  }

  function rebuildTree() {
    const lines = parseInputLines();
    if (lines.length === 0) {
      if (datasetError) datasetError.textContent = 'Please enter at least one video chunk payload.';
      return;
    }
    if (datasetError) datasetError.textContent = '';

    simulatedTamperPayload = null;
    selectedIndex = 0;
    engine.buildTree(lines);
    evaluateSelectedLeaf();
  }

  buildBtn.addEventListener('click', rebuildTree);

  presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const presetKey = btn.getAttribute('data-preset');
      const data = CINEMA_PRESET_DATASETS[presetKey];
      if (data && datasetInput) {
        datasetInput.value = data.join('\n');
        rebuildTree();
      }
    });
  });

  if (tamperBtn) {
    tamperBtn.addEventListener('click', () => {
      if (!engine.getRootHash()) return;
      const original = engine.rawLeaves[selectedIndex];
      simulatedTamperPayload = `${original} [TAMPERED_AUDIO_WATERMARK_MODIFIED]`;
      evaluateSelectedLeaf();
    });
  }

  if (restoreBtn) {
    restoreBtn.addEventListener('click', () => {
      simulatedTamperPayload = null;
      evaluateSelectedLeaf();
    });
  }

  if (claimedLeafInput) {
    claimedLeafInput.addEventListener('input', (e) => {
      simulatedTamperPayload = e.target.value;
      evaluateSelectedLeaf();
    });
  }

  // Initialize with compact4 preset
  if (!datasetInput.value.trim()) {
    datasetInput.value = CINEMA_PRESET_DATASETS.compact4.join('\n');
  }
  rebuildTree();
}

// Auto mount in browser environments
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountMerkleVerifier);
  } else {
    mountMerkleVerifier();
  }
}
