import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EcommerceStoreMerkleEngine } from './merkle-verifier.js';

describe('EcommerceStoreMerkleEngine', () => {
    it('builds a binary Merkle tree with expected level counts and root hash', () => {
        const engine = new EcommerceStoreMerkleEngine();
        const levels = engine.buildTree(['order-1', 'order-2', 'order-3', 'order-4']);

        assert.equal(levels.length, 3);
        assert.equal(levels[0].length, 4);
        assert.equal(levels[1].length, 2);
        assert.equal(levels[2].length, 1);
        assert.equal(engine.getRootHash().length, 64);
    });

    it('validates authentic leaf proofs against the root hash', () => {
        const engine = new EcommerceStoreMerkleEngine();
        const orders = ['ORDER-901:$149', 'ORDER-902:$89', 'ORDER-903:$210'];
        engine.buildTree(orders);

        const root = engine.getRootHash();
        const proof = engine.generateProof(1);

        assert.equal(engine.verifyProof('ORDER-902:$89', proof, root), true);
    });

    it('detects tampering when leaf data is modified', () => {
        const engine = new EcommerceStoreMerkleEngine();
        engine.buildTree(['ORDER-901:$149', 'ORDER-902:$89', 'ORDER-903:$210', 'ORDER-904:$45']);

        const root = engine.getRootHash();
        const proof = engine.generateProof(0);

        assert.equal(engine.verifyProof('ORDER-901:$999', proof, root), false);
    });
});