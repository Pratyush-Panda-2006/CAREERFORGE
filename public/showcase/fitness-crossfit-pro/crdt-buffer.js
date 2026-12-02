/**
 * FitnessCrossfitProCrdtBuffer
 * Conflict-Free Replicated Data Type character buffer with fractional indexing
 * and Lamport timestamps for deterministic convergence across replicas.
 */
export class FitnessCrossfitProCrdtBuffer {
  constructor(options = {}) {
    this.clientId = options.clientId || 'client-A';
    this.lamport = 0;
    // Key format: "num/den|lamport|clientId"  (pipe separator avoids clientId dash conflicts)
    // clientId is embedded in the key for guaranteed uniqueness across replicas
    this.buffer = new Map();
  }

  /**
   * Parse a position key like "3/2|5|client-B".
   * Returns {num, den, lamport, clientId}.
   * Uses '|' as separator so clientId dashes (e.g. "client-A") don't break parsing.
   */
  _parseKey(key) {
    let num, den, lamport, clientId;
    const parts = key.split('|');
    const posParts = parts[0].split('/');
    num = parseInt(posParts[0], 10);
    den = parseInt(posParts[1], 10);

    if (parts.length > 1) {
      lamport = parseInt(parts[1], 10);
      clientId = parts[2];
    } else {
      lamport = this.lamport;
      clientId = this.clientId;
    }
    return { num, den, lamport, clientId };
  }

  /**
   * Compare two position keys by (fractional value, lamport, clientId).
   * This total order guarantees deterministic convergence:
   * 1. Fractional position value (mediant ordering)
   * 2. Lamport timestamp (deterministic tiebreaker)
   * 3. ClientId (final deterministic tiebreaker)
   */
  _compareKeys(aKey, bKey) {
    const a = this._parseKey(aKey);
    const b = this._parseKey(bKey);
    const av = a.num / a.den;
    const bv = b.num / b.den;
    if (av !== bv) return av < bv ? -1 : 1;
    if (a.lamport !== b.lamport) return a.lamport < b.lamport ? -1 : 1;
    if (a.clientId < b.clientId) return -1;
    if (a.clientId > b.clientId) return 1;
    return 0;
  }

  /**
   * Insert a character at the given index.
   * @param {string} char - Single character to insert
   * @param {number} index - 0-based insertion index
   * @returns {object} The generated operation
   */
  localInsert(char, index) {
    this.lamport++;

    const keys = [...this.buffer.keys()];
    const sortedKeys = keys.sort((a, b) => this._compareKeys(a, b));
    const numEntries = sortedKeys.length;

    let posNum, posDen;

    if (numEntries === 0) {
      // First character in the buffer
      posNum = 1;
      posDen = 1;
    } else {
      // Clamp index to valid range [0, numEntries]
      const idx = Math.max(0, Math.min(index, numEntries));

      let leftNum = 0, leftDen = 1; // virtual left bound = 0/1
      let rightNum = 1, rightDen = 1; // virtual right bound = 1/1

      if (idx === 0) {
        // Insert at beginning: left bound 0/1, right bound is first key's position
        const firstKey = sortedKeys[0];
        const first = this._parseKey(firstKey);
        rightNum = first.num;
        rightDen = first.den;
      } else if (idx >= numEntries) {
        // Insert at end: left bound is last key's position, right bound is infinity
        const lastKey = sortedKeys[numEntries - 1];
        const last = this._parseKey(lastKey);
        leftNum = last.num;
        leftDen = last.den;
      } else {
        // Insert between sortedKeys[idx-1] and sortedKeys[idx]
        const leftKey = sortedKeys[idx - 1];
        const rightKey = sortedKeys[idx];
        const left = this._parseKey(leftKey);
        const right = this._parseKey(rightKey);
        leftNum = left.num;
        leftDen = left.den;
        rightNum = right.num;
        rightDen = right.den;
      }

      // Compute mediant position: (a+c)/(b+d) lies strictly between a/b and c/d
      posNum = leftNum + rightNum;
      posDen = leftDen + rightDen;
    }

    // Create unique key using | separator: "num/den|lamport|clientId"
    // The | separator prevents clientId dashes from breaking parsing
    const uniqueKey = `${posNum}/${posDen}|${this.lamport}|${this.clientId}`;

    this.buffer.set(uniqueKey, {
      char,
      positionNum: posNum,
      positionDen: posDen,
      lamport: this.lamport,
      clientId: this.clientId,
    });

    return {
      type: 'insert',
      char,
      position: `${posNum}/${posDen}`,
      positionNum: posNum,
      positionDen: posDen,
      lamport: this.lamport,
      clientId: this.clientId,
    };
  }

  /**
   * Delete the character at the given index.
   * @param {number} index - 0-based deletion index
   * @returns {object} The generated operation
   */
  localDelete(index) {
    const keys = [...this.buffer.keys()];
    const sortedKeys = keys.sort((a, b) => this._compareKeys(a, b));

    if (index < 0 || index >= sortedKeys.length) {
      throw new Error('Index out of range');
    }

    const targetKey = sortedKeys[index];
    const target = this.buffer.get(targetKey);

    if (!target) {
      throw new Error('No character at index');
    }

    this.buffer.delete(targetKey);

    return {
      type: 'delete',
      char: target.char,
      position: `${target.positionNum}/${target.positionDen}`,
      positionNum: target.positionNum,
      positionDen: target.positionDen,
      lamport: this.lamport,
      clientId: this.clientId,
    };
  }

  /**
   * Apply a remote operation to this replica.
   * @param {object} op - Operation object from another replica
   */
  applyRemoteOp(op) {
    if (op.type === 'insert') {
      // Key format: "num/den|lamport|clientId"
      // Build positionNum/positionDen from position string if not provided
      const posNum = op.positionNum !== undefined ? op.positionNum : 
                     (op.position ? parseInt(op.position.split('/')[0], 10) : undefined);
      const posDen = op.positionDen !== undefined ? op.positionDen :
                     (op.position ? parseInt(op.position.split('/')[1], 10) : undefined);
      const uniqueKey = `${posNum}/${posDen}|${op.lamport}|${op.clientId}`;
      this.buffer.set(uniqueKey, {
        char: op.char,
        positionNum: posNum,
        positionDen: posDen,
        lamport: op.lamport,
        clientId: op.clientId,
      });
    } else if (op.type === 'delete') {
      // Key format: "num/den|lamport|clientId"
      const posNum = op.positionNum !== undefined ? op.positionNum :
                     (op.position ? parseInt(op.position.split('/')[0], 10) : undefined);
      const posDen = op.positionDen !== undefined ? op.positionDen :
                     (op.position ? parseInt(op.position.split('/')[1], 10) : undefined);
      const uniqueKey = `${posNum}/${posDen}|${op.lamport}|${op.clientId}`;
      this.buffer.delete(uniqueKey);
    }

    // Merge Lamport clock: advance past the remote timestamp
    this.lamport = Math.max(this.lamport, op.lamport) + 1;
  }

  /**
   * Get the current text content of the buffer.
   * @returns {string} The concatenated characters in sorted order
   */
  getText() {
    const keys = [...this.buffer.keys()];
    const sortedKeys = keys.sort((a, b) => this._compareKeys(a, b));
    return sortedKeys.map((key) => this.buffer.get(key).char).join('');
  }

  /**
   * Get the current buffer size (number of characters).
   * @returns {number} The number of characters
   */
  get size() {
    return this.buffer.size;
  }
}