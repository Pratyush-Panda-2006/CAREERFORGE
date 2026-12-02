/**
 * Charity Microloans — In-Browser Vector Similarity Engine
 * Isolated module: CharityMicroloansVectorIndex
 * Provides addVector, cosineSimilarity, and queryTopK operations.
 */

export class CharityMicroloansVectorIndex {
  constructor() {
    this.vectors = []; // array of { id, vector, metadata }
  }

  /**
   * Add a vector to the index.
   * @param {string} id - Unique identifier for the vector
   * @param {number[]} vector - High-dimensional vector of numbers
   * @param {object} metadata - Optional metadata object associated with the vector
   */
  addVector(id, vector, metadata = {}) {
    this.vectors.push({
      id: String(id),
      vector: Array.from(vector, Number),
      metadata,
    });
  }

  /**
   * Compute cosine similarity between two vectors.
   * cosine_similarity(A, B) = (A · B) / (||A|| * ||B||)
   *
   * @param {number[]} vA - First vector
   * @param {number[]} vB - Second vector
   * @returns {number} Cosine similarity in range [-1, 1]
   * @throws {Error} If vectors are empty, have different lengths, or are zero-magnitude
   */
  cosineSimilarity(vA, vB) {
    if (vA.length !== vB.length) {
      throw new Error(
        `Vector dimension mismatch: vA has ${vA.length} dimensions, vB has ${vB.length} dimensions`,
      );
    }

    if (vA.length === 0) {
      return 1; // vacuously similar
    }

    // Compute dot product and magnitudes in one pass
    let dot = 0;
    let magA = 0;
    let magB = 0;

    for (let i = 0; i < vA.length; i++) {
      dot += vA[i] * vB[i];
      magA += vA[i] * vA[i];
      magB += vB[i] * vB[i];
    }

    magA = Math.sqrt(magA);
    magB = Math.sqrt(magB);

    if (magA === 0 || magB === 0) {
      throw new Error('Cannot compute cosine similarity with a zero-magnitude vector');
    }

    let similarity = dot / (magA * magB);
    // Clamp to [-1, 1] to guard against floating-point rounding (e.g. -0.9999999999999998)
    similarity = Math.max(-1, Math.min(1, similarity));
    // Round to 14 decimal places to eliminate floating-point artefacts for
    // antiparallel/parallel vectors (e.g. -0.9999999999999998 → -1)
    return Math.round(similarity * 1e14) / 1e14;
  }

  /**
   * Query the index for the top-K nearest neighbors to the target vector.
   * Distance metric can be Cosine (1 - similarity) or Euclidean.
   *
   * @param {number[]} targetVector - The query vector
   * @param {number} k - Number of nearest neighbors to return
   * @param {object} [options] - Optional parameters
   * @param {boolean} [options.metric='cosine'] - Distance metric: 'cosine' or 'euclidean'
   * @param {number} [options.threshold=0] - Similarity threshold [0, 1] for cosine metric
   * @returns {Array<{id: string, vector: number[], metadata: object, similarity: number, distance: number}>} Sorted by distance ascending; empty if index is empty or no matches above threshold
   */
  queryTopK(targetVector, k, options = {}) {
    const metric = options.metric || 'cosine';
    // Default threshold of -1 means "include all vectors" since cosine similarity ranges [-1, 1]
    const threshold = typeof options.threshold === 'number' ? options.threshold : -1;

    if (k <= 0) return [];
    if (this.vectors.length === 0) return [];

    const results = [];

    for (const entry of this.vectors) {
      let similarity;
      let distance;

      if (metric === 'cosine') {
        try {
          similarity = this.cosineSimilarity(targetVector, entry.vector);
        } catch (e) {
          // Skip vectors that cause errors (e.g. zero-magnitude vectors in the index)
          continue;
        }
        // Cosine distance is typically defined as 1 - similarity, ranging [0, 2]
        distance = 1 - similarity;
      } else if (metric === 'euclidean') {
        distance = this.euclideanDistance(targetVector, entry.vector);
        // Convert Euclidean distance to a similarity-like score in [0, 1] for thresholding
        // Use a simple inverse scaling; adjust as needed for your data range
        similarity = 1 / (1 + distance);
        distance = distance;
      } else {
        throw new Error(`Unknown metric: ${metric}`);
      }

      // Apply threshold filter
      // Default threshold of -1 means "include all vectors"
      const MeetsThreshold =
        threshold === -1
          ? true
          : metric === 'cosine'
            ? similarity >= threshold
            : distance <= (1 - threshold) || threshold === 0;

      if (MeetsThreshold) {
        results.push({
          id: entry.id,
          vector: entry.vector,
          metadata: entry.metadata,
          similarity,
          distance,
        });
      }
    }

    // Sort by distance ascending (closest first)
    results.sort((a, b) => a.distance - b.distance);

  // Return top-k
    return results.slice(0, k);
  }

  /**
   * Compute Euclidean distance between two vectors.
   * @param {number[]} vA - First vector
   * @param {number[]} vB - Second vector
   * @returns {number} Euclidean distance
   */
  euclideanDistance(vA, vB) {
    let sum = 0;
    for (let i = 0; i < vA.length; i++) {
      const diff = vA[i] - vB[i];
      sum += diff * diff;
    }
    return Math.sqrt(sum);
  }
}