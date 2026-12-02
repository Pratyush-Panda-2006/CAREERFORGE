import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { StreamingCinemaHubSocketEmulator } from './mock-websocket.js';

describe('StreamingCinemaHubSocketEmulator', () => {
    it('multiplexes channel subscriptions cleanly', () => {
        const sock = new StreamingCinemaHubSocketEmulator();
        const a = [];
        const b = [];
        sock.subscribe('stream:4k', (p) => a.push(p.payload));
        sock.subscribe('stream:4k', (p) => b.push(p.payload));
        sock.publish('stream:4k', { fps: 60 });
        assert.deepEqual(a, [{ fps: 60 }]);
        assert.deepEqual(b, [{ fps: 60 }]);
    });

    it('detects heartbeat timeouts and recovers with reconnection backoff', async () => {
        const sock = new StreamingCinemaHubSocketEmulator();
        const hb = sock.simulateHeartbeat(100, sock.lastHeartbeat + 500);
        assert.equal(hb.ok, false);
        assert.equal(sock.status, 'Disconnected');

        const res = await sock.simulateDropout(20);
        assert.equal(res.status, 'Connected');
        assert.equal(res.backoffMs, 20);
    });
});