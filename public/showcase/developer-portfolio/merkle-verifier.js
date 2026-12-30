const encoder = new TextEncoder();
const HEX_256 = /^[0-9a-f]{64}$/i;

const toHex = (bytes) => [...new Uint8Array(bytes)]
  .map((byte) => byte.toString(16).padStart(2, '0')).join('');

const fromHex = (hex) => {
  if (typeof hex !== 'string' || !HEX_256.test(hex)) throw new TypeError('Expected a 32-byte SHA-256 hex digest.');
  return Uint8Array.from(hex.match(/../g), (pair) => Number.parseInt(pair, 16));
};

const concatenate = (...parts) => {
  const result = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  parts.forEach((part) => {
    result.set(part, offset);
    offset += part.length;
  });
  return result;
};

const freezeLevels = (levels) => Object.freeze(levels.map((level) => Object.freeze([...level])));

/** SHA-256 Merkle tree using distinct prefixes for leaf and parent hashes. */
export class DeveloperPortfolioMerkleEngine {
  #levels = [];

  #leafCount = 0;

  #canonicalLeaf(leaf) {
    if (typeof leaf === 'string') return leaf;
    let serialized;
    try {
      serialized = JSON.stringify(leaf);
    } catch (error) {
      throw new TypeError(`Merkle leaves must be JSON serializable: ${error.message}`);
    }
    if (serialized === undefined) throw new TypeError('Merkle leaves must be JSON values.');
    return serialized;
  }

  async #sha256(bytes) {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) throw new Error('Web Crypto SHA-256 is unavailable in this environment.');
    return toHex(await subtle.digest('SHA-256', bytes));
  }

  async #hashLeaf(leaf) {
    return this.#sha256(concatenate(Uint8Array.of(0), encoder.encode(this.#canonicalLeaf(leaf))));
  }

  async #hashParent(leftHash, rightHash) {
    return this.#sha256(concatenate(Uint8Array.of(1), fromHex(leftHash), fromHex(rightHash)));
  }

  async buildTree(dataArray) {
    if (!Array.isArray(dataArray)) throw new TypeError('buildTree expects an array of leaf values.');
    let level = await Promise.all(dataArray.map((leaf) => this.#hashLeaf(leaf)));
    const levels = level.length ? [[...level]] : [];
    while (level.length > 1) {
      const parentLevel = [];
      for (let index = 0; index < level.length; index += 2) {
        const left = level[index];
        const right = level[index + 1] ?? left;
        parentLevel.push(await this.#hashParent(left, right));
      }
      levels.push(parentLevel);
      level = parentLevel;
    }
    this.#levels = levels;
    this.#leafCount = dataArray.length;
    return this.getRootHash();
  }

  getRootHash() {
    return this.#levels.at(-1)?.[0] ?? null;
  }

  getLeafCount() {
    return this.#leafCount;
  }

  getLevels() {
    return freezeLevels(this.#levels);
  }

  generateProof(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.#leafCount) {
      throw new RangeError(`Leaf index must be between 0 and ${this.#leafCount - 1}.`);
    }
    const steps = [];
    let position = index;
    for (let levelIndex = 0; levelIndex < this.#levels.length - 1; levelIndex += 1) {
      const level = this.#levels[levelIndex];
      const siblingIndex = position % 2 === 1 ? position - 1 : Math.min(position + 1, level.length - 1);
      steps.push(Object.freeze({
        hash: level[siblingIndex],
        position: position % 2 === 1 ? 'left' : 'right',
      }));
      position = Math.floor(position / 2);
    }
    return Object.freeze({ index, leafHash: this.#levels[0][index], steps: Object.freeze(steps) });
  }

  async verifyProof(leaf, proof, root) {
    try {
      const steps = Array.isArray(proof) ? proof : proof?.steps;
      if (!Array.isArray(steps) || !HEX_256.test(root ?? '')) return false;
      let hash = await this.#hashLeaf(leaf);
      if (!Array.isArray(proof) && proof.leafHash && proof.leafHash.toLowerCase() !== hash) return false;
      for (const step of steps) {
        if (!step || !['left', 'right'].includes(step.position)) return false;
        hash = step.position === 'left'
          ? await this.#hashParent(step.hash, hash)
          : await this.#hashParent(hash, step.hash);
      }
      return hash === root.toLowerCase();
    } catch {
      return false;
    }
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const engine = new DeveloperPortfolioMerkleEngine();
  let dataset = [
    'API reference: pagination cursor',
    'Quickstart: create an access token',
    'Guide: rotate application secrets',
    'SDK: retry and backoff policy',
    'Changelog: version 2.4.1',
    'Runbook: recover a webhook delivery',
    'Tutorial: publish your first integration',
  ];
  let selectedIndex = 2;
  let proof = null;
  let tampered = false;
  let savedLeaf = '';
  let tamperedIndex = -1;

  const shortHash = (hash) => hash ? `${hash.slice(0, 8)}…${hash.slice(-7)}` : '—';

  const renderTree = () => {
    const levels = engine.getLevels();
    const root = $('tree-visualizer');
    root.replaceChildren();
    if (!levels.length) {
      const empty = document.createElement('p');
      empty.className = 'tree-empty';
      empty.textContent = 'Add data leaves to build a tree.';
      root.append(empty);
      return;
    }
    const buildNode = (levelIndex, index) => {
      const node = document.createElement('div');
      node.className = `tree-node${levelIndex === levels.length - 1 ? ' root-node' : ''}${levelIndex === 0 && index === selectedIndex ? ' selected-leaf' : ''}`;
      const box = document.createElement('button');
      box.className = 'hash-node';
      box.type = 'button';
      box.title = levels[levelIndex][index];
      box.dataset.hash = levels[levelIndex][index];
      box.dataset.level = String(levelIndex);
      box.dataset.index = String(index);
      box.innerHTML = `<span class="node-kind">${levelIndex === 0 ? `LEAF ${String(index).padStart(2, '0')}` : levelIndex === levels.length - 1 ? 'ROOT' : `LEVEL ${levelIndex}`}</span><code>${shortHash(levels[levelIndex][index])}</code>`;
      if (levelIndex === 0) {
        box.addEventListener('click', () => {
          selectedIndex = index;
          $('leaf-select').value = String(index);
          renderTree();
          void renderProof();
        });
      } else box.disabled = true;
      node.append(box);
      if (levelIndex > 0) {
        const children = document.createElement('div');
        children.className = 'tree-children';
        const childLevel = levels[levelIndex - 1];
        const leftIndex = index * 2;
        const rightIndex = Math.min(leftIndex + 1, childLevel.length - 1);
        children.append(buildNode(levelIndex - 1, leftIndex));
        if (rightIndex !== leftIndex) children.append(buildNode(levelIndex - 1, rightIndex));
        else {
          const duplicate = document.createElement('div');
          duplicate.className = 'tree-duplicate';
          duplicate.textContent = 'odd leaf duplicated';
          children.append(duplicate);
        }
        node.append(children);
      }
      return node;
    };
    root.append(buildNode(levels.length - 1, 0));
    $('root-hash').textContent = engine.getRootHash() ?? 'No root';
    $('tree-depth').textContent = String(levels.length);
  };

  const renderDataset = () => {
    $('dataset-count').textContent = `${dataset.length} leaves`;
    $('dataset-list').replaceChildren(...dataset.map((leaf, index) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `dataset-row${index === selectedIndex ? ' active' : ''}`;
      row.innerHTML = `<span class="leaf-index">${String(index).padStart(2, '0')}</span><span class="leaf-text"></span><span class="leaf-arrow">↗</span>`;
      row.querySelector('.leaf-text').textContent = leaf;
      row.addEventListener('click', () => {
        selectedIndex = index;
        $('leaf-select').value = String(index);
        renderDataset();
        renderTree();
        void renderProof();
      });
      return row;
    }));
    $('leaf-select').replaceChildren(...dataset.map((leaf, index) => {
      const option = document.createElement('option');
      option.value = String(index);
      option.textContent = `${String(index).padStart(2, '0')} · ${leaf}`;
      return option;
    }));
    $('leaf-select').value = String(Math.min(selectedIndex, dataset.length - 1));
  };

  const renderProof = async () => {
    if (!dataset.length) return;
    proof = engine.generateProof(selectedIndex);
    $('proof-path').replaceChildren(...proof.steps.map((step, index) => {
      const row = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = `Step ${index + 1} · sibling on ${step.position}`;
      const hash = document.createElement('code');
      hash.textContent = shortHash(step.hash);
      row.append(label, hash);
      return row;
    }));
    const verified = await engine.verifyProof(dataset[selectedIndex], proof, engine.getRootHash());
    $('proof-status').className = `proof-status ${verified ? 'verified' : 'tampered'}`;
    $('proof-status-icon').textContent = verified ? '✓' : '!';
    $('proof-status-title').textContent = verified ? 'Proof verified' : 'Proof rejected';
    $('proof-status-copy').textContent = verified
      ? 'This leaf is included in the current tree root.'
      : 'The selected leaf does not match its committed hash path.';
    $('tamper-leaf').textContent = tampered ? 'Restore selected leaf' : 'Simulate tampering';
    renderDataset();
  };

  const rebuild = async () => {
    if (tampered) {
      dataset[tamperedIndex] = savedLeaf;
      tampered = false;
      tamperedIndex = -1;
    }
    await engine.buildTree(dataset);
    renderDataset();
    renderTree();
    await renderProof();
  };

  $('add-leaf-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = $('new-leaf').value.trim();
    if (!value) return;
    dataset = [...dataset, value];
    selectedIndex = dataset.length - 1;
    $('new-leaf').value = '';
    await rebuild();
  });
  $('leaf-select').addEventListener('change', async (event) => {
    if (tampered) {
      dataset[tamperedIndex] = savedLeaf;
      tampered = false;
      tamperedIndex = -1;
    }
    selectedIndex = Number(event.target.value);
    renderDataset();
    renderTree();
    await renderProof();
  });
  $('tamper-leaf').addEventListener('click', async () => {
    if (tampered) {
      dataset[tamperedIndex] = savedLeaf;
      tampered = false;
      tamperedIndex = -1;
    } else {
      savedLeaf = dataset[selectedIndex];
      tamperedIndex = selectedIndex;
      dataset[selectedIndex] = `${savedLeaf} · modified`;
      tampered = true;
    }
    await renderProof();
  });
  $('rebuild-tree').addEventListener('click', () => { void rebuild(); });

  void rebuild();
}
