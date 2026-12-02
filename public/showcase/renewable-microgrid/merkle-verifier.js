/**
 * Renewable Microgrid — Cryptographic Merkle Tree & Proof Verification Engine
 * Issue #4181 — Isolated Modular Implementation
 *
 * Implements a zero-dependency, high-performance synchronous FIPS 180-4 SHA-256
 * Merkle tree engine for clean energy telemetry, solar/wind generation blocks,
 * and smart autonomous grid load balancing records.
 *
 * Capabilities:
 * - Deterministic SHA-256 leaf hashing (RFC 6234 / FIPS 180-4)
 * - Balanced binary tree construction with trailing duplication for odd nodes
 * - Cryptographic audit path (inclusion proof) generation in O(log N)
 * - Sub-millisecond proof verification against trusted root hash
 * - Real-time tamper simulation and cryptographic mismatch detection
 */

// --- FIPS 180-4 SHA-256 Implementation ---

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

/**
 * Serializes input data deterministically for canonical hashing.
 * Sorts object keys recursively to guarantee identical digests.
 * @param {unknown} value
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
      return `[${value.map((item) => canonicalSerialize(item)).join(',')}]`;
    }
    const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
    const entries = keys.map((key) => `${JSON.stringify(key)}:${canonicalSerialize(value[key])}`);
    return `{${entries.join(',')}}`;
  }
  throw new TypeError(`Unsupported leaf data type: ${typeof value}`);
}

/**
 * Computes a standard SHA-256 hex digest for any UTF-8 string input.
 * @param {string} input
 * @returns {string} 64-character lowercase hexadecimal digest
 */
export function sha256Hex(input) {
  const bytes = TEXT_ENCODER.encode(String(input));
  const bitLength = bytes.length * 8;

  // Pad to 512-bit (64-byte) block boundary with 0x80 and 64-bit big-endian length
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
 * Renewable Microgrid Merkle Tree & Inclusion Proof Verification Engine
 */
export class RenewableMicrogridMerkleEngine {
  constructor(initialData = null) {
    this.leaves = [];
    this.leafHashes = [];
    this.levels = [];
    this.rootHash = null;
    this.lastBuildTimeMs = 0;
    this.lastVerificationTimeMs = 0;

    if (Array.isArray(initialData) && initialData.length > 0) {
      this.buildTree(initialData);
    }
  }

  /**
   * Computes SHA-256 digest of arbitrary UTF-8 string or object.
   * @param {string|unknown} input
   * @returns {string}
   */
  sha256(input) {
    return sha256Hex(typeof input === 'string' ? input : canonicalSerialize(input));
  }

  /**
   * Hashes a single leaf payload using canonical serialization.
   * @param {unknown} leafData
   * @returns {string}
   */
  hashLeaf(leafData) {
    return this.sha256(canonicalSerialize(leafData));
  }

  /**
   * Concatenates two child hashes and computes their parent SHA-256 digest.
   * @param {string} leftHash
   * @param {string} rightHash
   * @returns {string}
   */
  hashPair(leftHash, rightHash) {
    return this.sha256(`${leftHash}${rightHash}`);
  }

  /**
   * Calculates SHA-256 leaf hashes and constructs a balanced binary Merkle tree.
   * Odd-length levels duplicate their trailing node to preserve balanced binary pairing.
   * @param {Array<unknown>} dataArray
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
    this.lastBuildTimeMs = Number((nowMs() - start).toFixed(4));

    return {
      rootHash: this.rootHash,
      leafCount: this.leaves.length,
      depth: this.getDepth(),
      levels: this.levels.map((lvl) => [...lvl]),
      buildTimeMs: this.lastBuildTimeMs
    };
  }

  /**
   * Returns the current Merkle root hash or null if no tree exists.
   * @returns {string|null}
   */
  getRootHash() {
    return this.rootHash;
  }

  /**
   * Returns the tree depth (number of parent hashing levels above leaves).
   * @returns {number}
   */
  getDepth() {
    return this.levels.length > 0 ? this.levels.length - 1 : 0;
  }

  /**
   * Generates a cryptographic inclusion proof (audit path) for the leaf at index.
   * Each proof element provides the sibling hash and whether it sits on the 'left' or 'right'.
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
   * Verifies an inclusion proof in sub-millisecond execution time.
   * Reconstructs candidate root from leaf data and audit path, verifying against expected root.
   * @param {unknown} leaf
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

      return currentHash.toLowerCase() === root.toLowerCase();
    } catch {
      return false;
    } finally {
      this.lastVerificationTimeMs = Number((nowMs() - start).toFixed(4));
    }
  }

  /**
   * Detailed verification returning step-by-step trace and millisecond timing.
   * @param {unknown} leaf
   * @param {Array<{ position: 'left'|'right', hash: string }>} proof
   * @param {string} root
   * @returns {{ isValid: boolean, leafHash: string|null, reconstructedRoot: string|null, expectedRoot: string|null, executionTimeMs: number, steps: Array<{ stepIndex: number, position: 'left'|'right', siblingHash: string, resultHash: string }> }}
   */
  verifyProofDetailed(leaf, proof, root) {
    const start = nowMs();

    if (leaf === null || leaf === undefined || !Array.isArray(proof) || typeof root !== 'string' || !HEX_HASH_PATTERN.test(root)) {
      return {
        isValid: false,
        leafHash: null,
        reconstructedRoot: null,
        expectedRoot: typeof root === 'string' ? root : null,
        executionTimeMs: Number((nowMs() - start).toFixed(4)),
        steps: []
      };
    }

    try {
      const leafHash = this.hashLeaf(leaf);
      let currentHash = leafHash;
      const steps = [];

      for (let i = 0; i < proof.length; i++) {
        const step = proof[i];
        if (!step || typeof step.hash !== 'string' || !HEX_HASH_PATTERN.test(step.hash) || (step.position !== 'left' && step.position !== 'right')) {
          return {
            isValid: false,
            leafHash,
            reconstructedRoot: null,
            expectedRoot: root,
            executionTimeMs: Number((nowMs() - start).toFixed(4)),
            steps
          };
        }

        const siblingHash = step.hash.toLowerCase();
        currentHash = step.position === 'left'
          ? this.hashPair(siblingHash, currentHash)
          : this.hashPair(currentHash, siblingHash);

        steps.push({
          stepIndex: i,
          position: step.position,
          siblingHash,
          resultHash: currentHash
        });
      }

      const isValid = currentHash.toLowerCase() === root.toLowerCase();
      const executionTimeMs = Number((nowMs() - start).toFixed(4));
      this.lastVerificationTimeMs = executionTimeMs;

      return {
        isValid,
        leafHash,
        reconstructedRoot: currentHash,
        expectedRoot: root,
        executionTimeMs,
        steps
      };
    } catch {
      return {
        isValid: false,
        leafHash: null,
        reconstructedRoot: null,
        expectedRoot: root,
        executionTimeMs: Number((nowMs() - start).toFixed(4)),
        steps: []
      };
    }
  }

  /**
   * Returns a top-down structural snapshot of the Merkle tree for UI hierarchy rendering.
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

// --- DOM Interactive Controller ---
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const PRESETS = {
    telemetry: [
      'PV-ARRAY-01 | Solar Generation: 450.2 kW | Irradiance: 890 W/m² | Inverter Eff: 98.4%',
      'PV-ARRAY-02 | Solar Generation: 388.7 kW | Irradiance: 865 W/m² | Inverter Eff: 98.1%',
      'WIND-TURBINE-A | Aero Generation: 640.5 kW | Wind Speed: 11.4 m/s | Rotor: 14.8 RPM',
      'WIND-TURBINE-B | Aero Generation: 710.0 kW | Wind Speed: 12.2 m/s | Rotor: 15.6 RPM'
    ],
    storage: [
      'BESS-BANK-01 | Lithium-Ion Reserve | SOC: 84.5% | Discharge: 220 kW | Cell Temp: 22.8°C',
      'BESS-BANK-02 | Flow Battery Hybrid | SOC: 91.2% | Discharge: 150 kW | Cell Temp: 21.4°C',
      'BESS-BANK-03 | Supercapacitor Array | SOC: 99.8% | Frequency Buffer: Ready | Temp: 20.1°C',
      'EV-FLEET-V2G | Distributed Bi-Directional | Fleet Count: 28 | Grid Injection: 195 kW'
    ],
    loadBalancing: [
      'LOAD-ZONE-NORTH | Residential Demand: 512.4 kW | Power Factor: 0.98 | Offset: Clean 100%',
      'LOAD-ZONE-SOUTH | Commercial Hub: 840.1 kW | Peak Shaving: Active | Offset: Clean 94%',
      'LOAD-ZONE-EAST | Industrial Microgrid: 1,120.0 kW | Curtailment Buffer: 40 kW',
      'DISPATCH-EVENT-4181 | Surplus Diverted to Pumped Hydro & Electrolyzers | Delta: +230 kW'
    ],
    oddNodes: [
      'SENSOR-NODE-01 | Solar Rooftop East: 12.4 kW',
      'SENSOR-NODE-02 | Wind Mast Heights: 88.0 kW',
      'SENSOR-NODE-03 | Hydro Intake Velocity: 34.5 kW',
      'SENSOR-NODE-04 | Biomass Backup Unit: 15.0 kW',
      'SENSOR-NODE-05 | Geothermal Heat Pump: 28.2 kW'
    ]
  };

  window.addEventListener('DOMContentLoaded', () => {
    const engine = new RenewableMicrogridMerkleEngine();
    let selectedIndex = 0;
    let activeProof = [];

    // DOM Elements
    const datasetInput = document.getElementById('datasetInput');
    const quickRecordInput = document.getElementById('quickRecordInput');
    const appendRecordBtn = document.getElementById('appendRecordBtn');
    const buildTreeBtn = document.getElementById('buildTreeBtn');
    const leafChipList = document.getElementById('leafChipList');
    const leafCountMeta = document.getElementById('leafCountMeta');

    // Status Pill & Verification Card
    const rootStatusPill = document.getElementById('rootStatusPill');
    const rootPillState = document.getElementById('rootPillState');
    const rootPillHash = document.getElementById('rootPillHash');
    const verificationCard = document.getElementById('verificationCard');
    const verifyBadge = document.getElementById('verifyBadge');
    const verifyTimeValue = document.getElementById('verifyTimeValue');
    const proofLengthValue = document.getElementById('proofLengthValue');
    const treeDepthValue = document.getElementById('treeDepthValue');
    const buildTimeValue = document.getElementById('buildTimeValue');

    // Tamper Controls
    const selectedLeafLabel = document.getElementById('selectedLeafLabel');
    const tamperFlag = document.getElementById('tamperFlag');
    const auditedLeafInput = document.getElementById('auditedLeafInput');
    const simulateTamperBtn = document.getElementById('simulateTamperBtn');
    const restoreLeafBtn = document.getElementById('restoreLeafBtn');

    // Hashes & Audit Path
    const leafHashDisplay = document.getElementById('leafHashDisplay');
    const reconstructedRootDisplay = document.getElementById('reconstructedRootDisplay');
    const expectedRootDisplay = document.getElementById('expectedRootDisplay');
    const auditPathList = document.getElementById('auditPathList');

    // Visualizer Canvas
    const treeLevels = document.getElementById('treeLevels');
    const treeConnectors = document.getElementById('treeConnectors');
    const treeCanvas = document.getElementById('treeCanvas');

    function parseDatasetLines() {
      return datasetInput.value
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
    }

    function mutatePayload(payload) {
      if (payload.includes('kW')) {
        return payload.replace(/\b(\d+(\.\d+)?)\s?kW\b/, (match, num) => `${(parseFloat(num) * 1.5 + 42).toFixed(1)} kW [TAMPERED]`);
      }
      return `${payload} [CORRUPTED_GRID_DATA]`;
    }

    function renderLeafChips() {
      leafChipList.replaceChildren();
      leafCountMeta.textContent = `${engine.leaves.length} records`;

      engine.leaves.forEach((leaf, idx) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `leaf-chip ${idx === selectedIndex ? 'active' : ''}`;
        chip.setAttribute('role', 'option');
        chip.setAttribute('aria-selected', idx === selectedIndex ? 'true' : 'false');

        const indexBadge = document.createElement('span');
        indexBadge.className = 'chip-idx mono';
        indexBadge.textContent = `#${idx}`;

        const textSpan = document.createElement('span');
        textSpan.className = 'chip-text';
        textSpan.textContent = String(leaf);

        chip.append(indexBadge, textSpan);
        chip.addEventListener('click', () => {
          selectLeaf(idx);
        });
        leafChipList.appendChild(chip);
      });
    }

    function selectLeaf(index) {
      if (engine.leaves.length === 0) return;
      selectedIndex = Math.max(0, Math.min(index, engine.leaves.length - 1));
      auditedLeafInput.value = String(engine.leaves[selectedIndex]);
      renderLeafChips();
      runVerificationAndRender();
    }

    function runVerificationAndRender() {
      const root = engine.getRootHash();
      if (!root) {
        setEmptyState();
        return;
      }

      try {
        activeProof = engine.generateProof(selectedIndex);
      } catch (err) {
        console.warn('Proof generation warning:', err);
        activeProof = [];
      }

      const auditedData = auditedLeafInput.value;
      const authenticData = String(engine.leaves[selectedIndex]);
      const isTampered = auditedData !== authenticData;

      tamperFlag.hidden = !isTampered;
      restoreLeafBtn.disabled = !isTampered;

      const detailed = engine.verifyProofDetailed(auditedData, activeProof, root);
      const isValid = detailed.isValid;

      // Update Root Status Pill
      rootStatusPill.className = `root-pill ${isValid ? 'root-pill--verified' : 'root-pill--tampered'}`;
      rootPillState.textContent = isValid ? 'INTEGRITY VERIFIED' : 'TAMPER DETECTED';
      rootPillHash.textContent = `${root.slice(0, 10)}…${root.slice(-8)}`;
      rootPillHash.title = root;

      // Update Proof Verification Card
      verificationCard.className = `mv-card status-card ${isValid ? 'status-card--verified' : 'status-card--tampered'}`;
      verifyBadge.className = `verify-badge ${isValid ? 'verify-badge--verified' : 'verify-badge--tampered'}`;
      verifyBadge.textContent = isValid ? 'PROOF VALID (GENUINE)' : 'HASH MISMATCH (TAMPERED)';

      verifyTimeValue.textContent = `${detailed.executionTimeMs.toFixed(3)} ms`;
      proofLengthValue.textContent = String(activeProof.length);
      treeDepthValue.textContent = String(engine.getDepth());
      buildTimeValue.textContent = `${engine.lastBuildTimeMs.toFixed(3)} ms`;

      selectedLeafLabel.textContent = `Leaf #${selectedIndex}`;
      leafHashDisplay.textContent = detailed.leafHash || '—';
      reconstructedRootDisplay.textContent = detailed.reconstructedRoot || '—';
      expectedRootDisplay.textContent = root;

      renderAuditPathList(activeProof, detailed.steps, isValid);
      renderTreeVisualizer(isValid, isTampered);
    }

    function setEmptyState() {
      rootStatusPill.className = 'root-pill root-pill--idle';
      rootPillState.textContent = 'NO TREE';
      rootPillHash.textContent = '—';

      verificationCard.className = 'mv-card status-card status-card--idle';
      verifyBadge.className = 'verify-badge verify-badge--idle';
      verifyBadge.textContent = 'AWAITING DATA';

      leafHashDisplay.textContent = '—';
      reconstructedRootDisplay.textContent = '—';
      expectedRootDisplay.textContent = '—';
      auditPathList.replaceChildren();
      treeLevels.replaceChildren();
      treeConnectors.replaceChildren();
    }

    function renderAuditPathList(proof, steps, isValid) {
      auditPathList.replaceChildren();

      if (proof.length === 0) {
        const li = document.createElement('li');
        li.className = 'audit-empty-step mono';
        li.textContent = engine.leaves.length === 1
          ? 'Single leaf tree: leaf hash directly matches Merkle root (depth = 0).'
          : 'No audit steps generated.';
        auditPathList.appendChild(li);
        return;
      }

      proof.forEach((step, idx) => {
        const li = document.createElement('li');
        li.className = 'audit-step-item';

        const stepBadge = document.createElement('span');
        stepBadge.className = 'step-badge mono';
        stepBadge.textContent = `Hop ${idx + 1}`;

        const dirBadge = document.createElement('span');
        dirBadge.className = `pos-badge mono ${step.position}`;
        dirBadge.textContent = step.position.toUpperCase();

        const hashEl = document.createElement('code');
        hashEl.className = 'step-hash mono';
        hashEl.textContent = `${step.hash.slice(0, 16)}…${step.hash.slice(-12)}`;
        hashEl.title = step.hash;

        const detailSpan = document.createElement('span');
        detailSpan.className = 'step-meta muted-meta';
        detailSpan.textContent = `Level ${step.level} sibling [#${step.siblingIndex}]`;

        li.append(stepBadge, dirBadge, hashEl, detailSpan);
        auditPathList.appendChild(li);
      });
    }

    function renderTreeVisualizer(isValid, isTampered) {
      treeLevels.replaceChildren();
      const structure = engine.getTreeStructure();
      if (!structure.levels.length) return;

      const activeSiblingMap = new Map();
      activeProof.forEach((p) => {
        activeSiblingMap.set(`${p.level}:${p.siblingIndex}`, p.position);
      });

      // Active path node coordinates for SVG drawing
      structure.levels.forEach((nodes, visualLevelIdx) => {
        const levelRow = document.createElement('div');
        levelRow.className = 'tree-level-row';

        const rowLabel = document.createElement('div');
        rowLabel.className = 'level-label mono';
        const actualLevel = structure.levels.length - 1 - visualLevelIdx;
        rowLabel.textContent = actualLevel === structure.depth
          ? 'ROOT'
          : actualLevel === 0
          ? 'LEAVES'
          : `L${actualLevel}`;
        levelRow.appendChild(rowLabel);

        const nodesGroup = document.createElement('div');
        nodesGroup.className = 'tree-nodes-group';

        nodes.forEach((node) => {
          const nodeCard = document.createElement('div');
          nodeCard.id = `tree-node-${node.level}-${node.index}`;
          nodeCard.className = 'tree-node';

          // Determine node role in current verification
          let nodeRole = 'normal';
          const isTargetLeaf = node.isLeaf && node.index === selectedIndex;
          const isSibling = activeSiblingMap.has(`${node.level}:${node.index}`);

          // Check if node is on the path from target leaf up to root
          const pathIndexAtLevel = Math.floor(selectedIndex / Math.pow(2, node.level));
          const isOnActivePath = node.index === pathIndexAtLevel;

          if (isTargetLeaf) {
            nodeRole = isTampered ? 'tampered-leaf' : 'target-leaf';
          } else if (isSibling) {
            nodeRole = 'sibling';
          } else if (isOnActivePath) {
            nodeRole = isValid ? 'path-verified' : 'path-tampered';
          }

          nodeCard.classList.add(`node--${nodeRole}`);

          const tag = document.createElement('span');
          tag.className = 'node-tag mono';
          tag.textContent = node.isRoot
            ? 'ROOT'
            : node.isLeaf
            ? `L#${node.index}`
            : `N[${node.level},${node.index}]`;

          const digest = document.createElement('code');
          digest.className = 'node-hash mono';
          digest.textContent = `${node.hash.slice(0, 6)}…${node.hash.slice(-4)}`;
          digest.title = node.hash;

          nodeCard.append(tag, digest);

          if (node.isLeaf) {
            nodeCard.classList.add('node--clickable');
            nodeCard.addEventListener('click', () => {
              selectLeaf(node.index);
            });
          }

          nodesGroup.appendChild(nodeCard);
        });

        levelRow.appendChild(nodesGroup);
        treeLevels.appendChild(levelRow);
      });

      // Draw SVG connectors on next animation frame
      requestAnimationFrame(() => {
        drawTreeConnectors(isValid);
      });
    }

    function drawTreeConnectors(isValid) {
      treeConnectors.replaceChildren();
      const structure = engine.getTreeStructure();
      if (structure.levels.length < 2) return;

      const canvasRect = treeCanvas.getBoundingClientRect();
      treeConnectors.setAttribute('width', `${treeCanvas.scrollWidth}px`);
      treeConnectors.setAttribute('height', `${treeCanvas.scrollHeight}px`);

      // Draw lines between level L and L-1
      for (let visualIdx = 0; visualIdx < structure.levels.length - 1; visualIdx++) {
        const parentNodes = structure.levels[visualIdx];
        const childNodes = structure.levels[visualIdx + 1];

        parentNodes.forEach((parent) => {
          const parentEl = document.getElementById(`tree-node-${parent.level}-${parent.index}`);
          if (!parentEl) return;
          const pRect = parentEl.getBoundingClientRect();
          const px = pRect.left + pRect.width / 2 - canvasRect.left + treeCanvas.scrollLeft;
          const py = pRect.bottom - canvasRect.top + treeCanvas.scrollTop;

          // Binary children indices in child level (which is parent.level - 1)
          const leftChildIdx = parent.index * 2;
          const rightChildIdx = parent.index * 2 + 1;

          [leftChildIdx, rightChildIdx].forEach((childIdx) => {
            // If child index within range
            const actualChildIdx = Math.min(childIdx, childNodes.length - 1);
            const childEl = document.getElementById(`tree-node-${parent.level - 1}-${actualChildIdx}`);
            if (!childEl) return;

            const cRect = childEl.getBoundingClientRect();
            const cx = cRect.left + cRect.width / 2 - canvasRect.left + treeCanvas.scrollLeft;
            const cy = cRect.top - canvasRect.top + treeCanvas.scrollTop;

            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            const midY = (py + cy) / 2;
            const d = `M ${px} ${py} C ${px} ${midY}, ${cx} ${midY}, ${cx} ${cy}`;
            path.setAttribute('d', d);

            // Path highlight determination
            const targetPathParentIdx = Math.floor(selectedIndex / Math.pow(2, parent.level));
            const targetPathChildIdx = Math.floor(selectedIndex / Math.pow(2, parent.level - 1));
            const isHighlightLine = parent.index === targetPathParentIdx && actualChildIdx === targetPathChildIdx;

            path.setAttribute(
              'class',
              isHighlightLine
                ? (isValid ? 'connector-line connector-line--verified' : 'connector-line connector-line--tampered')
                : 'connector-line connector-line--default'
            );

            treeConnectors.appendChild(path);
          });
        });
      }
    }

    function buildFromTextarea() {
      const records = parseDatasetLines();
      if (records.length === 0) {
        alert('Please enter at least one renewable microgrid telemetry line.');
        return;
      }
      engine.buildTree(records);
      selectedIndex = Math.min(selectedIndex, records.length - 1);
      selectLeaf(selectedIndex);
    }

    // Event Listeners
    document.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-preset');
        const rows = PRESETS[key] || PRESETS.telemetry;
        datasetInput.value = rows.join('\n');
        selectedIndex = 0;
        buildFromTextarea();
      });
    });

    appendRecordBtn.addEventListener('click', () => {
      const value = quickRecordInput.value.trim();
      if (!value) return;
      const lines = parseDatasetLines();
      lines.push(value);
      datasetInput.value = lines.join('\n');
      quickRecordInput.value = '';
      selectedIndex = lines.length - 1;
      buildFromTextarea();
    });

    quickRecordInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        appendRecordBtn.click();
      }
    });

    buildTreeBtn.addEventListener('click', () => {
      buildFromTextarea();
    });

    auditedLeafInput.addEventListener('input', () => {
      runVerificationAndRender();
    });

    simulateTamperBtn.addEventListener('click', () => {
      if (engine.leaves.length === 0) return;
      const authentic = String(engine.leaves[selectedIndex]);
      auditedLeafInput.value = mutatePayload(
        auditedLeafInput.value === authentic ? authentic : auditedLeafInput.value
      );
      runVerificationAndRender();
    });

    restoreLeafBtn.addEventListener('click', () => {
      if (engine.leaves.length === 0) return;
      auditedLeafInput.value = String(engine.leaves[selectedIndex]);
      runVerificationAndRender();
    });

    window.addEventListener('resize', () => {
      if (engine.getRootHash()) {
        const isValid = engine.verifyProof(auditedLeafInput.value, activeProof, engine.getRootHash());
        drawTreeConnectors(isValid);
      }
    });

    // Initialize with default Solar & Wind Telemetry preset
    datasetInput.value = PRESETS.telemetry.join('\n');
    buildFromTextarea();
  });
}
