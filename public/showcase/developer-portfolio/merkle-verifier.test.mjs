import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DeveloperPortfolioMerkleEngine } from './merkle-verifier.js';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const leafHash = (value) => sha256(Buffer.concat([Buffer.from([0]), Buffer.from(value, 'utf8')]));
const parentHash = (left, right) => sha256(Buffer.concat([Buffer.from([1]), Buffer.from(left, 'hex'), Buffer.from(right, 'hex')]));

test('buildTree returns the correct balanced binary SHA-256 tree root', async () => {
  const engine = new DeveloperPortfolioMerkleEngine();
  const leaves = ['a', 'b', 'c', 'd', 'e'];
  const root = await engine.buildTree(leaves);
  const [a, b, c, d, e] = leaves.map(leafHash);
  const level1 = [parentHash(a, b), parentHash(c, d), parentHash(e, e)];
  const level2 = [parentHash(level1[0], level1[1]), parentHash(level1[2], level1[2])];
  assert.equal(root, parentHash(level2[0], level2[1]));
  assert.deepEqual(engine.getLevels().map((level) => level.length), [5, 3, 2, 1]);
  assert.equal(engine.getLeafCount(), 5);
});

test('generated inclusion proofs verify for every leaf, including odd-level duplication', async () => {
  const engine = new DeveloperPortfolioMerkleEngine();
  const leaves = ['North', 'East', 'South', 'West', 'Center'];
  const root = await engine.buildTree(leaves);
  for (const [index, leaf] of leaves.entries()) {
    const proof = engine.generateProof(index);
    assert.equal(proof.index, index);
    assert.equal(await engine.verifyProof(leaf, proof, root), true);
  }
  assert.equal(engine.generateProof(4).steps[0].hash, leafHash('Center'));
});

test('modified leaf data is rejected against the original Merkle root', async () => {
  const engine = new DeveloperPortfolioMerkleEngine();
  const leaves = ['alpha', 'beta', 'gamma'];
  const root = await engine.buildTree(leaves);
  const proof = engine.generateProof(1);
  assert.equal(await engine.verifyProof('beta', proof, root), true);
  assert.equal(await engine.verifyProof('beta changed', proof, root), false);
});

test('empty tree and single-leaf tree have well-defined roots and proofs', async () => {
  const engine = new DeveloperPortfolioMerkleEngine();
  assert.equal(await engine.buildTree([]), null);
  assert.equal(engine.getRootHash(), null);
  await engine.buildTree(['only leaf']);
  assert.equal(engine.getRootHash(), leafHash('only leaf'));
  assert.deepEqual(engine.generateProof(0).steps, []);
  assert.equal(await engine.verifyProof('only leaf', engine.generateProof(0), engine.getRootHash()), true);
});

test('proof structure and leaf indices are validated safely', async () => {
  const engine = new DeveloperPortfolioMerkleEngine();
  await engine.buildTree(['x', 'y']);
  assert.throws(() => engine.generateProof(-1), RangeError);
  assert.throws(() => engine.generateProof(2), RangeError);
  assert.equal(await engine.verifyProof('x', { steps: [{ hash: 'bad', position: 'left' }] }, engine.getRootHash()), false);
  assert.equal(await engine.verifyProof('x', [], 'not-a-root'), false);
});

test('JSON object leaves are hashed from their serialized value', async () => {
  const engine = new DeveloperPortfolioMerkleEngine();
  const root = await engine.buildTree([{ id: 1, title: 'Guide' }]);
  assert.equal(root, leafHash('{"id":1,"title":"Guide"}'));
  assert.equal(await engine.verifyProof({ id: 1, title: 'Guide' }, engine.generateProof(0), root), true);
});
