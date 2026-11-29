import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DroneDeliverySkywayPriorityQueue } from './priority-queue.js';

describe('DroneDeliverySkywayPriorityQueue', () => {
    it('preserves min-heap priority order across Urgent, High, Normal, and Low', () => {
        const queue = new DroneDeliverySkywayPriorityQueue();
        queue.enqueue('Battery ferry', 'Low');
        queue.enqueue('Retail parcel', 'Normal');
        queue.enqueue('Medical insulin', 'Urgent');
        queue.enqueue('Pharmacy express', 'High');

        assert.equal(queue.peek().item, 'Medical insulin');
        assert.equal(queue.dequeue().priority, 'Urgent');
        assert.equal(queue.dequeue().priority, 'High');
        assert.equal(queue.dequeue().priority, 'Normal');
        assert.equal(queue.dequeue().priority, 'Low');
        assert.equal(queue.dequeue(), null);
    });

    it('maintains FIFO ordering for items with identical priorities', () => {
        const queue = new DroneDeliverySkywayPriorityQueue();
        queue.enqueue('Flight-A', 'High');
        queue.enqueue('Flight-B', 'High');
        queue.enqueue('Flight-C', 'High');

        assert.equal(queue.dequeue().item, 'Flight-A');
        assert.equal(queue.dequeue().item, 'Flight-B');
        assert.equal(queue.dequeue().item, 'Flight-C');
    });

    it('dispatches tasks at the configured rate limit and stops cleanly', async () => {
        const queue = new DroneDeliverySkywayPriorityQueue();
        queue.enqueue('Routine scan', 'Low');
        queue.enqueue('Emergency defibrillator', 'Urgent');

        const dispatched = [];
        const stop = queue.startDispatcher(30, (entry) => {
            dispatched.push(entry.item);
        });

        await new Promise((resolve) => setTimeout(resolve, 110));
        stop();

        assert.deepEqual(dispatched, ['Emergency defibrillator', 'Routine scan']);
        assert.equal(queue.size, 0);
    });
});