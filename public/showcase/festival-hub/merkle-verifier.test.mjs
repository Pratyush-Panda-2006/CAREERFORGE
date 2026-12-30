import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { FestivalHubMerkleEngine } from './merkle-verifier.js';

const hash = (data) => createHash('sha256').update(data).digest('hex');
const leafHash = (value) => hash(Buffer.concat([Buffer.from([0]), Buffer.from(value)]));
const branchHash = (left, right) => hash(Buffer.concat([Buffer.from([1]), Buffer.from(left, 'hex'), Buffer.from(right, 'hex')]));

test('buildTree calculates expected parent hashes and balanced odd-width levels', async () => {
  const engine = new FestivalHubMerkleEngine();
  const root = await engine.buildTree(['a', 'b', 'c', 'd', 'e']);
  const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map(leafHash);
  const first = [branchHash(a, b), branchHash(c, d), branchHash(e, e)];
  const second = [branchHash(first[0], first[1]), branchHash(first[2], first[2])];
  assert.equal(root, branchHash(second[0], second[1]));
  assert.deepEqual(engine.getLevels().map((level) => level.length), [5, 3, 2, 1]);
  assert.equal(engine.getLeafCount(), 5);
});

test('generated audit paths verify every leaf, including duplicated odd nodes', async () => {
  const engine = new FestivalHubMerkleEngine();
  const items = ['gate', 'stage', 'food', 'shuttle', 'medical'];
  const root = await engine.buildTree(items);
  for (const [index, item] of items.entries()) {
    const proof = engine.generateProof(index);
    assert.equal(proof.index, index);
    assert.equal(await engine.verifyProof(item, proof, root), true);
  }
  assert.equal(engine.generateProof(4).steps[0].hash, leafHash('medical'));
});

test('changed leaf content fails verification against the committed root', async () => {
  const engine = new FestivalHubMerkleEngine();
  const root = await engine.buildTree(['gate open', 'show starts', 'shuttle departs']);
  const proof = engine.generateProof(1);
  assert.equal(await engine.verifyProof('show starts', proof, root), true);
  assert.equal(await engine.verifyProof('show starts later', proof, root), false);
});

test('empty and single-record trees have valid root behavior', async () => {
  const engine = new FestivalHubMerkleEngine();
  assert.equal(await engine.buildTree([]), null);
  assert.equal(engine.getRootHash(), null);
  await engine.buildTree(['only record']);
  assert.equal(engine.getRootHash(), leafHash('only record'));
  assert.deepEqual(engine.generateProof(0).steps, []);
  assert.equal(await engine.verifyProof('only record', engine.generateProof(0), engine.getRootHash()), true);
});

test('proof indices, root hashes, and sibling path entries are validated', async () => {
  const engine = new FestivalHubMerkleEngine();
  await engine.buildTree(['a', 'b']);
  assert.throws(() => engine.generateProof(-1), RangeError);
  assert.throws(() => engine.generateProof(2), RangeError);
  assert.equal(await engine.verifyProof('a', { steps: [{ hash: 'invalid', position: 'right' }] }, engine.getRootHash()), false);
  assert.equal(await engine.verifyProof('a', [], 'bad-root'), false);
});

test('object leaf values are serialized consistently for build and proof verification', async () => {
  const engine = new FestivalHubMerkleEngine();
  const value = { booth: 'north', capacity: 120 };
  const root = await engine.buildTree([value]);
  assert.equal(root, leafHash('{"booth":"north","capacity":120}'));
  assert.equal(await engine.verifyProof(value, engine.generateProof(0), root), true);
});
