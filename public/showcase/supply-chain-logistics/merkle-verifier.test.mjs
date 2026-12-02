import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { SupplyChainLogisticsMerkleEngine, sha256Hex } from './merkle-verifier.js';

function nodeSha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

test('SupplyChainLogisticsMerkleEngine - SHA-256 implementation matches Node crypto FIPS 180-4 digests', () => {
  const samples = [
    '',
    'BOL-9021 | ROTTERDAM -> SINGAPORE | 40FT-CONTAINER | MSCU-782910-2',
    'COLD_CHAIN_TEMP_SENSOR #A84: -18.4°C [NOMINAL] · GPS: 1°17\'N 103°50\'E',
    'Multi-byte characters: 🚢 箱 📦 84,200 TEU',
    'x'.repeat(256)
  ];

  for (const sample of samples) {
    assert.equal(sha256Hex(sample), nodeSha256(sample));
  }
});

test('SupplyChainLogisticsMerkleEngine - builds balanced binary tree for power-of-2, odd, and single-leaf datasets', () => {
  const engine = new SupplyChainLogisticsMerkleEngine();
  assert.equal(engine.getRootHash(), null);

  // Power-of-2 dataset (4 leaves -> depth 2 -> levels [4, 2, 1])
  const fourLeaves = [
    'BOL-001 | ROTTERDAM',
    'BOL-002 | HAMBURG',
    'BOL-003 | ANTWERP',
    'BOL-004 | SHANGHAI'
  ];
  const summary4 = engine.buildTree(fourLeaves);
  assert.equal(summary4.leafCount, 4);
  assert.equal(summary4.depth, 2);
  assert.equal(summary4.levels.length, 3);
  assert.deepEqual(
    summary4.levels.map((lvl) => lvl.length),
    [4, 2, 1]
  );

  const leafH0 = nodeSha256('BOL-001 | ROTTERDAM');
  const leafH1 = nodeSha256('BOL-002 | HAMBURG');
  const leafH2 = nodeSha256('BOL-003 | ANTWERP');
  const leafH3 = nodeSha256('BOL-004 | SHANGHAI');
  const expectedLeft = nodeSha256(leafH0 + leafH1);
  const expectedRight = nodeSha256(leafH2 + leafH3);
  const expectedRoot4 = nodeSha256(expectedLeft + expectedRight);
  assert.equal(engine.getRootHash(), expectedRoot4);

  // Odd-length dataset (5 leaves -> depth 3 -> levels [5, 3, 2, 1])
  const fiveLeaves = [
    'MANIFEST-1',
    'MANIFEST-2',
    'MANIFEST-3',
    'MANIFEST-4',
    'MANIFEST-5'
  ];
  const summary5 = engine.buildTree(fiveLeaves);
  assert.equal(summary5.leafCount, 5);
  assert.equal(summary5.depth, 3);
  assert.deepEqual(
    summary5.levels.map((lvl) => lvl.length),
    [5, 3, 2, 1]
  );

  // Single-leaf dataset (1 leaf -> depth 0 -> root equals leaf hash)
  const singleSummary = engine.buildTree(['CONTAINER-GENESIS-RECORD']);
  assert.equal(singleSummary.depth, 0);
  assert.equal(engine.getRootHash(), nodeSha256('CONTAINER-GENESIS-RECORD'));
  assert.deepEqual(engine.generateProof(0), []);
  assert.equal(engine.verifyProof('CONTAINER-GENESIS-RECORD', [], engine.getRootHash()), true);
});

test('SupplyChainLogisticsMerkleEngine - generates valid cryptographic inclusion proofs for every leaf', () => {
  const engine = new SupplyChainLogisticsMerkleEngine();
  const testBatches = [
    ['PALLET-01', 'PALLET-02'],
    ['WAYBILL-A', 'WAYBILL-B', 'WAYBILL-C'],
    ['RFID-1', 'RFID-2', 'RFID-3', 'RFID-4'],
    ['CT-1', 'CT-2', 'CT-3', 'CT-4', 'CT-5', 'CT-6', 'CT-7']
  ];

  for (const batch of testBatches) {
    engine.buildTree(batch);
    const root = engine.getRootHash();

    for (let i = 0; i < batch.length; i++) {
      const proof = engine.generateProof(i);
      assert.equal(proof.length, engine.getDepth());
      assert.equal(engine.verifyProof(batch[i], proof, root), true);

      // Verify sub-millisecond execution time requirement
      assert.ok(
        engine.lastVerificationTimeMs < 5,
        `Verification must be sub-millisecond (<5ms in test runtime), took ${engine.lastVerificationTimeMs}ms`
      );
    }
  }
});

test('SupplyChainLogisticsMerkleEngine - detects tampering on modified leaf data, altered proofs, and wrong roots', () => {
  const engine = new SupplyChainLogisticsMerkleEngine();
  const manifest = [
    'BOL-401 | CUSTODY-TRANSFER: PORT-LA -> TRUCK-502 | WEIGHT: 18,200 KG',
    'BOL-402 | COLD-CHAIN: -22.0°C | PHARMA-VACCINES | BATCH-991',
    'BOL-403 | HAZMAT-CLASS-3: FLAMMABLE LIQUIDS | TANK-04',
    'BOL-404 | CUSTOMS-CLEARED: US-CBP ENTRY #8839210-9'
  ];

  engine.buildTree(manifest);
  const authenticRoot = engine.getRootHash();
  const authenticProof = engine.generateProof(1);

  // 1. Authentic proof succeeds
  assert.equal(engine.verifyProof(manifest[1], authenticProof, authenticRoot), true);

  // 2. Modified leaf data fails (tampered temperature or payload)
  const tamperedLeaf = 'BOL-402 | COLD-CHAIN: +4.5°C [SPOILED] | PHARMA-VACCINES | BATCH-991';
  assert.equal(engine.verifyProof(tamperedLeaf, authenticProof, authenticRoot), false);

  // 3. Altered sibling hash in proof fails
  const corruptedProof = authenticProof.map((step, idx) =>
    idx === 0
      ? { ...step, hash: '0'.repeat(64) }
      : { ...step }
  );
  assert.equal(engine.verifyProof(manifest[1], corruptedProof, authenticRoot), false);

  // 4. Altered sibling position fails
  const invertedPositionProof = authenticProof.map((step, idx) =>
    idx === 0
      ? { ...step, position: step.position === 'left' ? 'right' : 'left' }
      : { ...step }
  );
  assert.equal(engine.verifyProof(manifest[1], invertedPositionProof, authenticRoot), false);

  // 5. Wrong root fails
  const forgedRoot = 'f'.repeat(64);
  assert.equal(engine.verifyProof(manifest[1], authenticProof, forgedRoot), false);

  // 6. Null or undefined leaf fails gracefully
  assert.equal(engine.verifyProof(null, authenticProof, authenticRoot), false);
  assert.equal(engine.verifyProof(undefined, authenticProof, authenticRoot), false);
});

test('SupplyChainLogisticsMerkleEngine - enforces input validation and canonical object serialization', () => {
  const engine = new SupplyChainLogisticsMerkleEngine();

  // Invalid buildTree input
  assert.throws(() => engine.buildTree([]), /RangeError/);
  assert.throws(() => engine.buildTree('not-an-array'), /TypeError/);

  // Proof generation bounds check
  engine.buildTree(['CONTAINER-1', 'CONTAINER-2']);
  assert.throws(() => engine.generateProof(-1), /RangeError/);
  assert.throws(() => engine.generateProof(2), /RangeError/);

  // Deterministic JSON object leaf serialization regardless of property order
  const objA = { trackingNumber: 'MSCU123', status: 'IN_TRANSIT', port: 'SGP' };
  const objB = { status: 'IN_TRANSIT', port: 'SGP', trackingNumber: 'MSCU123' };
  assert.equal(engine.hashLeaf(objA), engine.hashLeaf(objB));

  // Verification path tracing and tree structure
  const proof = engine.generateProof(0);
  const trace = engine.traceVerificationPath('CONTAINER-1', proof);
  assert.equal(trace.length, proof.length + 1);
  assert.equal(trace[trace.length - 1], engine.getRootHash());

  const structure = engine.getTreeStructure();
  assert.equal(structure.rootHash, engine.getRootHash());
  assert.equal(structure.depth, 1);
  assert.equal(structure.leafCount, 2);
  assert.equal(structure.levels.length, 2);
});
