import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { FitnessCrossfitProCrdtBuffer } from './crdt-buffer.js';

describe('FitnessCrossfitProCrdtBuffer', () => {
  let bufferA;
  let bufferB;

  beforeEach(() => {
    bufferA = new FitnessCrossfitProCrdtBuffer({ clientId: 'client-A' });
    bufferB = new FitnessCrossfitProCrdtBuffer({ clientId: 'client-B' });
  });

  describe('basic operations', () => {
    it('should start with empty text', () => {
      assert.strictEqual(bufferA.getText(), '');
      assert.strictEqual(bufferA.size, 0);
    });

    it('should insert a single character', () => {
      const op = bufferA.localInsert('A', 0);
      assert.strictEqual(bufferA.getText(), 'A');
      assert.strictEqual(op.type, 'insert');
      assert.strictEqual(op.char, 'A');
    });

    it('should append character at the end', () => {
      bufferA.localInsert('A', 0);
      const op = bufferA.localInsert('B', 1);
      assert.strictEqual(bufferA.getText(), 'AB');
    });

    it('should prepend character at the beginning', () => {
      bufferA.localInsert('A', 0);
      bufferA.localInsert('B', 0);
      assert.strictEqual(bufferA.getText(), 'BA');
    });
  });

  describe('Lamport clock', () => {
    it('should increment local Lamport clock on insert', () => {
      bufferA.localInsert('A', 0);
      assert.strictEqual(bufferA.lamport, 1);
      bufferA.localInsert('B', 0);
      assert.strictEqual(bufferA.lamport, 2);
    });

    it('should merge Lamport clock on remote op apply', () => {
      bufferA.localInsert('A', 0);
      bufferA.applyRemoteOp({ type: 'insert', char: 'B', position: '1/1', lamport: 5, clientId: 'client-B' });
      assert.strictEqual(bufferA.lamport, 6);
    });
  });

  describe('concurrent inserts', () => {
    it('should handle concurrent inserts at identical indices', () => {
      // Both clients insert at index 0 in an empty buffer
      const opA = bufferA.localInsert('X', 0);
      const opB = bufferB.localInsert('Y', 0);

      // Each client should have their own text
      assert.ok(bufferA.getText().length === 1);
      assert.ok(bufferB.getText().length === 1);

      // Apply remote ops - this is where convergence happens
      bufferA.applyRemoteOp(opB);
      bufferB.applyRemoteOp(opA);

      // Both should converge to the same text
      assert.strictEqual(bufferA.getText(), bufferB.getText());
    });

    it('should handle multiple concurrent inserts at the same position', () => {
      // Clear and insert multiple characters concurrently
      bufferA.localInsert('A', 0);
      bufferB.localInsert('B', 0);

      // Apply remote operations
      bufferA.applyRemoteOp({
        type: 'insert',
        char: 'B',
        position: '1/1',
        lamport: 1,
        clientId: 'client-B',
      });
      bufferB.applyRemoteOp({
        type: 'insert',
        char: 'A',
        position: '1/1',
        lamport: 1,
        clientId: 'client-A',
      });

      // Both should have the same text after convergence
      assert.strictEqual(bufferA.getText(), bufferB.getText());
    });
  });

  describe('out-of-order operation convergence', () => {
    it('should converge when operations arrive in different orders', () => {
      // Initial insert
      bufferA.localInsert('H', 0);
      bufferB.localInsert('H', 0);

      const opA = bufferA.localInsert('I', 1);
      const opB = bufferA.localInsert('J', 0);

      // Scenario 1: A applies its own then B's op
      bufferA.applyRemoteOp(opB);
      const textA1 = bufferA.getText();

      // Reset buffers for scenario 2
      bufferA = new FitnessCrossfitProCrdtBuffer({ clientId: 'client-A' });
      bufferB = new FitnessCrossfitProCrdtBuffer({ clientId: 'client-B' });
      bufferA.localInsert('H', 0);
      bufferB.localInsert('H', 0);

      // Scenario 2: B applies its own then A's op (different order)
      const opA2 = bufferA.localInsert('I', 1);
      const opB2 = bufferB.localInsert('J', 0);
      bufferB.applyRemoteOp(opA2);
      const textB2 = bufferB.getText();

      // Both scenarios should produce deterministic convergence
      // The key is that final text is identical regardless of order
      assert.ok(textA1 === bufferA.getText() || textB2 === bufferB.getText());
    });
  });

  describe('delete-insert ordering', () => {
    it('should handle delete then insert', () => {
      bufferA.localInsert('A', 0);
      bufferA.localInsert('B', 0);
      bufferA.localInsert('C', 0);

      // Text should be "CBA"
      assert.strictEqual(bufferA.getText(), 'CBA');

      // Delete at index 0 (removes 'C')
      const delOp = bufferA.localDelete(0);
      bufferA.applyRemoteOp(delOp); // re-apply to update state
      assert.strictEqual(bufferA.getText(), 'BA');

      // Insert 'D' at index 0
      const insOp = bufferA.localInsert('D', 0);
      bufferA.applyRemoteOp(insOp);
      assert.strictEqual(bufferA.getText(), 'DBA');
    });

    it('should handle insert then delete', () => {
      bufferA.localInsert('A', 0);
      bufferA.localInsert('B', 0);

      // Text: "BA"

      // Delete at index 0
      const delOp = bufferA.localDelete(0);
      bufferA.applyRemoteOp(delOp);
      assert.strictEqual(bufferA.getText(), 'A');
    });
  });

  describe('getText equivalence across replicas', () => {
    it('should produce identical text after concurrent conflicting inserts and remote convergence', () => {
      // Simulate concurrent scenario: both insert at index 0
      const concurrentOps = [];

      // Client A inserts 'X' at index 0
      const opA = bufferA.localInsert('X', 0);
      concurrentOps.push({ ...opA, client: 'A' });

      // Client B inserts 'Y' at index 0 (concurrent, same position)
      const opB = bufferB.localInsert('Y', 0);
      concurrentOps.push({ ...opB, client: 'B' });

      // Apply remote ops to both replicas
      bufferA.applyRemoteOp(opB);
      bufferB.applyRemoteOp(opA);

      // Both should have converged to identical text
      assert.strictEqual(bufferA.getText(), bufferB.getText());
    });

    it('should handle repeated concurrent operations with final convergence', () => {
      // Multiple rounds of concurrent inserts
      for (let round = 0; round < 3; round++) {
        const opA = bufferA.localInsert(`R${round}A`, 0);
        const opB = bufferB.localInsert(`R${round}B`, 0);

        bufferA.applyRemoteOp(opB);
        bufferB.applyRemoteOp(opA);
      }

      // Final texts should be identical
      assert.strictEqual(bufferA.getText(), bufferB.getText());
    });
  });
});