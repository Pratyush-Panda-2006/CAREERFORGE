const encoder = new TextEncoder();
const SHA256_HEX = /^[0-9a-f]{64}$/i;

const hex = (buffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
const digestBytes = (value) => {
  if (typeof value !== 'string' || !SHA256_HEX.test(value)) throw new TypeError('Expected a SHA-256 hex digest.');
  return Uint8Array.from(value.match(/../g), (part) => Number.parseInt(part, 16));
};
const concat = (...parts) => {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  parts.forEach((part) => { output.set(part, offset); offset += part.length; });
  return output;
};

/** SHA-256 Merkle tree with domain-separated leaf and branch hashes. */
export class FestivalHubMerkleEngine {
  #levels = [];

  #leafCount = 0;

  #serialize(leaf) {
    if (typeof leaf === 'string') return leaf;
    let text;
    try { text = JSON.stringify(leaf); } catch (error) {
      throw new TypeError(`Merkle leaf must be JSON serializable: ${error.message}`);
    }
    if (text === undefined) throw new TypeError('Merkle leaf must be a JSON value.');
    return text;
  }

  async #sha(bytes) {
    if (!globalThis.crypto?.subtle) throw new Error('Web Crypto SHA-256 is unavailable.');
    return hex(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  }

  async #leafHash(leaf) {
    return this.#sha(concat(Uint8Array.of(0), encoder.encode(this.#serialize(leaf))));
  }

  async #branchHash(left, right) {
    return this.#sha(concat(Uint8Array.of(1), digestBytes(left), digestBytes(right)));
  }

  async buildTree(dataArray) {
    if (!Array.isArray(dataArray)) throw new TypeError('buildTree expects an array.');
    let current = await Promise.all(dataArray.map((leaf) => this.#leafHash(leaf)));
    const levels = current.length ? [[...current]] : [];
    while (current.length > 1) {
      const next = [];
      for (let index = 0; index < current.length; index += 2) {
        next.push(await this.#branchHash(current[index], current[index + 1] ?? current[index]));
      }
      levels.push(next);
      current = next;
    }
    this.#levels = levels;
    this.#leafCount = dataArray.length;
    return this.getRootHash();
  }

  getRootHash() { return this.#levels.at(-1)?.[0] ?? null; }

  getLeafCount() { return this.#leafCount; }

  getLevels() { return Object.freeze(this.#levels.map((level) => Object.freeze([...level]))); }

  generateProof(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.#leafCount) {
      throw new RangeError(`Leaf index must be between 0 and ${this.#leafCount - 1}.`);
    }
    const steps = [];
    let cursor = index;
    for (let level = 0; level < this.#levels.length - 1; level += 1) {
      const hashes = this.#levels[level];
      const sibling = cursor % 2 ? cursor - 1 : Math.min(cursor + 1, hashes.length - 1);
      steps.push(Object.freeze({ hash: hashes[sibling], position: cursor % 2 ? 'left' : 'right' }));
      cursor = Math.floor(cursor / 2);
    }
    return Object.freeze({ index, leafHash: this.#levels[0][index], steps: Object.freeze(steps) });
  }

  async verifyProof(leaf, proof, root) {
    try {
      const steps = Array.isArray(proof) ? proof : proof?.steps;
      if (!Array.isArray(steps) || !SHA256_HEX.test(root ?? '')) return false;
      let computed = await this.#leafHash(leaf);
      if (!Array.isArray(proof) && proof.leafHash && proof.leafHash.toLowerCase() !== computed) return false;
      for (const step of steps) {
        if (!step || !['left', 'right'].includes(step.position)) return false;
        computed = step.position === 'left'
          ? await this.#branchHash(step.hash, computed)
          : await this.#branchHash(computed, step.hash);
      }
      return computed === root.toLowerCase();
    } catch {
      return false;
    }
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const engine = new FestivalHubMerkleEngine();
  let records = [
    'Gate A · doors open at 17:30', 'Main stage · soundcheck complete',
    'Food court · vendor map rev 3', 'Wristband desk · north entrance',
    'Artist lounge · access list verified', 'Shuttle route · last return 23:45',
    'First aid · team schedule posted',
  ];
  let chosen = 2;
  let changed = false;
  let original = '';
  let changedIndex = -1;
  const shortHash = (value) => value ? `${value.slice(0, 9)}…${value.slice(-7)}` : '—';

  const renderTree = () => {
    const levels = engine.getLevels();
    const mount = $('tree');
    mount.replaceChildren();
    if (!levels.length) { mount.textContent = 'No dataset records'; return; }
    const makeNode = (level, position) => {
      const node = document.createElement('div');
      node.className = `tree-node${level === levels.length - 1 ? ' root' : ''}${level === 0 && position === chosen ? ' chosen' : ''}`;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'hash-node';
      button.title = levels[level][position];
      button.innerHTML = `<small>${level === 0 ? `LEAF ${String(position + 1).padStart(2, '0')}` : level === levels.length - 1 ? 'ROOT' : `LEVEL ${level}`}</small><code>${shortHash(levels[level][position])}</code>`;
      if (level === 0) button.addEventListener('click', () => choose(position));
      else button.disabled = true;
      node.append(button);
      if (level > 0) {
        const children = document.createElement('div');
        children.className = 'tree-children';
        const childHashes = levels[level - 1];
        const left = position * 2;
        const right = Math.min(left + 1, childHashes.length - 1);
        children.append(makeNode(level - 1, left));
        if (right !== left) children.append(makeNode(level - 1, right));
        else {
          const duplicate = document.createElement('span');
          duplicate.className = 'duplicate-note';
          duplicate.textContent = 'odd node paired with itself';
          children.append(duplicate);
        }
        node.append(children);
      }
      return node;
    };
    mount.append(makeNode(levels.length - 1, 0));
    $('root-hash').textContent = engine.getRootHash() ?? '—';
    $('leaf-count').textContent = `${records.length} records`;
    $('tree-depth').textContent = String(levels.length);
  };

  const renderRecords = () => {
    $('records').replaceChildren(...records.map((record, position) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `record-row${position === chosen ? ' selected' : ''}`;
      button.innerHTML = `<span class="record-number">${String(position + 1).padStart(2, '0')}</span><span class="record-copy"></span><span class="record-mark">↗</span>`;
      button.querySelector('.record-copy').textContent = record;
      button.addEventListener('click', () => choose(position));
      return button;
    }));
    $('record-select').replaceChildren(...records.map((record, position) => {
      const option = document.createElement('option');
      option.value = String(position);
      option.textContent = `${String(position + 1).padStart(2, '0')} · ${record}`;
      return option;
    }));
    $('record-select').value = String(chosen);
  };

  const renderProof = async () => {
    const proof = engine.generateProof(chosen);
    $('proof-steps').replaceChildren(...proof.steps.map((step, position) => {
      const item = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = `Level ${position + 1} · sibling ${step.position}`;
      const code = document.createElement('code');
      code.textContent = shortHash(step.hash);
      item.append(label, code);
      return item;
    }));
    const valid = await engine.verifyProof(records[chosen], proof, engine.getRootHash());
    $('verification').className = `verification ${valid ? 'valid' : 'invalid'}`;
    $('verification-icon').textContent = valid ? '✓' : '!';
    $('verification-title').textContent = valid ? 'Proof verified' : 'Proof rejected';
    $('verification-copy').textContent = valid
      ? 'The selected festival record is included in the committed root.'
      : 'The record no longer matches the proof path and root hash.';
    $('tamper').textContent = changed ? 'Restore record' : 'Simulate tampering';
  };

  const choose = async (position) => {
    if (changed) { records[changedIndex] = original; changed = false; changedIndex = -1; }
    chosen = position;
    renderRecords();
    renderTree();
    await renderProof();
  };

  const rebuild = async () => {
    if (changed) { records[changedIndex] = original; changed = false; changedIndex = -1; }
    await engine.buildTree(records);
    renderRecords();
    renderTree();
    await renderProof();
  };

  $('add-record').addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = $('new-record').value.trim();
    if (!value) return;
    records = [...records, value];
    chosen = records.length - 1;
    $('new-record').value = '';
    await rebuild();
  });
  $('record-select').addEventListener('change', (event) => { void choose(Number(event.target.value)); });
  $('tamper').addEventListener('click', async () => {
    if (changed) { records[changedIndex] = original; changed = false; changedIndex = -1; }
    else { original = records[chosen]; changedIndex = chosen; records[chosen] = `${original} · edited`; changed = true; }
    await renderProof();
  });
  $('rebuild').addEventListener('click', () => { void rebuild(); });
  void rebuild();
}
