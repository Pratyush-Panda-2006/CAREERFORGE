import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MusicDawStudioSocketEmulator } from './mock-websocket.js';

describe('MusicDawStudioSocketEmulator', () => {
    it('multiplexes channel subscriptions cleanly', () => {
        const sock = new MusicDawStudioSocketEmulator();
        const a = [];
        const b = [];
        sock.subscribe('midi:clock', (p) => a.push(p.payload));
        sock.subscribe('midi:clock', (p) => b.push(p.payload));
        sock.publish('midi:clock', { bpm: 128 });
        assert.deepEqual(a, [{ bpm: 128 }]);
        assert.deepEqual(b, [{ bpm: 128 }]);
    });

    it('detects heartbeat timeouts and recovers with reconnection backoff', async () => {
        const sock = new MusicDawStudioSocketEmulator();
        const hb = sock.simulateHeartbeat(100, sock.lastHeartbeat + 500);
        assert.equal(hb.ok, false);
        assert.equal(sock.status, 'Disconnected');

        const res = await sock.simulateDropout(20);
        assert.equal(res.status, 'Connected');
        assert.equal(res.backoffMs, 20);
    });
});