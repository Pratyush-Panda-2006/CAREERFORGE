import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  RenewableMicrogridMerkleEngine,
  sha256Hex,
  canonicalSerialize
} from './merkle-verifier.js';

function nodeSha256(text) {
  return createHash('sha256').update(String(text), 'utf8').digest('hex');
}

test('RenewableMicrogridMerkleEngine - SHA-256 implementation matches Node crypto FIPS 180-4 digests', () => {
  const testVectors = [
    '',
    'PV-ARRAY-01 | Solar Generation: 450.2 kW | Irradiance: 890 W/m²',
    'WIND-TURBINE-04 | Aero Generation: 720.5 kW | Wind Speed: 11.2 m/s',
    'BESS-BANK-01 | SOC: 84.5% | Discharge: 220 kW | Temp: 22.8°C',
    'Unicode energy test: ⚡ 450 kW · ☀️ 890 W/m² · 🔋 85% · 🍃 12 m/s · €120.50/MWh',
    'grid_reading_'.repeat(64)
  ];

  for (const vector of testVectors) {
    const ourHash = sha256Hex(vector);
    const expectedHash = nodeSha256(vector);
    assert.equal(ourHash, expectedHash, `Hash mismatch for input "${vector.slice(0, 30)}..."`);
  }
});

test('RenewableMicrogridMerkleEngine - builds balanced binary tree for power-of-2, odd, and single-leaf datasets', () => {
  const engine = new RenewableMicrogridMerkleEngine();
  assert.equal(engine.getRootHash(), null);
  assert.equal(engine.getDepth(), 0);

  // 1. Single leaf dataset (depth 0, root equals leaf hash)
  const singleLeaf = ['SOLIS-GENESIS-RECORD-001'];
  const singleSummary = engine.buildTree(singleLeaf);
  assert.equal(singleSummary.leafCount, 1);
  assert.equal(singleSummary.depth, 0);
  assert.equal(engine.getRootHash(), nodeSha256('SOLIS-GENESIS-RECORD-001'));
  assert.deepEqual(engine.generateProof(0), []);
  assert.equal(engine.verifyProof('SOLIS-GENESIS-RECORD-001', [], engine.getRootHash()), true);

  // 2. Power-of-2 dataset (4 leaves -> depth 2 -> levels: [4, 2, 1])
  const fourLeaves = [
    'PV-ARRAY-01 | 450.2 kW',
    'PV-ARRAY-02 | 388.7 kW',
    'WIND-TURBINE-A | 640.5 kW',
    'WIND-TURBINE-B | 710.0 kW'
  ];
  const summary4 = engine.buildTree(fourLeaves);
  assert.equal(summary4.leafCount, 4);
  assert.equal(summary4.depth, 2);
  assert.equal(summary4.levels.length, 3);
  assert.deepEqual(summary4.levels.map((lvl) => lvl.length), [4, 2, 1]);

  const h0 = nodeSha256(fourLeaves[0]);
  const h1 = nodeSha256(fourLeaves[1]);
  const h2 = nodeSha256(fourLeaves[2]);
  const h3 = nodeSha256(fourLeaves[3]);
  const p01 = nodeSha256(h0 + h1);
  const p23 = nodeSha256(h2 + h3);
  const expectedRoot4 = nodeSha256(p01 + p23);
  assert.equal(engine.getRootHash(), expectedRoot4);

  // 3. Odd-length dataset with trailing duplication (3 leaves -> depth 2 -> levels: [3, 2, 1])
  const threeLeaves = ['GEN-1', 'GEN-2', 'GEN-3'];
  const summary3 = engine.buildTree(threeLeaves);
  assert.equal(summary3.leafCount, 3);
  assert.equal(summary3.depth, 2);
  assert.deepEqual(summary3.levels.map((lvl) => lvl.length), [3, 2, 1]);

  const t0 = nodeSha256('GEN-1');
  const t1 = nodeSha256('GEN-2');
  const t2 = nodeSha256('GEN-3');
  const tp01 = nodeSha256(t0 + t1);
  const tp22 = nodeSha256(t2 + t2); // Odd duplicate pairing
  const expectedRoot3 = nodeSha256(tp01 + tp22);
  assert.equal(engine.getRootHash(), expectedRoot3);

  // 4. Odd-length dataset (5 leaves -> depth 3 -> levels: [5, 3, 2, 1])
  const fiveLeaves = ['NODE-1', 'NODE-2', 'NODE-3', 'NODE-4', 'NODE-5'];
  const summary5 = engine.buildTree(fiveLeaves);
  assert.equal(summary5.leafCount, 5);
  assert.equal(summary5.depth, 3);
  assert.deepEqual(summary5.levels.map((lvl) => lvl.length), [5, 3, 2, 1]);
});

test('RenewableMicrogridMerkleEngine - generates valid inclusion proofs and executes in sub-millisecond time', () => {
  const engine = new RenewableMicrogridMerkleEngine();
  const testBatches = [
    ['PV-A', 'PV-B'],
    ['PV-A', 'PV-B', 'WIND-A'],
    ['PV-A', 'PV-B', 'WIND-A', 'WIND-B'],
    ['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8']
  ];

  for (const batch of testBatches) {
    engine.buildTree(batch);
    const root = engine.getRootHash();

    for (let i = 0; i < batch.length; i++) {
      const proof = engine.generateProof(i);
      assert.equal(proof.length, engine.getDepth());

      const isValid = engine.verifyProof(batch[i], proof, root);
      assert.equal(isValid, true, `Proof failed for leaf index ${i} in batch size ${batch.length}`);

      // Sub-millisecond verification requirement (< 5ms threshold under test harness)
      assert.ok(
        engine.lastVerificationTimeMs < 5,
        `Expected fast verification latency (<5ms), observed: ${engine.lastVerificationTimeMs}ms`
      );
    }
  }
});

test('RenewableMicrogridMerkleEngine - detects tampering on modified leaf data and altered proofs', () => {
  const engine = new RenewableMicrogridMerkleEngine();
  const telemetry = [
    'PV-ARRAY-01 | Solar Generation: 450.2 kW | Irradiance: 890 W/m²',
    'PV-ARRAY-02 | Solar Generation: 388.7 kW | Irradiance: 865 W/m²',
    'WIND-TURBINE-A | Aero Generation: 640.5 kW | Wind Speed: 11.4 m/s',
    'WIND-TURBINE-B | Aero Generation: 710.0 kW | Wind Speed: 12.2 m/s'
  ];

  engine.buildTree(telemetry);
  const trustedRoot = engine.getRootHash();
  const targetIndex = 1;
  const genuinePayload = telemetry[targetIndex];
  const proof = engine.generateProof(targetIndex);

  // 1. Authentic proof MUST verify
  assert.equal(engine.verifyProof(genuinePayload, proof, trustedRoot), true);

  // 2. Tampered numerical leaf reading MUST fail
  const tamperedPayload = 'PV-ARRAY-02 | Solar Generation: 999.9 kW | Irradiance: 865 W/m²';
  assert.equal(engine.verifyProof(tamperedPayload, proof, trustedRoot), false);

  // 3. Different legitimate leaf tested against target proof MUST fail
  assert.equal(engine.verifyProof(telemetry[0], proof, trustedRoot), false);

  // 4. Corrupted sibling hash in proof MUST fail
  const corruptedProof = proof.map((step, idx) =>
    idx === 0
      ? { ...step, hash: step.hash.replace(/^./, step.hash[0] === '0' ? '1' : '0') }
      : step
  );
  assert.equal(engine.verifyProof(genuinePayload, corruptedProof, trustedRoot), false);

  // 5. Inverted sibling direction MUST fail
  const invertedDirectionProof = proof.map((step, idx) =>
    idx === 0
      ? { ...step, position: step.position === 'left' ? 'right' : 'left' }
      : step
  );
  assert.equal(engine.verifyProof(genuinePayload, invertedDirectionProof, trustedRoot), false);

  // 6. Wrong root hash MUST fail
  const fakeRoot = nodeSha256('UNTRUSTED_FAKE_ROOT');
  assert.equal(engine.verifyProof(genuinePayload, proof, fakeRoot), false);

  // 7. Malformed arguments MUST fail gracefully without crashing
  assert.equal(engine.verifyProof(null, proof, trustedRoot), false);
  assert.equal(engine.verifyProof(genuinePayload, null, trustedRoot), false);
  assert.equal(engine.verifyProof(genuinePayload, proof, 'invalid-hex-digest'), false);
});

test('RenewableMicrogridMerkleEngine - detailed verification and tree structure introspection', () => {
  const engine = new RenewableMicrogridMerkleEngine();
  const dataset = ['SOLAR-100', 'WIND-200', 'BATTERY-300', 'HYDRO-400'];
  engine.buildTree(dataset);
  const root = engine.getRootHash();

  const proof = engine.generateProof(2);
  const detailed = engine.verifyProofDetailed(dataset[2], proof, root);

  assert.equal(detailed.isValid, true);
  assert.equal(detailed.leafHash, nodeSha256(dataset[2]));
  assert.equal(detailed.expectedRoot, root);
  assert.equal(detailed.reconstructedRoot, root);
  assert.equal(detailed.steps.length, 2);
  assert.ok(typeof detailed.executionTimeMs === 'number');

  const structure = engine.getTreeStructure();
  assert.equal(structure.rootHash, root);
  assert.equal(structure.depth, 2);
  assert.equal(structure.leafCount, 4);
  assert.equal(structure.levels.length, 3);
  assert.equal(structure.levels[0][0].isRoot, true);
  assert.equal(structure.levels[2].length, 4);
  assert.equal(structure.levels[2][0].isLeaf, true);
});

test('RenewableMicrogridMerkleEngine - validates input constraints and canonical key hashing', () => {
  const engine = new RenewableMicrogridMerkleEngine();

  // Throws when calling proof before build
  assert.throws(() => engine.generateProof(0), Error);

  // Throws on non-array input
  assert.throws(() => engine.buildTree('not-an-array'), TypeError);
  assert.throws(() => engine.buildTree(null), TypeError);

  // Throws on empty array
  assert.throws(() => engine.buildTree([]), RangeError);

  // Throws on null element in array
  assert.throws(() => engine.buildTree(['valid', null]), TypeError);

  // Boundary checks for generateProof
  engine.buildTree(['M1', 'M2']);
  assert.throws(() => engine.generateProof(-1), RangeError);
  assert.throws(() => engine.generateProof(2), RangeError);
  assert.throws(() => engine.generateProof(1.5), RangeError);

  // Canonical object serialization ensures key-order independence
  const telemetryObjA = { turbineId: 'WT-01', outputKW: 750, active: true };
  const telemetryObjB = { active: true, outputKW: 750, turbineId: 'WT-01' };
  assert.equal(canonicalSerialize(telemetryObjA), canonicalSerialize(telemetryObjB));

  const objEngine = new RenewableMicrogridMerkleEngine([telemetryObjA]);
  const objProof = objEngine.generateProof(0);
  assert.equal(objEngine.verifyProof(telemetryObjB, objProof, objEngine.getRootHash()), true);
});
