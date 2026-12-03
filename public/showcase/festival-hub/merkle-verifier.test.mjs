import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { FestivalHubMerkleEngine } from './merkle-verifier.js';

function nodeSha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

test('pure-JS SHA-256 matches Node crypto across empty, multi-block, and UTF-8 inputs', () => {
  const samples = [
    '',
    'abc',
    'PW26-VIP-001 | Stage: Cyber Dome | Tier: Backstage',
    'a'.repeat(128),
    'Tokyo Cyber Dome · パルスウェーブ2026 🎧⚡'
  ];

  for (const sample of samples) {
    assert.equal(
      FestivalHubMerkleEngine.sha256(sample),
      nodeSha256Hex(Buffer.from(sample, 'utf8'))
    );
  }
});

test('computes exact balanced binary Merkle tree for 4 leaves matching reference hashes', () => {
  const engine = new FestivalHubMerkleEngine();
  const leaves = ['pass-alpha', 'pass-beta', 'pass-gamma', 'pass-delta'];
  const snapshot = engine.buildTree(leaves);

  const leafHashes = leaves.map(item =>
    nodeSha256Hex(Buffer.concat([Buffer.from([0x00]), Buffer.from(item, 'utf8')]))
  );
  const h01 = nodeSha256Hex(
    Buffer.concat([Buffer.from([0x01]), Buffer.from(leafHashes[0], 'hex'), Buffer.from(leafHashes[1], 'hex')])
  );
  const h23 = nodeSha256Hex(
    Buffer.concat([Buffer.from([0x01]), Buffer.from(leafHashes[2], 'hex'), Buffer.from(leafHashes[3], 'hex')])
  );
  const expectedRoot = nodeSha256Hex(
    Buffer.concat([Buffer.from([0x01]), Buffer.from(h01, 'hex'), Buffer.from(h23, 'hex')])
  );

  assert.equal(snapshot.depth, 3);
  assert.equal(snapshot.leafCount, 4);
  assert.equal(engine.getRootHash(), expectedRoot);
  assert.deepEqual(
    snapshot.levels.map(level => level.length),
    [4, 2, 1]
  );
});

test('handles single-leaf and odd-length datasets with trailing node duplication', () => {
  const singleEngine = new FestivalHubMerkleEngine();
  const singleSnapshot = singleEngine.buildTree(['solo-ticket']);
  assert.equal(singleSnapshot.depth, 1);
  assert.equal(singleEngine.getRootHash(), FestivalHubMerkleEngine.hashLeaf('solo-ticket'));

  const singleProof = singleEngine.generateProof(0);
  assert.deepEqual(singleProof, []);
  assert.equal(singleEngine.verifyProof('solo-ticket', singleProof, singleEngine.getRootHash()), true);
  assert.equal(singleEngine.verifyProof('forged-ticket', singleProof, singleEngine.getRootHash()), false);

  const oddEngine = new FestivalHubMerkleEngine();
  const oddLeaves = ['stage-1', 'stage-2', 'stage-3', 'stage-4', 'stage-5'];
  const oddSnapshot = oddEngine.buildTree(oddLeaves);
  const oddRoot = oddEngine.getRootHash();

  assert.equal(oddSnapshot.depth, 4);
  assert.deepEqual(oddSnapshot.levels.map(lvl => lvl.length), [5, 3, 2, 1]);

  for (let i = 0; i < oddLeaves.length; i++) {
    const proof = oddEngine.generateProof(i);
    assert.equal(proof.length, 3);
    assert.equal(oddEngine.verifyProof(oddLeaves[i], proof, oddRoot), true);
  }
});

test('validates input constraints and handles empty datasets cleanly', () => {
  const engine = new FestivalHubMerkleEngine();
  assert.equal(engine.getRootHash(), null);
  assert.throws(() => engine.buildTree('not-an-array'), TypeError);
  assert.throws(() => engine.generateProof(0), RangeError);

  const emptySnapshot = engine.buildTree([]);
  assert.equal(emptySnapshot.root, null);
  assert.equal(emptySnapshot.depth, 0);
  assert.equal(engine.getRootHash(), null);
  assert.equal(engine.verifyProof('anything', [], null), false);

  engine.buildTree(['leaf-0', 'leaf-1']);
  assert.throws(() => engine.generateProof(-1), RangeError);
  assert.throws(() => engine.generateProof(2), RangeError);
  assert.throws(() => engine.generateProof(0.5), RangeError);
});

test('detects tampering on leaf data, proof siblings, positions, and root hashes', () => {
  const engine = new FestivalHubMerkleEngine();
  const dataset = [
    { id: 'PW-101', gate: 'A1', tier: 'VIP' },
    { id: 'PW-102', gate: 'A2', tier: 'GA' },
    { id: 'PW-103', gate: 'B1', tier: 'CREW' },
    { id: 'PW-104', gate: 'B2', tier: 'PRESS' },
    { id: 'PW-105', gate: 'C1', tier: 'VIP' },
    { id: 'PW-106', gate: 'C2', tier: 'GA' }
  ];

  engine.buildTree(dataset);
  const root = engine.getRootHash();
  const targetIndex = 2;
  const proof = engine.generateProof(targetIndex);

  assert.equal(engine.verifyProof(dataset[targetIndex], proof, root), true);

  // Tampered leaf data
  assert.equal(engine.verifyProof({ id: 'PW-103', gate: 'B1', tier: 'ALL-ACCESS' }, proof, root), false);
  assert.equal(engine.verifyProof('PW-103', proof, root), false);

  // Tampered proof sibling hash
  const badHashProof = proof.map((step, idx) =>
    idx === 0 ? { ...step, hash: '0'.repeat(64) } : step
  );
  assert.equal(engine.verifyProof(dataset[targetIndex], badHashProof, root), false);

  // Tampered sibling position
  const swappedPosProof = proof.map((step, idx) =>
    idx === 0 ? { ...step, position: step.position === 'left' ? 'right' : 'left' } : step
  );
  assert.equal(engine.verifyProof(dataset[targetIndex], swappedPosProof, root), false);

  // Wrong root hash or malformed inputs
  const alteredRoot = (root[0] === 'a' ? 'b' : 'a') + root.slice(1);
  assert.equal(engine.verifyProof(dataset[targetIndex], proof, alteredRoot), false);
  assert.equal(engine.verifyProof(dataset[targetIndex], proof, 'invalid-root'), false);
  assert.equal(engine.verifyProof(dataset[targetIndex], null, root), false);
});

test('enforces domain separation against second-preimage node spoofing and executes sub-millisecond', () => {
  const engine = new FestivalHubMerkleEngine();
  const leaves = ['node-left', 'node-right'];
  engine.buildTree(leaves);
  const root = engine.getRootHash();

  const leftBytes = Buffer.from(FestivalHubMerkleEngine.hashLeaf('node-left'), 'hex');
  const rightBytes = Buffer.from(FestivalHubMerkleEngine.hashLeaf('node-right'), 'hex');
  const spoofedPayload = new Uint8Array(Buffer.concat([leftBytes, rightBytes]));

  // Even with an empty proof, a raw concatenation of child hashes must not equal the internal root hash
  assert.equal(engine.verifyProof(spoofedPayload, [], root), false);

  // Performance sanity check: 32-leaf tree build + proof verify runs in sub-millisecond / low-ms range
  const mediumSet = Array.from({ length: 32 }, (_, idx) => `telemetry-frame-${idx}`);
  const snapshot = engine.buildTree(mediumSet);
  const proof = engine.generateProof(17);
  const detailed = engine.verifyProofDetailed(mediumSet[17], proof, snapshot.root);

  assert.equal(detailed.valid, true);
  assert.ok(detailed.durationMs < 5, `Expected fast verification, got ${detailed.durationMs}ms`);
});
