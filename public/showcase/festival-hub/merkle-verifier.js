const TEXT_ENCODER = new TextEncoder();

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

const SHA256_INIT = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
]);

const HEX_DIGITS = '0123456789abcdef';
const HEX_REGEX = /^[0-9a-f]{64}$/i;

function rotr(value, bits) {
  return (value >>> bits) | (value << (32 - bits));
}

/**
 * Pure-JS FIPS 180-4 SHA-256 digest returning a 32-byte Uint8Array.
 * Runs synchronously in sub-millisecond time across both Browser and Node.js.
 */
function sha256Bytes(inputBytes) {
  const byteLength = inputBytes.length;
  const totalLength = ((byteLength + 9 + 63) >> 6) << 6;
  const padded = new Uint8Array(totalLength);
  padded.set(inputBytes);
  padded[byteLength] = 0x80;

  const bitLengthHigh = Math.floor((byteLength * 8) / 0x100000000);
  const bitLengthLow = (byteLength * 8) >>> 0;
  const view = new DataView(padded.buffer);
  view.setUint32(totalLength - 8, bitLengthHigh, false);
  view.setUint32(totalLength - 4, bitLengthLow, false);

  let h0 = SHA256_INIT[0];
  let h1 = SHA256_INIT[1];
  let h2 = SHA256_INIT[2];
  let h3 = SHA256_INIT[3];
  let h4 = SHA256_INIT[4];
  let h5 = SHA256_INIT[5];
  let h6 = SHA256_INIT[6];
  let h7 = SHA256_INIT[7];

  const w = new Uint32Array(64);

  for (let offset = 0; offset < totalLength; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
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
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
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

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

function bytesToHex(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    hex += HEX_DIGITS[b >>> 4] + HEX_DIGITS[b & 0x0f];
  }
  return hex;
}

function hexToBytes(hex) {
  const normalized = hex.toLowerCase();
  const out = new Uint8Array(normalized.length >>> 1);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(normalized.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqualBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function serializeLeaf(leaf) {
  if (leaf === undefined) {
    throw new TypeError('Leaf value cannot be undefined.');
  }
  if (leaf instanceof Uint8Array) {
    return leaf;
  }
  if (typeof leaf === 'string') {
    return TEXT_ENCODER.encode(leaf);
  }
  const encoded = JSON.stringify(leaf);
  if (encoded === undefined) {
    throw new TypeError('Leaf value must be JSON-serializable or a string.');
  }
  return TEXT_ENCODER.encode(encoded);
}

/** Domain-separated leaf digest (0x00 || payload) to prevent second-preimage attacks. */
function hashLeafBytes(leaf) {
  const payload = serializeLeaf(leaf);
  const buffer = new Uint8Array(1 + payload.length);
  buffer[0] = 0x00;
  buffer.set(payload, 1);
  return sha256Bytes(buffer);
}

/** Domain-separated internal node digest (0x01 || left || right). */
function hashNodeBytes(leftBytes, rightBytes) {
  const buffer = new Uint8Array(1 + leftBytes.length + rightBytes.length);
  buffer[0] = 0x01;
  buffer.set(leftBytes, 1);
  buffer.set(rightBytes, 1 + leftBytes.length);
  return sha256Bytes(buffer);
}

/**
 * Cryptographic Merkle tree engine for Festival Hub integrity verification.
 * Uses domain-separated SHA-256 hashing and balanced binary tree padding.
 */
export class FestivalHubMerkleEngine {
  #leaves = [];
  #levels = [];
  #root = null;
  #lastBuildMs = 0;

  static sha256(value) {
    return bytesToHex(sha256Bytes(serializeLeaf(value)));
  }

  static hashLeaf(leaf) {
    return bytesToHex(hashLeafBytes(leaf));
  }

  static hashNodes(leftHex, rightHex) {
    if (!HEX_REGEX.test(leftHex) || !HEX_REGEX.test(rightHex)) {
      throw new TypeError('Node hashes must be 64-character hexadecimal SHA-256 digests.');
    }
    return bytesToHex(hashNodeBytes(hexToBytes(leftHex), hexToBytes(rightHex)));
  }

  /**
   * Builds a balanced binary Merkle tree from an array of leaf records.
   * Odd-length levels duplicate their trailing node hash to keep the tree binary.
   */
  buildTree(dataArray) {
    if (!Array.isArray(dataArray)) {
      throw new TypeError('Dataset must be an array.');
    }

    const start = performance.now();

    if (dataArray.length === 0) {
      this.#leaves = [];
      this.#levels = [];
      this.#root = null;
      this.#lastBuildMs = performance.now() - start;
      return this.getSnapshot();
    }

    const leaves = dataArray.slice();
    const leafLevel = leaves.map((item, index) => {
      const bytes = hashLeafBytes(item);
      return {
        hash: bytesToHex(bytes),
        bytes,
        level: 0,
        index,
        label: typeof item === 'string' ? item : JSON.stringify(item),
        leftChildIndex: null,
        rightChildIndex: null,
        duplicatedRight: false
      };
    });

    const levels = [leafLevel];
    let currentLevel = leafLevel;
    let levelNumber = 1;

    while (currentLevel.length > 1) {
      const nextLevel = [];
      for (let i = 0; i < currentLevel.length; i += 2) {
        const left = currentLevel[i];
        const hasRight = i + 1 < currentLevel.length;
        const right = hasRight ? currentLevel[i + 1] : left;
        const bytes = hashNodeBytes(left.bytes, right.bytes);
        nextLevel.push({
          hash: bytesToHex(bytes),
          bytes,
          level: levelNumber,
          index: nextLevel.length,
          label: null,
          leftChildIndex: i,
          rightChildIndex: hasRight ? i + 1 : i,
          duplicatedRight: !hasRight
        });
      }
      levels.push(nextLevel);
      currentLevel = nextLevel;
      levelNumber++;
    }

    this.#leaves = leaves;
    this.#levels = levels;
    this.#root = currentLevel[0].hash;
    this.#lastBuildMs = performance.now() - start;

    return this.getSnapshot();
  }

  getRootHash() {
    return this.#root;
  }

  getSnapshot() {
    return {
      root: this.#root,
      leafCount: this.#leaves.length,
      depth: this.#levels.length,
      buildTimeMs: this.#lastBuildMs,
      levels: this.#levels.map(level =>
        level.map(({ hash, level: lvl, index, label, leftChildIndex, rightChildIndex, duplicatedRight }) => ({
          hash,
          level: lvl,
          index,
          label,
          leftChildIndex,
          rightChildIndex,
          duplicatedRight
        }))
      )
    };
  }

  /**
   * Generates the ordered cryptographic audit path for the leaf at `index`.
   */
  generateProof(index) {
    if (this.#levels.length === 0) {
      throw new RangeError('Cannot generate a proof from an empty Merkle tree.');
    }
    if (!Number.isInteger(index) || index < 0 || index >= this.#leaves.length) {
      throw new RangeError(`Leaf index ${index} is out of bounds for ${this.#leaves.length} leaves.`);
    }

    const proof = [];
    let currentIndex = index;

    for (let level = 0; level < this.#levels.length - 1; level++) {
      const nodes = this.#levels[level];
      const isRightNode = currentIndex % 2 === 1;
      const rawSiblingIndex = isRightNode ? currentIndex - 1 : currentIndex + 1;
      const siblingIndex = rawSiblingIndex < nodes.length ? rawSiblingIndex : currentIndex;
      const sibling = nodes[siblingIndex];

      proof.push({
        hash: sibling.hash,
        position: isRightNode ? 'left' : 'right',
        level,
        index: siblingIndex,
        isDuplicate: rawSiblingIndex >= nodes.length
      });

      currentIndex = Math.floor(currentIndex / 2);
    }

    return proof;
  }

  /**
   * Verifies a leaf payload against an ordered audit proof and expected root hash.
   */
  verifyProof(leaf, proof, root) {
    return this.verifyProofDetailed(leaf, proof, root).valid;
  }

  /**
   * Verifies an inclusion proof and returns intermediate root trace and timing metadata.
   */
  verifyProofDetailed(leaf, proof, root) {
    const start = performance.now();
    if (
      leaf === undefined ||
      !Array.isArray(proof) ||
      typeof root !== 'string' ||
      !HEX_REGEX.test(root)
    ) {
      return {
        valid: false,
        leafHash: null,
        computedRoot: null,
        expectedRoot: typeof root === 'string' ? root : null,
        steps: [],
        durationMs: performance.now() - start
      };
    }

    let currentBytes;
    try {
      currentBytes = hashLeafBytes(leaf);
    } catch {
      return {
        valid: false,
        leafHash: null,
        computedRoot: null,
        expectedRoot: root.toLowerCase(),
        steps: [],
        durationMs: performance.now() - start
      };
    }

    const leafHash = bytesToHex(currentBytes);
    const steps = [];

    for (let i = 0; i < proof.length; i++) {
      const step = proof[i];
      if (
        !step ||
        typeof step.hash !== 'string' ||
        !HEX_REGEX.test(step.hash) ||
        (step.position !== 'left' && step.position !== 'right')
      ) {
        return {
          valid: false,
          leafHash,
          computedRoot: null,
          expectedRoot: root.toLowerCase(),
          steps,
          durationMs: performance.now() - start
        };
      }

      const siblingBytes = hexToBytes(step.hash);
      const inputHash = bytesToHex(currentBytes);
      currentBytes = step.position === 'left'
        ? hashNodeBytes(siblingBytes, currentBytes)
        : hashNodeBytes(currentBytes, siblingBytes);

      steps.push({
        step: i + 1,
        level: step.level ?? i,
        position: step.position,
        inputHash,
        siblingHash: step.hash.toLowerCase(),
        outputHash: bytesToHex(currentBytes)
      });
    }

    const expectedBytes = hexToBytes(root);
    const valid = constantTimeEqualBytes(currentBytes, expectedBytes);

    return {
      valid,
      leafHash,
      computedRoot: bytesToHex(currentBytes),
      expectedRoot: root.toLowerCase(),
      steps,
      durationMs: performance.now() - start
    };
  }
}

const PRESET_DATASETS = {
  passes: [
    'PW26-VIP-001 | Stage: Cyber Dome | Tier: Backstage',
    'PW26-VIP-002 | Stage: Neon Atrium | Tier: All-Access',
    'PW26-GEN-003 | Stage: Main Arena | Tier: Day-1 Pass',
    'PW26-GEN-004 | Stage: Sub-Bass Vault | Tier: Night Pass'
  ],
  stages: [
    'CHK-01 | Laser Grid Sync | 120 BPM | Checksum: OK',
    'CHK-02 | Spatial Audio Array | 96 kHz | Checksum: OK',
    'CHK-03 | Hologram Rig B | Frame-Lock | Checksum: OK',
    'CHK-04 | DMX Pyro Sequencer | Armed | Checksum: OK',
    'CHK-05 | RFID Gate Mesh | Online | Checksum: OK'
  ],
  telemetry: [
    'GATE-A1 | Admitted: 1,420 | Latency: 12ms',
    'GATE-A2 | Admitted: 1,185 | Latency: 14ms',
    'GATE-B1 | Admitted: 980 | Latency: 11ms',
    'GATE-B2 | Admitted: 1,050 | Latency: 13ms',
    'GATE-C1 | Admitted: 760 | Latency: 15ms',
    'GATE-C2 | Admitted: 840 | Latency: 12ms',
    'GATE-VIP | Admitted: 310 | Latency: 9ms',
    'GATE-CREW | Admitted: 145 | Latency: 8ms'
  ]
};

function shortHash(hash) {
  if (!hash) return '—';
  return `${hash.slice(0, 8)}…${hash.slice(-6)}`;
}

function mountMerkleVerifier() {
  if (typeof document === 'undefined') return;
  const rootEl = document.querySelector('[data-merkle-lab]');
  if (!rootEl) return;

  const engine = new FestivalHubMerkleEngine();
  const els = {
    datasetInput: rootEl.querySelector('#dataset-input'),
    buildBtn: rootEl.querySelector('#build-tree-btn'),
    presetBtns: rootEl.querySelectorAll('[data-preset]'),
    rootPill: rootEl.querySelector('#root-status-pill'),
    rootHash: rootEl.querySelector('#root-hash-value'),
    treeDepth: rootEl.querySelector('#tree-depth-value'),
    leafCount: rootEl.querySelector('#leaf-count-value'),
    buildLatency: rootEl.querySelector('#build-latency-value'),
    treeCanvas: rootEl.querySelector('#tree-visualizer'),
    leafSelect: rootEl.querySelector('#leaf-select'),
    leafPayloadInput: rootEl.querySelector('#leaf-payload-preview'),
    tamperBtn: rootEl.querySelector('#tamper-btn'),
    restoreBtn: rootEl.querySelector('#restore-btn'),
    verifyCard: rootEl.querySelector('#verification-card'),
    verifyBadge: rootEl.querySelector('#verify-status-badge'),
    verifyMessage: rootEl.querySelector('#verify-status-message'),
    verifyLatency: rootEl.querySelector('#verify-latency-value'),
    computedRoot: rootEl.querySelector('#computed-root-value'),
    expectedRoot: rootEl.querySelector('#expected-root-value'),
    proofList: rootEl.querySelector('#audit-path-list')
  };

  let state = {
    records: [],
    snapshot: null,
    selectedIndex: 0,
    activeProof: [],
    tamperedPayload: null
  };

  function parseDataset() {
    return els.datasetInput.value
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean);
  }

  function computePathHighlightSets(snapshot, selectedIndex, proof) {
    const activeNodes = new Set();
    const siblingNodes = new Set();

    if (!snapshot || snapshot.depth === 0) {
      return { activeNodes, siblingNodes };
    }

    let idx = selectedIndex;
    for (let lvl = 0; lvl < snapshot.depth; lvl++) {
      activeNodes.add(`${lvl}:${idx}`);
      idx = Math.floor(idx / 2);
    }

    for (const step of proof) {
      siblingNodes.add(`${step.level}:${step.index}`);
    }

    return { activeNodes, siblingNodes };
  }

  function renderTreeBranch(levelIdx, nodeIdx, snapshot, highlights, isTampered) {
    const node = snapshot.levels[levelIdx][nodeIdx];
    const wrapper = document.createElement('div');
    wrapper.className = 'tree-branch';

    const card = document.createElement(levelIdx === 0 ? 'button' : 'div');
    if (levelIdx === 0) {
      card.type = 'button';
      card.dataset.leafIndex = String(nodeIdx);
    }

    const key = `${levelIdx}:${nodeIdx}`;
    const isSelectedLeaf = levelIdx === 0 && nodeIdx === state.selectedIndex;
    const isOnActivePath = highlights.activeNodes.has(key);
    const isSibling = highlights.siblingNodes.has(key);

    card.className = 'tree-node';
    if (levelIdx === snapshot.depth - 1) card.classList.add('is-root');
    if (levelIdx === 0) card.classList.add('is-leaf');
    if (isSelectedLeaf) card.classList.add('is-selected');
    if (isOnActivePath) card.classList.add(isTampered ? 'is-tampered-node' : 'is-verified-node');
    else if (isSibling) card.classList.add('is-proof-sibling');

    card.title = `${node.label ? `${node.label}\n` : ''}SHA-256: ${node.hash}`;

    const badge = document.createElement('span');
    badge.className = 'node-badge';
    badge.textContent = levelIdx === snapshot.depth - 1
      ? 'ROOT'
      : levelIdx === 0
        ? `L0 · #${nodeIdx}`
        : `L${levelIdx} · #${nodeIdx}`;

    const hashEl = document.createElement('code');
    hashEl.className = 'node-hash';
    hashEl.textContent = shortHash(node.hash);

    card.append(badge, hashEl);

    if (levelIdx === 0 && node.label) {
      const labelEl = document.createElement('span');
      labelEl.className = 'node-label';
      labelEl.textContent = node.label.split('|')[0].trim();
      card.append(labelEl);
    }

    wrapper.append(card);

    if (levelIdx > 0 && node.leftChildIndex !== null) {
      const childrenRow = document.createElement('div');
      childrenRow.className = 'tree-children';

      const leftBranch = renderTreeBranch(levelIdx - 1, node.leftChildIndex, snapshot, highlights, isTampered);
      childrenRow.append(leftBranch);

      if (node.duplicatedRight) {
        const dupWrap = document.createElement('div');
        dupWrap.className = 'tree-branch is-duplicate-branch';
        const dupNode = document.createElement('div');
        dupNode.className = 'tree-node is-duplicate';
        const dupBadge = document.createElement('span');
        dupBadge.className = 'node-badge';
        dupBadge.textContent = `DUP #${node.rightChildIndex}`;
        const dupHash = document.createElement('code');
        dupHash.className = 'node-hash';
        dupHash.textContent = shortHash(snapshot.levels[levelIdx - 1][node.rightChildIndex].hash);
        dupNode.append(dupBadge, dupHash);
        dupNode.title = `Balanced binary tree padding duplicate of L${levelIdx - 1} #${node.rightChildIndex}`;
        dupWrap.append(dupNode);
        childrenRow.append(dupWrap);
      } else {
        const rightBranch = renderTreeBranch(levelIdx - 1, node.rightChildIndex, snapshot, highlights, isTampered);
        childrenRow.append(rightBranch);
      }

      wrapper.append(childrenRow);
    }

    return wrapper;
  }

  function renderUI() {
    const { records, snapshot, selectedIndex, activeProof, tamperedPayload } = state;
    const isEmpty = !snapshot || snapshot.leafCount === 0;

    els.leafCount.textContent = String(records.length);
    els.treeDepth.textContent = isEmpty ? '0' : String(snapshot.depth);
    els.buildLatency.textContent = snapshot ? `${snapshot.buildTimeMs.toFixed(3)} ms` : '0.000 ms';
    els.rootHash.textContent = snapshot?.root ?? 'No dataset loaded';

    els.leafSelect.innerHTML = '';
    records.forEach((rec, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = `#${idx} — ${rec}`;
      if (idx === selectedIndex) opt.selected = true;
      els.leafSelect.append(opt);
    });
    els.leafSelect.disabled = isEmpty;
    els.tamperBtn.disabled = isEmpty;
    els.restoreBtn.disabled = isEmpty || tamperedPayload === null;

    if (isEmpty) {
      els.rootPill.dataset.status = 'idle';
      els.rootPill.textContent = 'EMPTY TREE';
      els.treeCanvas.innerHTML = '<p class="empty-tree-msg">Enter at least one record in the dataset container to construct the Merkle tree.</p>';
      els.leafPayloadInput.value = '';
      els.verifyCard.dataset.status = 'idle';
      els.verifyBadge.textContent = 'AWAITING TREE';
      els.verifyMessage.textContent = 'Build a tree to compute inclusion proofs.';
      els.verifyLatency.textContent = '—';
      els.computedRoot.textContent = '—';
      els.expectedRoot.textContent = '—';
      els.proofList.innerHTML = '';
      return;
    }

    const candidateLeaf = tamperedPayload !== null ? tamperedPayload : records[selectedIndex];
    els.leafPayloadInput.value = candidateLeaf;

    const result = engine.verifyProofDetailed(candidateLeaf, activeProof, snapshot.root);
    const statusKey = result.valid ? 'verified' : 'tampered';

    els.rootPill.dataset.status = statusKey;
    els.rootPill.textContent = result.valid ? 'ROOT INTEGRITY VERIFIED' : 'TAMPER DETECTED';

    els.verifyCard.dataset.status = statusKey;
    els.verifyBadge.textContent = result.valid ? 'PROOF VALID' : 'PROOF FAILED';
    els.verifyMessage.textContent = result.valid
      ? `Leaf #${selectedIndex} matches the committed Merkle root via ${activeProof.length} audit hash step${activeProof.length === 1 ? '' : 's'}.`
      : `Hash mismatch: modified leaf #${selectedIndex} produces a divergent root hash!`;

    els.verifyLatency.textContent = `${result.durationMs.toFixed(4)} ms`;
    els.computedRoot.textContent = result.computedRoot ?? '—';
    els.expectedRoot.textContent = result.expectedRoot ?? '—';

    els.proofList.innerHTML = '';
    if (activeProof.length === 0) {
      const li = document.createElement('li');
      li.className = 'proof-step';
      li.textContent = 'Single-leaf tree: leaf hash equals root hash (0 sibling hashes required).';
      els.proofList.append(li);
    } else {
      result.steps.forEach(step => {
        const li = document.createElement('li');
        li.className = 'proof-step';

        const meta = document.createElement('span');
        meta.className = 'step-meta';
        meta.append(`Step ${step.step} · L${step.level} · Sibling `);
        const posEl = document.createElement('strong');
        posEl.textContent = step.position.toUpperCase();
        meta.append(posEl);

        const hashEl = document.createElement('code');
        hashEl.className = 'step-hash';
        hashEl.title = step.siblingHash;
        hashEl.textContent = step.siblingHash;

        li.append(meta, hashEl);
        els.proofList.append(li);
      });
    }

    const highlights = computePathHighlightSets(snapshot, selectedIndex, activeProof);
    els.treeCanvas.innerHTML = '';
    const treeRootDom = renderTreeBranch(snapshot.depth - 1, 0, snapshot, highlights, !result.valid);
    els.treeCanvas.append(treeRootDom);
  }

  function rebuildFromInput(preserveIndex = false) {
    const records = parseDataset();
    const snapshot = engine.buildTree(records);
    const nextIndex = preserveIndex && state.selectedIndex < records.length ? state.selectedIndex : 0;

    state = {
      records,
      snapshot,
      selectedIndex: nextIndex,
      activeProof: records.length > 0 ? engine.generateProof(nextIndex) : [],
      tamperedPayload: null
    };
    renderUI();
  }

  function selectLeaf(index) {
    if (!state.snapshot || index < 0 || index >= state.records.length) return;
    state.selectedIndex = index;
    state.activeProof = engine.generateProof(index);
    state.tamperedPayload = null;
    renderUI();
  }

  els.buildBtn.addEventListener('click', () => rebuildFromInput(true));

  els.presetBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const preset = PRESET_DATASETS[btn.dataset.preset];
      if (!preset) return;
      els.datasetInput.value = preset.join('\n');
      rebuildFromInput(false);
    });
  });

  els.leafSelect.addEventListener('change', event => {
    selectLeaf(Number(event.target.value));
  });

  els.treeCanvas.addEventListener('click', event => {
    const leafBtn = event.target.closest('[data-leaf-index]');
    if (!leafBtn) return;
    selectLeaf(Number(leafBtn.dataset.leafIndex));
  });

  els.tamperBtn.addEventListener('click', () => {
    if (!state.records.length) return;
    const original = state.records[state.selectedIndex];
    state.tamperedPayload = `${original} [TAMPERED-${Math.floor(100 + Math.random() * 900)}]`;
    renderUI();
  });

  els.restoreBtn.addEventListener('click', () => {
    state.tamperedPayload = null;
    renderUI();
  });

  els.datasetInput.value = PRESET_DATASETS.passes.join('\n');
  rebuildFromInput(false);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountMerkleVerifier, { once: true });
  } else {
    mountMerkleVerifier();
  }
}
