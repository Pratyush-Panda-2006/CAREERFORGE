import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AgritechPrecisionFarmingSocketEmulator } from './mock-websocket.js';

describe('AgritechPrecisionFarmingSocketEmulator', () => {
    it('multiplexes channel subscriptions cleanly', () => {
        const sock = new AgritechPrecisionFarmingSocketEmulator();
        const a = [];
        const b = [];
        sock.subscribe('soil:moisture', (p) => a.push(p.payload));
        sock.subscribe('soil:moisture', (p) => b.push(p.payload));
        sock.publish('soil:moisture', { vwcPct: 41.2 });
        assert.deepEqual(a, [{ vwcPct: 41.2 }]);
        assert.deepEqual(b, [{ vwcPct: 41.2 }]);
    });

    it('detects heartbeat timeouts and recovers with reconnection backoff', async () => {
        const sock = new AgritechPrecisionFarmingSocketEmulator();
        const hb = sock.simulateHeartbeat(100, sock.lastHeartbeat + 500);
        assert.equal(hb.ok, false);
        assert.equal(sock.status, 'Disconnected');

        const res = await sock.simulateDropout(20);
        assert.equal(res.status, 'Connected');
        assert.equal(res.backoffMs, 20);
    });
});