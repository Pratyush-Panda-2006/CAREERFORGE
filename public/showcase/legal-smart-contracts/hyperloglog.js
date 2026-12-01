function fnv1a32(str) {
    let hash = 0x811c9dc5;
    const text = String(str);
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    hash ^= hash >>> 16;
    hash = Math.imul(hash, 0x85ebca6b);
    hash ^= hash >>> 13;
    hash = Math.imul(hash, 0xc2b2ae35);
    hash ^= hash >>> 16;
    return hash >>> 0;
}

export class LegalSmartContractsHyperLogLog {
    constructor(precisionBits = 6) {
        this.b = Math.max(4, Math.min(10, Number(precisionBits) || 6));
        this.m = 1 << this.b;
        this.registers = new Uint8Array(this.m);
        this.exactSet = new Set();
    }

    getAlpha() {
        if (this.m === 16) return 0.673;
        if (this.m === 32) return 0.697;
        if (this.m === 64) return 0.709;
        return 0.7213 / (1 + 1.079 / this.m);
    }

    countLeadingZeros(hash) {
        const remainingBits = 32 - this.b;
        const w = (hash << this.b) >>> 0;
        if (w === 0) return remainingBits + 1;
        return Math.min(remainingBits + 1, Math.clz32(w) + 1);
    }

    add(item) {
        const key = String(item);
        this.exactSet.add(key);

        const hash = fnv1a32(key);
        const bucketIdx = hash >>> (32 - this.b);
        const rho = this.countLeadingZeros(hash);
        if (rho > this.registers[bucketIdx]) {
            this.registers[bucketIdx] = rho;
        }
        return { bucketIdx, rho };
    }

    estimateCardinality() {
        let sum = 0;
        let zeroRegisters = 0;
        for (let i = 0; i < this.m; i++) {
            const val = this.registers[i];
            if (val === 0) zeroRegisters += 1;
            sum += Math.pow(2, -val);
        }

        let estimate = (this.getAlpha() * this.m * this.m) / sum;
        if (estimate <= 2.5 * this.m && zeroRegisters > 0) {
            estimate = this.m * Math.log(this.m / zeroRegisters);
        }
        return Math.round(estimate);
    }

    mergeRegisters(otherHLL) {
        if (!otherHLL || !otherHLL.registers || otherHLL.registers.length !== this.m) {
            throw new Error('Cannot merge HyperLogLog instances with mismatched register sizes.');
        }
        for (let i = 0; i < this.m; i++) {
            if (otherHLL.registers[i] > this.registers[i]) {
                this.registers[i] = otherHLL.registers[i];
            }
        }
        if (otherHLL.exactSet instanceof Set) {
            for (const item of otherHLL.exactSet) {
                this.exactSet.add(item);
            }
        }
        return this.estimateCardinality();
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const formEl = document.getElementById('ingest-form');
        const streamIn = document.getElementById('stream-input');
        const seedBtn = document.getElementById('seed-batch-btn');
        const estEl = document.getElementById('estimated-count');
        const exactEl = document.getElementById('exact-count');
        const errorEl = document.getElementById('error-margin');
        const gridEl = document.getElementById('register-grid');

        if (!formEl || !gridEl) return;

        const hll = new LegalSmartContractsHyperLogLog(6);
        for (let i = 1; i <= 25; i++) {
            hll.add(`0xContract_${i}`);
        }

        function render() {
            const est = hll.estimateCardinality();
            const exact = hll.exactSet.size;
            const errPct = exact > 0 ? ((Math.abs(est - exact) / exact) * 100).toFixed(2) : '0.00';

            if (estEl) estEl.textContent = String(est);
            if (exactEl) exactEl.textContent = String(exact);
            if (errorEl) errorEl.textContent = `${errPct}%`;

            gridEl.innerHTML = Array.from(hll.registers)
                .map((val, idx) => {
                    const level = Math.min(6, val);
                    return `<div class="reg-cell" data-zeros="${level}" title="Register #${idx}: rho=${val}">${val}</div>`;
                })
                .join('');
        }

        formEl.addEventListener('submit', (e) => {
            e.preventDefault();
            const raw = streamIn?.value.trim();
            if (!raw) return;
            raw
                .split(/[\s,]+/)
                .filter(Boolean)
                .forEach((token) => hll.add(token));
            if (streamIn) streamIn.value = '';
            render();
        });

        seedBtn?.addEventListener('click', () => {
            const base = hll.exactSet.size;
            for (let i = 1; i <= 40; i++) {
                hll.add(`0xContract_${base + i}`);
            }
            render();
        });

        render();
    });
}