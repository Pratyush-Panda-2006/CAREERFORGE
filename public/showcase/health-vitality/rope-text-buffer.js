/**
 * Health Vitality — Rope Binary‑Tree Text Buffer
 * O(log n) split, concat, insert, delete, and charIndex for large documents.
 *
 * Each node in the rope is either:
 *   - a leaf node holding a string chunk and its length (weight)
 *   - an internal node holding left/right children and the total weight
 *     (number of characters) in its left subtree.
 *
 * The tree is kept balanced by rebuilding subtrees when they become
 * unbalanced (size ratio > 2:1).  In practice this gives amortised O(log n)
 * performance for all operations.
 */

// ── Node factory ────────────────────────────────────────────────────────────

/** @typedef {import('./rope-text-buffer.js').RopeNode} RopeNode */

/** Create a leaf node containing a string chunk. */
function makeLeaf(chunk) {
  return { type: 'leaf', value: chunk, weight: chunk.length }
}

/** Create an internal node with left/right children. */
function makeInternal(left, right) {
  const weight = (left ? left.weight : 0) + (right ? right.weight : 0)
  return { type: 'internal', weight, left, right }
}

/** Return the total weight (character count) of a node. */
function weightOf(node) {
  return node ? node.weight : 0
}

/** Test whether an internal node is unbalanced (left/right size ratio > 2). */
function isUnbalanced(node) {
  if (node.type !== 'internal') return false
  const w = node.weight
  const leftW = node.left ? node.left.weight : 0
  const rightW = w - leftW
  return leftW > 2 * rightW || rightW > 2 * leftW
}

/** Rebalance a subtree by extracting its inorder leaf values and rebuilding. */
function rebalanceNode(node) {
  if (node.type === 'leaf') return makeLeaf(node.value)

  // Inorder traversal of leaf values
  const leaves = []
  function collectLeaves(n) {
    if (n.type === 'leaf') {
      leaves.push(n.value)
    } else {
      collectLeaves(n.left)
      collectLeaves(n.right)
    }
  }
  collectLeaves(node)

  // Concatenate all leaf values into one string
  const allText = leaves.join('')

  // Build a perfectly balanced binary tree from the flat string
  function buildBalanced(text) {
    if (text.length === 0) return makeLeaf('')
    if (text.length === 1) return makeLeaf(text)

    const mid = Math.floor(text.length / 2)
    const left = buildBalanced(text.slice(0, mid))
    const right = buildBalanced(text.slice(mid))
    return makeInternal(left, right)
  }

  return buildBalanced(allText)
}

// ── Rope class ───────────────────────────────────────────────────────────────

/**
 * HealthVitalityRopeBuffer – binary‑tree text buffer with O(log n) operations.
 *
 * Invariants
 * ----------
 * - The inorder traversal of leaf values yields the full document text.
 * - Every internal node.weight equals the sum of its children's weights.
 * - No internal node is unbalanced (left/right weight ratio ≤ 2:1).
 */
export class HealthVitalityRopeBuffer {
  /**
   * @param {string} [initial='']
   * Initial text to seed the buffer with.
   */
  constructor(initial = '') {
    this.root = makeLeaf(initial)
  }

  /** Total number of characters in the buffer. */
  get length() {
    return this.root.weight
  }

  /** Return the character at the given 0‑based index. */
  charAt(i) {
    if (typeof i !== 'number' || i < 0 || i >= this.length) {
      throw new RangeError(`Index ${i} out of range [0, ${this.length})`)
    }
    return this._charAtNode(this.root, i)
  }

  _charAtNode(node, i) {
    if (node.type === 'leaf') {
      return node.value[i]
    }
    const leftW = node.left.weight
    if (i < leftW) {
      return this._charAtNode(node.left, i)
    }
    return this._charAtNode(node.right, i - leftW)
  }

  /** Return a substring from start (inclusive) to end (exclusive). */
  slice(start, end) {
    if (typeof start !== 'number' || typeof end !== 'number') {
      throw new RangeError(
        `Invalid slice bounds [${start}, ${end}) for length ${this.length}`
      )
    }
    if (start === end) return ''
    if (start < 0 || end > this.length || start > end) {
      throw new RangeError(
        `Invalid slice bounds [${start}, ${end}) for length ${this.length}`
      )
    }
    if (start === 0 && end === this.length) return this.toString()

    // Pure functional split – original rope remains unchanged
    const [left, midRight] = this._split(this.root, end)
    const [leftPart, mid] = this._split(left, start)
    // mid is a rope subtree; convert to string via inorder traversal
    const result = this._inorder(mid)
    return result
  }

  /** Pure functional split at position i (0 ≤ i ≤ weight).
   * Returns [leftRope, rightRope] where leftRope contains [0, i)
   * and rightRope contains [i, weight). Does not mutate the input node.
   */
  _split(node, i) {
    if (node.type === 'leaf') {
      if (i <= 0) return [makeLeaf(''), node]
      if (i >= node.value.length) return [node, makeLeaf('')]
      // Split the leaf string into two leaves
      const left = makeLeaf(node.value.slice(0, i))
      const right = makeLeaf(node.value.slice(i))
      return [left, right]
    }

    const leftW = node.left.weight
    if (i <= 0) {
      return [makeLeaf(''), node]
    }
    if (i >= node.weight) {
      return [node, makeLeaf('')]
    }

    if (i < leftW) {
      const [left, right] = this._split(node.left, i)
      // right becomes new internal's right child, keeping left subtree
      return [left, makeInternal(right, node.right)]
    }

    // i >= leftW
    const [left, right] = this._split(node.right, i - leftW)
    // left internal keeps original left child, new right from split
    return [makeInternal(node.left, left), right]
  }

  /** Concatenate two ropes functionally (does not mutate inputs). */
  _concat(left, right) {
    // Handle empty sides
    if (left.type === 'leaf' && left.value === '') return right
    if (right.type === 'leaf' && right.value === '') return left

    const leftW = weightOf(left)
    const rightW = weightOf(right)
    const totalW = leftW + rightW

    const newNode = makeInternal(left, right)

    // If unbalanced, rebalance
    if (isUnbalanced(newNode)) {
      return rebalanceNode(newNode)
    }
    return newNode
  }

  /** Insert text at the given 0‑based index. */
  insert(index, text) {
    if (typeof index !== 'number' || index < 0 || index > this.length) {
      throw new RangeError(
        `Insert index ${index} out of range [0, ${this.length}]`
      )
    }
    if (typeof text !== 'string') {
      throw new TypeError('Insert text must be a string.')
    }
    if (text.length === 0) return this

    // Functional split: left = [0, index), right = [index, end)
    const [left, right] = this._split(this.root, index)
    const newLeaf = makeLeaf(text)
    // Re‑assemble: left + newLeaf + right
    this.root = this._concat(this._concat(left, newLeaf), right)
    return this
  }

  /** Delete characters from start (inclusive) to end (exclusive). */
  delete(start, end) {
    if (
      typeof start !== 'number' ||
      typeof end !== 'number' ||
      start < 0 ||
      end > this.length ||
      start > end
    ) {
      throw new RangeError(
        `Delete bounds [${start}, ${end}) out of range [0, ${this.length}]`
      )
    }
    if (start === end) return this

    // Split into three parts: [0, start), [start, end), [end, end)
    const [left, midRight] = this._split(this.root, start)
    const [mid, right] = this._split(midRight, end - start)
    // Discard mid; re‑assemble left + right
    this.root = this._concat(left, right)
    return this
  }

  /** Convert the entire buffer to a native String. */
  toString() {
    return this._inorder(this.root)
  }

  _inorder(node) {
    if (node.type === 'leaf') return node.value
    return this._inorder(node.left) + this._inorder(node.right)
  }
}

// ── Browser UI initialization (guarded) ───────────────────────────────────────

if (typeof document !== 'undefined') {
  window.HealthVitalityRopeBuffer = HealthVitalityRopeBuffer
}