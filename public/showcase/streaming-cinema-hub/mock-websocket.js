export class StreamingCinemaHubSocketEmulator {
    constructor() {
        this.status = 'Connected';
        this.channels = new Map();
        this.latencyMs = 24;
        this.reconnectAttempts = 0;
        this.lastHeartbeat = Date.now();
    }

    subscribe(channel, handler) {
        if (!this.channels.has(channel)) this.channels.set(channel, new Set());
        this.channels.get(channel).add(handler);
        return () => this.channels.get(channel)?.delete(handler);
    }

    publish(channel, payload) {
        if (this.status !== 'Connected') return false;
        const packet = { channel, payload, timestamp: Date.now() };
        this.channels.get(channel)?.forEach((fn) => fn(packet));
        return true;
    }

    simulateHeartbeat(timeoutMs = 5000, now = Date.now()) {
        if (now - this.lastHeartbeat > timeoutMs) {
            this.status = 'Disconnected';
            return { ok: false, status: this.status };
        }
        this.lastHeartbeat = now;
        this.latencyMs = 18 + Math.floor(Math.random() * 25);
        return { ok: true, latencyMs: this.latencyMs, status: this.status };
    }

    simulateDropout(durationMs = 200) {
        this.status = 'Disconnected';
        this.reconnectAttempts += 1;
        const backoffMs = Math.min(2000, durationMs * this.reconnectAttempts);
        setTimeout(() => { this.status = 'Reconnecting'; }, Math.floor(backoffMs / 2));
        return new Promise((resolve) => {
            setTimeout(() => {
                this.status = 'Connected';
                this.lastHeartbeat = Date.now();
                resolve({ status: this.status, backoffMs });
            }, backoffMs);
        });
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const statusBadge = document.getElementById('ws-status');
        const latencyEl = document.getElementById('ws-latency');
        const logEl = document.getElementById('ws-log');
        const sock = new StreamingCinemaHubSocketEmulator();
        const renderStatus = () => {
            statusBadge.textContent = sock.status;
            statusBadge.dataset.state = sock.status.toLowerCase();
            latencyEl.textContent = `${sock.latencyMs} ms`;
        };
        const appendLog = (pkt) => {
            const li = document.createElement('li');
            li.textContent = `[${pkt.channel}] ${JSON.stringify(pkt.payload)}`;
            logEl.prepend(li);
        };
        sock.subscribe('stream:4k', appendLog);
        sock.subscribe('subtitles:sync', appendLog);
        document.getElementById('hb-btn')?.addEventListener('click', () => { sock.simulateHeartbeat(); renderStatus(); });
        document.getElementById('drop-btn')?.addEventListener('click', async () => {
            const p = sock.simulateDropout(400);
            renderStatus();
            setTimeout(renderStatus, 220);
            await p;
            renderStatus();
            sock.publish('stream:4k', { frame: 1024, bitrate: '28Mbps' });
        });
        renderStatus();
        sock.publish('stream:4k', { status: 'ready' });
    });
}