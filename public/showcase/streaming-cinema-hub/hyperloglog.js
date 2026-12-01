/**
 * Streaming Cinema Hub (CINE-STREAM)
 * HyperLogLog Probabilistic Distinct Cardinality Estimator
 *
 * In-memory HyperLogLog engine using 32/64-bit Murmur3 + SplitMix64 hashing,
 * bucket register maximum preservation, LinearCounting small-range correction,
 * and associative/commutative/idempotent distributed register merging.
 */

export const DEFAULT_PRECISION = 6; // 2^6 = 64 registers
export const MIN_PRECISION = 4;     // 2^4 = 16 registers
export const MAX_PRECISION = 16;    // 2^16 = 65,536 registers

const TEXT_ENCODER = new TextEncoder();
const MASK_64 = 0xffffffffffffffffn;

/**
 * Computes an unsigned 32-bit MurmurHash3-style digest for a byte array.
 * @param {Uint8Array} bytes
 * @param {number} seed
 * @returns {number}
 */
function murmurHash32(bytes, seed) {
  let h = seed >>> 0;
  const c1 = 0xcc9e2d51;
  const c2 = 0x1b873593;
  const len = bytes.length;
  const roundedEnd = len & ~3;

  for (let i = 0; i < roundedEnd; i += 4) {
    let k =
      (bytes[i] & 0xff) |
      ((bytes[i + 1] & 0xff) << 8) |
      ((bytes[i + 2] & 0xff) << 16) |
      ((bytes[i + 3] & 0xff) << 24);

    k = Math.imul(k, c1);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, c2);

    h ^= k;
    h = (h << 13) | (h >>> 19);
    h = Math.imul(h, 5) + 0xe6546b64;
  }

  let tail = 0;
  switch (len & 3) {
    case 3:
      tail ^= (bytes[roundedEnd + 2] & 0xff) << 16;
    // falls through
    case 2:
      tail ^= (bytes[roundedEnd + 1] & 0xff) << 8;
    // falls through
    case 1:
      tail ^= bytes[roundedEnd] & 0xff;
      tail = Math.imul(tail, c1);
      tail = (tail << 15) | (tail >>> 17);
      tail = Math.imul(tail, c2);
      h ^= tail;
      break;
    default:
      break;
  }

  h ^= len;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;

  return h >>> 0;
}

/**
 * Applies SplitMix64 bit-mixing finalizer for full 64-bit avalanche uniformity.
 * @param {bigint} value
 * @returns {bigint}
 */
function splitMix64(value) {
  let z = (value + 0x9e3779b97f4a7c15n) & MASK_64;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK_64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK_64;
  return (z ^ (z >> 31n)) & MASK_64;
}

/**
 * In-memory HyperLogLog distinct element cardinality estimator for Streaming Cinema Hub.
 */
export class StreamingCinemaHubHyperLogLog {
  /**
   * @param {number|{ precision?: number }} [precisionOrOptions=6]
   *   Precision `p` in [4, 16]; register count `m = 2^p` (defaults to p=6, 64 registers).
   */
  constructor(precisionOrOptions = DEFAULT_PRECISION) {
    const rawPrecision =
      typeof precisionOrOptions === 'object' && precisionOrOptions !== null
        ? (precisionOrOptions.precision ?? DEFAULT_PRECISION)
        : precisionOrOptions;

    if (!Number.isInteger(rawPrecision) || rawPrecision < MIN_PRECISION || rawPrecision > MAX_PRECISION) {
      throw new RangeError(
        `HyperLogLog precision must be an integer between ${MIN_PRECISION} and ${MAX_PRECISION}, received ${rawPrecision}`
      );
    }

    this.precision = rawPrecision;
    this.registerCount = 1 << this.precision;
    this.registers = new Uint8Array(this.registerCount);
    this.alpha = StreamingCinemaHubHyperLogLog.computeAlpha(this.registerCount);
    this.totalAdditions = 0;
    this.lastUpdate = null;
  }

  /**
   * Returns the Flajolet et al. bias-correction constant alpha_m for m registers.
   * @param {number} m
   * @returns {number}
   */
  static computeAlpha(m) {
    if (m === 16) return 0.673;
    if (m === 32) return 0.697;
    if (m === 64) return 0.709;
    return 0.7213 / (1 + 1.079 / m);
  }

  /**
   * Normalizes arbitrary input elements into a deterministic string representation.
   * @param {*} item
   * @returns {string}
   */
  static serializeItem(item) {
    if (item === null) return 'null';
    if (item === undefined) return 'undefined';
    if (typeof item === 'string') return item;
    if (typeof item === 'number' || typeof item === 'boolean' || typeof item === 'bigint') {
      return String(item);
    }
    try {
      return JSON.stringify(item);
    } catch {
      return String(item);
    }
  }

  /**
   * Hashes an input item into an unsigned 64-bit BigInt with full bit avalanche.
   * @param {*} item
   * @returns {bigint}
   */
  hash64(item) {
    const serialized = StreamingCinemaHubHyperLogLog.serializeItem(item);
    const bytes = TEXT_ENCODER.encode(serialized);
    const h1 = murmurHash32(bytes, 0x9e3779b9);
    const h2 = murmurHash32(bytes, 0x85ebca6b);
    const combined = (BigInt(h1) << 32n) | BigInt(h2);
    return splitMix64(combined);
  }

  /**
   * Hashes an input item into an unsigned 32-bit integer.
   * @param {*} item
   * @returns {number}
   */
  hash32(item) {
    return Number((this.hash64(item) >> 32n) & 0xffffffffn);
  }

  /**
   * Counts leading zero bits in an unsigned 32-bit number or 64-bit BigInt.
   * @param {number|bigint} hash
   * @returns {number}
   */
  countLeadingZeros(hash) {
    if (typeof hash === 'bigint') {
      const u64 = BigInt.asUintN(64, hash);
      if (u64 === 0n) {
        return 64;
      }
      return 64 - u64.toString(2).length;
    }

    if (typeof hash === 'number' && Number.isFinite(hash)) {
      return Math.clz32(hash >>> 0);
    }

    throw new TypeError(`countLeadingZeros expects a finite number or bigint, received ${typeof hash}`);
  }

  /**
   * Ingests a stream item, computes its bucket index and leading-zero rank (rho),
   * and updates the target register while preserving the maximum observed rank.
   * @param {*} item
   * @returns {{ bucketIndex: number, rho: number, updated: boolean, registerValue: number, hashHex: string }}
   */
  add(item) {
    const hash = this.hash64(item);
    const bucketIndex = Number(hash >> BigInt(64 - this.precision));
    const remainingBits = BigInt.asUintN(64, hash << BigInt(this.precision));
    const maxRank = 64 - this.precision + 1;
    const rho = Math.min(maxRank, this.countLeadingZeros(remainingBits) + 1);

    const prev = this.registers[bucketIndex];
    const next = Math.max(prev, rho);
    this.registers[bucketIndex] = next;
    this.totalAdditions += 1;

    const updateInfo = {
      bucketIndex,
      rho,
      updated: next > prev,
      registerValue: next,
      hashHex: hash.toString(16).padStart(16, '0')
    };
    this.lastUpdate = {
      item: StreamingCinemaHubHyperLogLog.serializeItem(item),
      ...updateInfo
    };

    return updateInfo;
  }

  /**
   * Computes the HyperLogLog harmonic-mean cardinality estimate with
   * LinearCounting bias correction in the small-range regime.
   * @returns {number}
   */
  estimateCardinality() {
    let harmonicSum = 0;
    let zeroCount = 0;

    for (let i = 0; i < this.registerCount; i += 1) {
      const val = this.registers[i];
      if (val === 0) {
        zeroCount += 1;
      }
      harmonicSum += 2 ** -val;
    }

    const rawEstimate = (this.alpha * this.registerCount * this.registerCount) / harmonicSum;

    // Small-range correction via LinearCounting when registers are sparse
    if (rawEstimate <= 2.5 * this.registerCount && zeroCount > 0) {
      return Math.round(this.registerCount * Math.log(this.registerCount / zeroCount));
    }

    return Math.round(rawEstimate);
  }

  /**
   * Merges registers from another HyperLogLog instance via element-wise maximum.
   * Associative, commutative, and idempotent across distributed nodes.
   * @param {StreamingCinemaHubHyperLogLog} otherHLL
   * @returns {StreamingCinemaHubHyperLogLog}
   */
  mergeRegisters(otherHLL) {
    if (!otherHLL || !otherHLL.registers || typeof otherHLL.registers.length !== 'number') {
      throw new TypeError('mergeRegisters requires another StreamingCinemaHubHyperLogLog instance');
    }

    if (otherHLL.registers.length !== this.registerCount) {
      throw new RangeError(
        `Cannot merge HyperLogLog registers of size ${otherHLL.registers.length} into size ${this.registerCount}`
      );
    }

    for (let i = 0; i < this.registerCount; i += 1) {
      if (otherHLL.registers[i] > this.registers[i]) {
        this.registers[i] = otherHLL.registers[i];
      }
    }

    if (otherHLL !== this) {
      this.totalAdditions += otherHLL.totalAdditions || 0;
    }
    return this;
  }

  /**
   * Returns the theoretical relative standard error (~1.04 / sqrt(m)).
   * @returns {number}
   */
  getTheoreticalStandardError() {
    return 1.04 / Math.sqrt(this.registerCount);
  }

  /**
   * Returns a shallow copy of the bucket register array.
   * @returns {number[]}
   */
  getRegisters() {
    return Array.from(this.registers);
  }

  /**
   * Returns summary telemetry metrics for dashboard cards and error readouts.
   * @param {number|null} [exactCount=null]
   * @returns {object}
   */
  getMetrics(exactCount = null) {
    let nonZeroRegisters = 0;
    let maxLeadingZeros = 0;
    let rankSum = 0;

    for (let i = 0; i < this.registerCount; i += 1) {
      const val = this.registers[i];
      if (val > 0) {
        nonZeroRegisters += 1;
        rankSum += val;
      }
      if (val > maxLeadingZeros) {
        maxLeadingZeros = val;
      }
    }

    const estimatedCardinality = this.estimateCardinality();
    const theoreticalErrorPct = Number((this.getTheoreticalStandardError() * 100).toFixed(2));

    let actualErrorPct = null;
    if (typeof exactCount === 'number' && exactCount >= 0) {
      if (exactCount === 0) {
        actualErrorPct = estimatedCardinality === 0 ? 0 : 100;
      } else {
        actualErrorPct = Number(
          ((Math.abs(estimatedCardinality - exactCount) / exactCount) * 100).toFixed(2)
        );
      }
    }

    return {
      precision: this.precision,
      registerCount: this.registerCount,
      memoryBytes: this.registers.byteLength,
      totalAdditions: this.totalAdditions,
      nonZeroRegisters,
      maxLeadingZeros,
      avgLeadingZeros: nonZeroRegisters > 0 ? Number((rankSum / nonZeroRegisters).toFixed(2)) : 0,
      estimatedCardinality,
      theoreticalErrorPct,
      exactCount,
      actualErrorPct,
      lastUpdate: this.lastUpdate
    };
  }

  /**
   * Resets all registers and telemetry counters back to initial zero state.
   */
  reset() {
    this.registers.fill(0);
    this.totalAdditions = 0;
    this.lastUpdate = null;
  }
}
