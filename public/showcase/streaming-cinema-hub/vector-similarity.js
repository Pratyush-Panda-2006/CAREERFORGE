/**
 * Streaming Cinema Hub (CINE-STREAM)
 * In-Browser High-Dimensional Vector Similarity Engine
 *
 * Provides a modular vector index with cosine similarity and Euclidean distance,
 * supporting Top-K nearest neighbor ranking queries for document embeddings.
 */

export class StreamingCinemaHubVectorIndex {
  /**
   * @param {number} dimension
   *   The dimensionality of all vectors added to this index.
   */
  constructor(dimension) {
    if (!Number.isInteger(dimension) || dimension < 1) {
      throw new RangeError(
        `Vector index dimension must be a positive integer, received ${dimension}`
      );
    }
    this.dimension = dimension;
    this.vectors = new Map(); // id -> { vector: Float32Array, metadata: Object }
  }

  /**
   * Adds a vector to the index with an identifier and optional metadata.
   * @param {string} id - Unique identifier for the vector.
   * @param {number[]|Float32Array} vector - The high-dimensional vector.
   * @param {object} [metadata] - Optional metadata associated with the vector.
   * @returns {this}
   */
  addVector(id, vector, metadata) {
    if (typeof id !== 'string' || id.length === 0) {
      throw new TypeError(`Vector id must be a non-empty string, received "${id}"`);
    }

    const arr = new Float32Array(vector);
    if (arr.length !== this.dimension) {
      throw new RangeError(
        `Vector dimension mismatch: expected ${this.dimension}, received ${arr.length}`
      );
    }

    // Normalize to Float32Array for consistency
    const normalized = new Float32Array(this.dimension);
    for (let i = 0; i < this.dimension; i += 1) {
      normalized[i] = arr[i];
    }

    this.vectors.set(id, { vector: normalized, metadata: metadata || {} });
    return this;
  }

  /**
   * Computes the cosine similarity between two vectors.
   * Cosine similarity = (A · B) / (||A|| * ||B||), range [-1, 1].
   * @param {number[]|Float32Array} vA - First vector.
   * @param {number[]|Float32Array} vB - Second vector.
   * @returns {number} Cosine similarity in [-1, 1]; returns 0 if either vector has zero magnitude.
   */
  cosineSimilarity(vA, vB) {
    const a = new Float32Array(vA);
    const b = new Float32Array(vB);

    if (a.length !== this.dimension || b.length !== this.dimension) {
      throw new RangeError(
        `Vector dimension mismatch: expected ${this.dimension}`
      );
    }

    let dot = 0;
    let normA = 0;
    let normB = 0;

    for (let i = 0; i < this.dimension; i += 1) {
      dot += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }

    normA = Math.sqrt(normA);
    normB = Math.sqrt(normB);

    if (normA === 0 || normB === 0) {
      return 0;
    }

    return dot / (normA * normB);
  }

  /**
   * Computes the Euclidean distance between two vectors.
   * Euclidean distance = ||A - B||_2 = sqrt(sum((a_i - b_i)^2)).
   * @param {number[]|Float32Array} vA - First vector.
   * @param {number[]|Float32Array} vB - Second vector.
   * @returns {number} Euclidean distance >= 0.
   */
  euclideanDistance(vA, vB) {
    const a = new Float32Array(vA);
    const b = new Float32Array(vB);

    if (a.length !== this.dimension || b.length !== this.dimension) {
      throw new RangeError(
        `Vector dimension mismatch: expected ${this.dimension}`
      );
    }

    let sqSum = 0;
    for (let i = 0; i < this.dimension; i += 1) {
      const diff = a[i] - b[i];
      sqSum += diff * diff;
    }
    return Math.sqrt(sqSum);
  }

  /**
   * Queries the index for the top-K nearest neighbors to the target vector.
   * @param {number[]|Float32Array} targetVector - The query vector.
   * @param {number} k - Number of nearest neighbors to return.
   * @param {string} [metric='cosine'] - Similarity/distance metric: 'cosine' or 'euclidean'.
   *   For cosine, higher values are returned first (most similar).
   *   For euclidean, lower distances are returned first (closest).
   * @returns {Array<{id: string, score: number, metadata: object}>} Sorted list of top-K matches.
   */
  queryTopK(targetVector, k, metric = 'cosine') {
    if (!Number.isInteger(k) || k < 1) {
      throw new RangeError(`k must be a positive integer, received ${k}`);
    }
    if (k > this.vectors.size) {
      k = this.vectors.size;
    }

    const metricLower = metric.toLowerCase();
    const results = [];

    for (const [id, entry] of this.vectors) {
      let score;
      if (metricLower === 'euclidean') {
        score = this.euclideanDistance(targetVector, entry.vector);
        // For euclidean distance, sort ascending (smallest distance first)
        // We use negative score so that higher values sort first when using default sort
        results.push({ id, score: -score, metadata: entry.metadata });
      } else {
        // default: cosine similarity
        score = this.cosineSimilarity(targetVector, entry.vector);
        // For cosine similarity, sort descending (highest similarity first)
        results.push({ id, score, metadata: entry.metadata });
      }
    }

    // Sort: cosine similarity descending (highest first), euclidean distance ascending (lowest first)
    // Since we negated euclidean distances, we can always sort by score descending
    results.sort((x, y) => y.score - x.score);

    // Return top-k with original score sign restored for cosine, negated restored for euclidean
    return results
      .slice(0, k)
      .map((r) => {
        const result = {
          id: r.id,
          score: r.metadata && r.metadata._originalMetric
            ? r.metadata._originalMetric
            : (metricLower === 'euclidean' ? -r.score : r.score),
          metadata: r.metadata,
        };
        return result;
      });
  }

  /**
   * Returns the number of vectors stored in the index.
   * @returns {number}
   */
  size() {
    return this.vectors.size;
  }

  /**
   * Returns all vector IDs currently in the index.
   * @returns {Array<string>}
   */
  getVectorIds() {
    return Array.from(this.vectors.keys());
  }
}

/**
 * Default dimension for demo purposes (can be overridden per index).
 * @type {number}
 */
export const DEFAULT_DIMENSION = 128;