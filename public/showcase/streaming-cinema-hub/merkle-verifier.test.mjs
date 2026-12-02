import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  StreamingCinemaHubMerkleEngine,
  sha256Hex,
  canonicalSerialize
} from './merkle-verifier.js';

function nodeSha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

test('StreamingCinemaHubMerkleEngine - pure JS SHA-256 matches node:crypto FIPS 180-4 digests', () => {
  const samples = [
    '',
    'CHUNK-001 | 4K-HDR | AVC-H264 | 45.2 Mbps',
    '🎬 Streaming Cinema Hub · Atmos 7.1.4 · 100% Cryptographically Verified 🍿',
    'x'.repeat(256),
    JSON.stringify({ chunkId: 101, bitrate: 45000, codec: 'hevc' })
  ];

  for (const sample of samples) {
    assert.equal(sha256Hex(sample), nodeSha256(sample));
    assert.equal(StreamingCinemaHubMerkleEngine.sha256(sample), nodeSha256(sample));
  }
});

test('StreamingCinemaHubMerkleEngine - builds balanced binary Merkle tree for 4 leaves', () => {
  const chunks = [
    'video-chunk-0',
    'video-chunk-1',
    'video-chunk-2',
    'video-chunk-3'
  ];
  const engine = new StreamingCinemaHubMerkleEngine();
  const root = engine.buildTree(chunks);

  const h0 = nodeSha256('video-chunk-0');
  const h1 = nodeSha256('video-chunk-1');
  const h2 = nodeSha256('video-chunk-2');
  const h3 = nodeSha256('video-chunk-3');
  const h01 = nodeSha256(h0 + h1);
  const h23 = nodeSha256(h2 + h3);
  const expectedRoot = nodeSha256(h01 + h23);

  assert.equal(root, expectedRoot);
  assert.equal(engine.getRootHash(), expectedRoot);
  assert.equal(engine.getDepth(), 2);
  assert.equal(engine.getLeafCount(), 4);
  assert.deepEqual(engine.getLevels(), [
    [h0, h1, h2, h3],
    [h01, h23],
    [expectedRoot]
  ]);
});

test('StreamingCinemaHubMerkleEngine - balances odd-count leaf trees by duplicating trailing node', () => {
  const chunks = ['stream-chunk-0', 'stream-chunk-1', 'stream-chunk-2'];
  const engine = new StreamingCinemaHubMerkleEngine(chunks);

  const h0 = nodeSha256('stream-chunk-0');
  const h1 = nodeSha256('stream-chunk-1');
  const h2 = nodeSha256('stream-chunk-2');
  const h01 = nodeSha256(h0 + h1);
  const h22 = nodeSha256(h2 + h2);
  const expectedRoot = nodeSha256(h01 + h22);

  assert.equal(engine.getRootHash(), expectedRoot);
  assert.equal(engine.getDepth(), 2);
  assert.equal(engine.verifyProof('stream-chunk-2', engine.generateProof(2), expectedRoot), true);
});

test('StreamingCinemaHubMerkleEngine - handles single-leaf tree correctly', () => {
  const engine = new StreamingCinemaHubMerkleEngine(['solo-cinema-preview-chunk']);
  const expectedRoot = nodeSha256('solo-cinema-preview-chunk');

  assert.equal(engine.getRootHash(), expectedRoot);
  assert.equal(engine.getDepth(), 0);

  const proof = engine.generateProof(0);
  assert.deepEqual(proof, []);
  assert.equal(engine.verifyProof('solo-cinema-preview-chunk', proof, expectedRoot), true);
  assert.equal(engine.verifyProof('tampered-cinema-chunk', proof, expectedRoot), false);
});

test('StreamingCinemaHubMerkleEngine - generates valid inclusion proofs across even and odd trees', () => {
  for (const count of [2, 3, 5, 7, 8, 12, 16]) {
    const data = Array.from({ length: count }, (_, idx) => `cinema-stream-chunk-idx-${idx}`);
    const engine = new StreamingCinemaHubMerkleEngine();
    const root = engine.buildTree(data);

    for (let i = 0; i < data.length; i++) {
      const proof = engine.generateProof(i);
      // Verify with raw payload
      assert.equal(engine.verifyProof(data[i], proof, root), true, `Failed verification for leaf ${i} in size ${count}`);
      // Verify with pre-computed leaf hash
      const leafHash = nodeSha256(data[i]);
      assert.equal(engine.verifyProof(leafHash, proof, root), true, `Failed hash verification for leaf ${i} in size ${count}`);
    }
  }
});

test('StreamingCinemaHubMerkleEngine - supports structured JSON chunk objects canonically', () => {
  const chunks = [
    { chunkId: 1, bitrate: 45000, codec: 'avc' },
    { chunkId: 2, bitrate: 46200, codec: 'hevc' },
    { chunkId: 3, bitrate: 44800, codec: 'av1' }
  ];
  const engine = new StreamingCinemaHubMerkleEngine(chunks);
  const root = engine.getRootHash();
  const proof = engine.generateProof(1);

  // Invariant to key insertion order
  const sameChunkReordered = { codec: 'hevc', chunkId: 2, bitrate: 46200 };
  assert.equal(engine.verifyProof(sameChunkReordered, proof, root), true);

  // Modified bitrate fails
  const modifiedChunk = { chunkId: 2, bitrate: 99999, codec: 'hevc' };
  assert.equal(engine.verifyProof(modifiedChunk, proof, root), false);
});

test('StreamingCinemaHubMerkleEngine - detects tampering on modified leaf data, proof steps, and root', () => {
  const chunks = [
    'CHUNK-001 | 4K-HDR | AVC-H264 | 45.2 Mbps',
    'CHUNK-002 | 4K-HDR | AVC-H264 | 46.1 Mbps',
    'CHUNK-003 | 4K-HDR | AVC-H264 | 44.8 Mbps',
    'CHUNK-004 | 4K-HDR | AVC-H264 | 45.9 Mbps'
  ];
  const engine = new StreamingCinemaHubMerkleEngine(chunks);
  const root = engine.getRootHash();
  const proofForChunk1 = engine.generateProof(1);

  // Authentic passes
  assert.equal(engine.verifyProof(chunks[1], proofForChunk1, root), true);

  // Modified payload fails
  const tamperedPayload = 'CHUNK-002 | 4K-HDR | AVC-H264 | 46.1 Mbps [TAMPERED_INJECTED_FRAMES]';
  assert.equal(engine.verifyProof(tamperedPayload, proofForChunk1, root), false);

  // Mismatched leaf tested with another leaf's proof fails
  assert.equal(engine.verifyProof(chunks[0], proofForChunk1, root), false);

  // Tampered sibling hash in proof fails
  const corruptedProof = proofForChunk1.map((step, idx) =>
    idx === 0
      ? { ...step, hash: '0'.repeat(64) }
      : step
  );
  assert.equal(engine.verifyProof(chunks[1], corruptedProof, root), false);

  // Flipped sibling direction in proof fails
  const flippedProof = proofForChunk1.map((step, idx) =>
    idx === 0
      ? { ...step, position: step.position === 'left' ? 'right' : 'left' }
      : step
  );
  assert.equal(engine.verifyProof(chunks[1], flippedProof, root), false);

  // Mismatched root hash fails
  const wrongRoot = '1'.repeat(64);
  assert.equal(engine.verifyProof(chunks[1], proofForChunk1, wrongRoot), false);

  // Malformed arguments return false cleanly without uncaught exceptions
  assert.equal(engine.verifyProof(null, proofForChunk1, root), false);
  assert.equal(engine.verifyProof(chunks[1], null, root), false);
  assert.equal(engine.verifyProof(chunks[1], proofForChunk1, 'not-a-valid-hex-root'), false);
});

test('StreamingCinemaHubMerkleEngine - validates inputs and bounds strictly', () => {
  const engine = new StreamingCinemaHubMerkleEngine();

  assert.equal(engine.getRootHash(), null);
  assert.throws(() => engine.generateProof(0), Error);
  assert.throws(() => engine.buildTree([]), RangeError);
  assert.throws(() => engine.buildTree('not-an-array'), TypeError);
  assert.throws(() => engine.buildTree(['valid', null]), TypeError);

  engine.buildTree(['A', 'B', 'C', 'D']);
  assert.throws(() => engine.generateProof(-1), RangeError);
  assert.throws(() => engine.generateProof(4), RangeError);
  assert.throws(() => engine.generateProof(1.5), TypeError);
  assert.throws(() => engine.generateProof('0'), TypeError);
});

test('StreamingCinemaHubMerkleEngine - verifies inclusion proofs in sub-millisecond execution time', () => {
  const engine = new StreamingCinemaHubMerkleEngine();
  const dataset = Array.from({ length: 64 }, (_, idx) => `video-stream-sample-keyframe-${idx}`);
  const root = engine.buildTree(dataset);
  const proof = engine.generateProof(42);

  // Warm-up
  engine.verifyProof(dataset[42], proof, root);

  const iterations = 100;
  const start = performance.now();
  for (let i = 0; i < iterations; i++) {
    const valid = engine.verifyProof(dataset[42], proof, root);
    assert.equal(valid, true);
  }
  const avgMs = (performance.now() - start) / iterations;

  assert.ok(
    avgMs < 1.0,
    `Expected sub-millisecond execution (<1.0ms), observed ${avgMs.toFixed(4)} ms`
  );
});
