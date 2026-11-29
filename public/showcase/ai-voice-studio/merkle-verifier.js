/**
 * AiVoiceStudioMerkleEngine - Cryptographic Merkle tree data integrity &
 * proof verification engine for AI Voice Studio.
 * Calculates SHA-256 leaf hashes, builds balanced binary hash trees,
 * generates cryptographic audit paths, and verifies inclusion proofs.
 */
import { createHash } from 'crypto';

/**
 * Normalize an odd number of nodes at a level by duplicating the last node.
 * @param {Array<string>} nodes - Array of hex hash strings at a given level
 * @returns {Array<string>} - Padded array with even count
 */
function padOddLevel(nodes) {
  if (nodes.length % 2 === 1) {
    nodes = [...nodes, nodes[nodes.length - 1]];
  }
  return nodes;
}

/**
 * Compute SHA-256 hash of a string or Buffer, returning lowercase hex.
 * @param {string|Buffer} data
 * @returns {string} - 64-character lowercase hex hash
 */
function sha256Hex(data) {
  if (typeof data === 'string') {
    data = Buffer.from(data, 'utf8');
  }
  return createHash('sha256').update(data).digest('hex');
}

/**
 * Build a balanced binary Merkle tree from an array of data.
 * Each leaf is SHA-256(hash of data item).
 * If odd nodes at a level, the last node is duplicated.
 * @param {Array<string|Buffer|Uint8Array>} dataArray
 * @returns {Object} - { rootHash, levels }
 */
export function buildTree(dataArray) {
  if (!Array.isArray(dataArray) || dataArray.length === 0) {
    return { rootHash: '', levels: [] };
  }

  // Compute leaf hashes
  const leaves = dataArray.map((item) => sha256Hex(item));

  // Pad level 0 if odd number of leaves (duplicate last node for balanced tree)
  const level0 = padOddLevel(leaves.map((h) => h));

  // Build levels: each level is an array of hex hash strings
  const levels = [level0];

  let currentLevel = level0;

  while (currentLevel.length > 1) {
    currentLevel = padOddLevel(currentLevel);
    const nextLevel = [];

    for (let i = 0; i < currentLevel.length; i += 2) {
      const combined = currentLevel[i] + currentLevel[i + 1];
      nextLevel.push(sha256Hex(combined));
    }

    levels.push(nextLevel);
    currentLevel = nextLevel;
  }

  const rootHash = currentLevel.length > 0 ? currentLevel[0] : '';

  return { rootHash, levels };
}

/**
 * Generate a cryptographic audit path (proof) for a leaf at the given index.
 * The proof consists of sibling hashes along the path from leaf to root.
 * @param {number} index - Position of the leaf in the data array
 * @param {Object} tree - Tree object from buildTree()
 * @returns {Array<string>} - Sibling hashes forming the proof path
 */
export function generateProof(index, tree) {
  if (!tree || tree.levels.length === 0 || tree.levels[0].length === 0) {
    return [];
  }

  const proof = [];
  let currentIndex = index;
  const levels = tree.levels;

  for (let level = 0; level < levels.length - 1; level++) {
    const levelNodes = levels[level];
    // Duplicate last node if odd
    const adjusted = padOddLevel([...levelNodes]);

    const siblingIndex = currentIndex % 2 === 0 ? currentIndex + 1 : currentIndex - 1;

    if (siblingIndex >= 0 && siblingIndex < adjusted.length) {
      proof.push(adjusted[siblingIndex]);
    }

    // Move up: parent of currentIndex is floor(currentIndex / 2)
    currentIndex = Math.floor(currentIndex / 2);
  }

  return proof;
}

/**
 * Verify an inclusion proof: hash the leaf with proof siblings in order,
 * and compare the computed hash to the root hash.
 * @param {string|Buffer|Uint8Array} leaf - The original leaf data
 * @param {Array<string>} proof - Proof siblings from generateProof()
 * @param {string} rootHash - The expected root hash from getRootHash()
 * @returns {boolean} - True if the proof is valid (leaf included in tree)
 */
export function verifyProof(leaf, proof, rootHash, index = 0) {
  let currentHash = sha256Hex(leaf);
  let currentIndex = index; // Start at the leaf's position in the tree

  for (let level = 0; level < proof.length; level++) {
    const sibling = proof[level];

    // Determine position: if currentIndex is even, current is left child;
    // if odd, current is right child.
    // The sibling position relative to current depends on our index parity.
    if (currentIndex % 2 === 0) {
      // Current is left child, sibling is right child
      const combined = currentHash + sibling;
      currentHash = sha256Hex(combined);
    } else {
      // Current is right child, sibling is left child
      const combined = sibling + currentHash;
      currentHash = sha256Hex(combined);
    }

    // Move to parent level: parent index is floor(currentIndex / 2)
    currentIndex = Math.floor(currentIndex / 2);
  }

  return currentHash === rootHash;
}

/**
 * Get the root hash from a Merkle tree.
 * @param {Object} tree - Tree object from buildTree()
 * @returns {string} - Root hash hex string
 */
export function getRootHash(tree) {
  return tree ? tree.rootHash : '';
}

// UI initialization when DOM is available
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    // Initialize the merkle verifier UI
    const verifier = new AiVoiceStudioMerkleVerifier();
    verifier.init();
  });
}

/**
 * AiVoiceStudioMerkleVerifier - UI component for the Merkle tree engine.
 */
export class AiVoiceStudioMerkleVerifier {
  constructor() {
    this.tree = null;
    this.currentData = [];
  }

  init() {
    this.setupEventListeners();
    this.render();
  }

  setupEventListeners() {
    const tamperBtn = document.getElementById('tamperSimBtn');
    if (tamperBtn) {
      tamperBtn.addEventListener('click', () => this.simulateTamper());
    }

    const verifyBtn = document.getElementById('verifyProofBtn');
    if (verifyBtn) {
      verifyBtn.addEventListener('click', () => this.verifyCurrentProof());
    }

    const generateBtn = document.getElementById('generateProofBtn');
    if (generateBtn) {
      generateBtn.addEventListener('click', () => this.generateCurrentProof());
    }
  }

  render() {
    const container = document.getElementById('merkleContainer');
    if (!container) return;

    container.innerHTML = this.getHtmlTemplate();

    this.setupEventListeners();
  }

  getHtmlTemplate() {
    return `
      <div class="merkle-root">
        <header class="merkle-header">
          <h1>🌐 Ai Voice Studio Merkle Verifier</h1>
          <p>Data integrity & cryptographic proof verification</p>
        </header>

        <section class="dataset-input">
          <h2>Dataset Input</h2>
          <div class="input-controls">
            <textarea
              id="dataTextarea"
              class="data-textarea"
              placeholder="Enter data items, one per line..."
              rows="4"
              disabled>
</textarea>
            <div class="input-actions">
              <button type="button" id="loadSampleBtn" class="btn-load-sample">Load Sample Data</button>
              <button type="button" id="parseDataBtn" class="btn-primary">Build Tree</button>
            </div>
          </div>
        </section>

        <section class="tree-visualizer" id="treeVisualizer">
          <h2>Merkle Tree Visualizer</h2>
          <div class="tree-status">
            <span class="depth-label">Tree Depth: <span id="treeDepth">0</span></span>
            <span class="root-status">
              Root Hash: <span id="rootHashDisplay" class="root-hash">—</span>
            </span>
          </div>
          <div id="treeCanvas" class="tree-canvas">No tree built yet</div>
        </section>

        <section class="proof-verification">
          <h2>Proof Verification</h2>
          <div class="proof-controls">
            <label for="proofIndex" class="index-label">Leaf Index:</label>
            <input
              type="number"
              id="proofIndex"
              class="proof-index"
              min="0"
              step="1"
              disabled>
            <button type="button" id="generateProofBtn" class="btn-primary">Generate Proof</button>
            <button type="button" id="verifyProofBtn" class="btn-audit">Verify Proof</button>
          </div>
          <div id="proofResult" class="proof-result">
            <p id="proofStatus" class="proof-status"></p>
            <p id="proofDetails" class="proof-details"></p>
          </div>
        </section>

        <section class="tamper-simulation">
          <h2>Tamper Simulation</h2>
          <p>Toggle a leaf data item to simulate tampering and see proof verification fail.</p>
          <button type="button" id="tamperSimBtn" class="btn-audit">🔴 Simulate Tamper</button>
        </section>
      </div>
    `;
  }

  updateTree(tree) {
    this.tree = tree;
    this.currentData = tree.levels?.[0] ? [] : [];

    const depthEl = document.getElementById('treeDepth');
    const rootEl = document.getElementById('rootHashDisplay');

    if (depthEl && rootEl && tree) {
      depthEl.textContent = tree.levels ? tree.levels.length - 1 : 0;
      rootEl.textContent = tree.rootHash || '—';
    }
  }

  updateProofResult(valid, details = '') {
    const statusEl = document.getElementById('proofStatus');
    const detailsEl = document.getElementById('proofDetails');

    if (statusEl && detailsEl) {
      if (valid) {
        statusEl.textContent = '✅ Proof verified: leaf is included in the Merkle tree';
        statusEl.className = 'proof-status valid';
        statusEl.style.color = '#10b981';
      } else {
        statusEl.textContent = '❌ Proof verification failed: leaf is NOT included (tamper detected)';
        statusEl.className = 'proof-status invalid';
        statusEl.style.color = '#ef4444';
      }
      detailsEl.textContent = details;
    }
  }

  simulateTamper() {
    if (!this.tree || this.tree.levels.length <= 1) {
      alert('Build a tree first before simulating tamper.');
      return;
    }

    // Pick a random leaf index and modify its data conceptually
    const leafIndex = 0; // First leaf
    const proof = generateProof(leafIndex, this.tree);

    // To simulate tamper, we verify the proof with a modified leaf
    // by changing the last character of the leaf data
    const leafDataEl = document.getElementById('dataTextarea');
    if (leafDataEl && leafDataEl.value) {
      const lines = leafDataEl.value.split('\n');
      if (lines.length > 0) {
        // Modify first data item
        const modified = lines[0] + ' (TAMPERED)';
        lines[0] = modified;

        const modifiedHash = sha256Hex(lines[0]);
        const currentHash = proof.length > 0 ? proof[proof.length - 1] : this.tree.rootHash;

        // Verify with modified leaf
        const isValid = verifyProof(modified, proof, this.tree.rootHash);
        this.updateProofResult(!isValid, `Modified leaf data hash: ${modifiedHash.substring(0, 16)}...`);

        // Rebuild tree with modified data for comparison
        const newTree = buildTree(lines);
        this.updateTree(newTree);

        // Show verification result
        const verifyBtn = document.getElementById('verifyProofBtn');
        if (verifyBtn) {
          verifyBtn.click();
        }
      }
    }
  }

  verifyCurrentProof() {
    const indexEl = document.getElementById('proofIndex');
    const dataEl = document.getElementById('dataTextarea');

    if (!this.tree) {
      this.updateProofResult(false, 'No tree built. Click "Build Tree" first.');
      return;
    }

    const index = parseInt(indexEl?.value || '0', 10);
    if (isNaN(index) || index < 0) {
      this.updateProofResult(false, 'Invalid index.');
      return;
    }

    if (index >= this.tree.levels[0].length) {
      this.updateProofResult(false, `Index ${index} out of range (max ${this.tree.levels[0].length - 1}).`);
      return;
    }

    const proof = generateProof(index, this.tree);

    // Get the original leaf data
    const lines = (dataEl ? dataEl.value : '').split('\n');
    const leafData = lines[index] || '';

    // Verify the proof
    const isValid = verifyProof(leafData, proof, this.tree.rootHash);

    const details = `Leaf data: "${leafData.substring(0 || '', 40)}${leafData.length > 40 ? '...' : ''}"
Proof siblings: ${proof.length}
Computed hash: ${isValid ? 'matches root' : 'does NOT match root'}
Root hash: ${this.tree.rootHash.substring(0, 16)}...`;

    this.updateProofResult(isValid, details);
  }

  generateCurrentProof() {
    const indexEl = document.getElementById('proofIndex');
    if (!this.tree) {
      alert('No tree built. Click "Build Tree" first.');
      return;
    }

    const index = parseInt(indexEl?.value || '0', 10);
    if (isNaN(index) || index < 0) {
      alert('Invalid index.');
      return;
    }

    if (index >= this.tree.levels[0].length) {
      alert(`Index ${index} out of range (max ${this.tree.levels[0].length - 1}).`);
      return;
    }

    const proof = generateProof(index, this.tree);

    const leafDataEl = document.getElementById('dataTextarea');
    const lines = leafDataEl ? leafDataEl.value.split('\n') : [];
    const leafData = lines[index] || '';

    const proofDetails = `Proof for leaf at index ${index}:
Leaf data: "${leafData}"
Root hash: ${this.tree.rootHash.substring(0, 16)}...
Proof siblings (${proof.length}):
${proof.map((s, i) => `${i + 1}. ${s.substring(0, 16)}...`).join('\n')}`;

    const proofResult = document.getElementById('proofResult');
    if (proofResult) {
      proofResult.innerHTML = `
        <p class="proof-status" style="color: #38bdf8;">📜 Proof generated successfully</p>
        <pre class="proof-details" style="background: var(--audit-card); padding: 12px; border-radius: 6; margin-top: 8; font-size: 0.85rem;">${proofDetails}</pre>
      `;
    }
  }
}