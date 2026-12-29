const stripLeadingZeros = (value) => {
    const cleaned = String(value).replace(/^0+/, '');
    return cleaned.length ? cleaned : '0';
};

const padLeft = (value, len) => String(value).padStart(len, '0');

const appendZeros = (value, count) => {
    const base = stripLeadingZeros(value);
    if (base === '0' || count <= 0) return base;
    return base + '0'.repeat(count);
};

export class AgritechPrecisionFarmingKaratsubaEngine {
    constructor() {
        this.resetMetrics();
    }

    resetMetrics() {
        this.metrics = {
            recursiveCalls: 0,
            maxDepth: 0,
            schoolbookOps: 0,
            karatsubaBaseOps: 0,
            durationMs: 0,
            speedupRatio: 1
        };
    }

    normalize(input) {
        const raw = String(input).trim().replace(/[\s,_]/g, '');
        if (!/^\d+$/.test(raw)) {
            throw new Error('Inputs must be non-negative decimal integers.');
        }
        return stripLeadingZeros(raw);
    }

    addStrings(a, b) {
        const numA = this.normalize(a);
        const numB = this.normalize(b);
        let i = numA.length - 1;
        let j = numB.length - 1;
        let carry = 0;
        let out = '';

        while (i >= 0 || j >= 0 || carry > 0) {
            const da = i >= 0 ? numA.charCodeAt(i) - 48 : 0;
            const db = j >= 0 ? numB.charCodeAt(j) - 48 : 0;
            const sum = da + db + carry;
            out = String(sum % 10) + out;
            carry = Math.floor(sum / 10);
            i -= 1;
            j -= 1;
        }

        return stripLeadingZeros(out);
    }

    subStrings(a, b) {
        const numA = this.normalize(a);
        const numB = this.normalize(b);

        if (numA === numB) {
            return '0';
        }

        let i = numA.length - 1;
        let j = numB.length - 1;
        let borrow = 0;
        let out = '';

        while (i >= 0) {
            let da = numA.charCodeAt(i) - 48 - borrow;
            const db = j >= 0 ? numB.charCodeAt(j) - 48 : 0;
            if (da < db) {
                da += 10;
                borrow = 1;
            } else {
                borrow = 0;
            }
            out = String(da - db) + out;
            i -= 1;
            j -= 1;
        }

        return stripLeadingZeros(out);
    }

    schoolbookMultiply(a, b) {
        const n = a.length;
        const m = b.length;
        const digits = new Array(n + m).fill(0);

        for (let i = n - 1; i >= 0; i -= 1) {
            const da = a.charCodeAt(i) - 48;
            for (let j = m - 1; j >= 0; j -= 1) {
                const db = b.charCodeAt(j) - 48;
                const sum = da * db + digits[i + j + 1];
                digits[i + j + 1] = sum % 10;
                digits[i + j] += Math.floor(sum / 10);
                this.metrics.karatsubaBaseOps += 1;
            }
        }

        return stripLeadingZeros(digits.join(''));
    }

    karatsubaRecursive(a, b, depth) {
        this.metrics.recursiveCalls += 1;
        if (depth > this.metrics.maxDepth) {
            this.metrics.maxDepth = depth;
        }

        const x = stripLeadingZeros(a);
        const y = stripLeadingZeros(b);

        if (x === '0' || y === '0') {
            return '0';
        }

        const n = Math.max(x.length, y.length);
        if (n <= 16) {
            return this.schoolbookMultiply(x, y);
        }

        const m = Math.ceil(n / 2);
        const px = padLeft(x, n);
        const py = padLeft(y, n);

        const x1 = px.slice(0, n - m);
        const x0 = px.slice(n - m);
        const y1 = py.slice(0, n - m);
        const y0 = py.slice(n - m);

        const z2 = this.karatsubaRecursive(x1, y1, depth + 1);
        const z0 = this.karatsubaRecursive(x0, y0, depth + 1);
        const sumX = this.addStrings(x1, x0);
        const sumY = this.addStrings(y1, y0);
        const z1 = this.karatsubaRecursive(sumX, sumY, depth + 1);

        const mid = this.subStrings(this.subStrings(z1, z2), z0);

        const term2 = appendZeros(z2, 2 * m);
        const term1 = appendZeros(mid, m);
        return this.addStrings(this.addStrings(term2, term1), z0);
    }

    multiplyKaratsuba(a, b) {
        const cleanA = this.normalize(a);
        const cleanB = this.normalize(b);

        this.resetMetrics();
        this.metrics.schoolbookOps = cleanA.length * cleanB.length;

        const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const product = this.karatsubaRecursive(cleanA, cleanB, 1);
        const end = typeof performance !== 'undefined' ? performance.now() : Date.now();

        this.metrics.durationMs = Number((end - start).toFixed(3));
        const denom = Math.max(1, this.metrics.karatsubaBaseOps);
        this.metrics.speedupRatio = Number((this.metrics.schoolbookOps / denom).toFixed(2));

        return product;
    }

    getMetrics() {
        return { ...this.metrics };
    }
}

const randomDigits = (length = 128) => {
    let out = String(1 + Math.floor(Math.random() * 9));
    for (let i = 1; i < length; i += 1) {
        out += String(Math.floor(Math.random() * 10));
    }
    return out;
};

const chunkDigits = (numStr, size = 8) => {
    const clean = stripLeadingZeros(numStr);
    const chunks = [];
    for (let i = clean.length; i > 0; i -= size) {
        chunks.unshift(clean.slice(Math.max(0, i - size), i));
    }
    return chunks;
};

if (typeof document !== 'undefined') {
    const engine = new AgritechPrecisionFarmingKaratsubaEngine();

    const inputA = document.getElementById('input-a');
    const inputB = document.getElementById('input-b');
    const lenA = document.getElementById('len-a');
    const lenB = document.getElementById('len-b');
    const randomBtn = document.getElementById('random-128-btn');
    const computeBtn = document.getElementById('compute-btn');
    const errorBox = document.getElementById('error-box');
    const productOut = document.getElementById('product-output');
    const productLen = document.getElementById('product-length');
    const callsEl = document.getElementById('metric-calls');
    const depthEl = document.getElementById('metric-depth');
    const timeEl = document.getElementById('metric-time');
    const speedupEl = document.getElementById('metric-speedup');
    const schoolbookOpsEl = document.getElementById('schoolbook-ops');
    const karatsubaOpsEl = document.getElementById('karatsuba-ops');
    const schoolbookBar = document.getElementById('schoolbook-bar');
    const karatsubaBar = document.getElementById('karatsuba-bar');

    const renderChunks = (numStr) => {
        productOut.innerHTML = '';
        const chunks = chunkDigits(numStr, 8);
        const fragment = document.createDocumentFragment();
        chunks.forEach((chunk) => {
            const span = document.createElement('span');
            span.className = 'digit-chunk';
            span.textContent = chunk;
            fragment.appendChild(span);
        });
        productOut.appendChild(fragment);
        productLen.textContent = `${stripLeadingZeros(numStr).length} digits`;
    };

    const run = () => {
        try {
            const a = engine.normalize(inputA.value);
            const b = engine.normalize(inputB.value);
            lenA.textContent = `${a.length} digits`;
            lenB.textContent = `${b.length} digits`;

            const product = engine.multiplyKaratsuba(a, b);
            const m = engine.getMetrics();

            errorBox.hidden = true;
            errorBox.textContent = '';
            renderChunks(product);

            callsEl.textContent = m.recursiveCalls.toLocaleString();
            depthEl.textContent = `Depth ${m.maxDepth}`;
            timeEl.textContent = `${m.durationMs.toFixed(2)} ms`;
            speedupEl.textContent = `${m.speedupRatio.toFixed(2)}×`;

            schoolbookOpsEl.textContent = `${m.schoolbookOps.toLocaleString()} mul ops`;
            karatsubaOpsEl.textContent = `${m.karatsubaBaseOps.toLocaleString()} mul ops`;

            const maxOps = Math.max(1, m.schoolbookOps, m.karatsubaBaseOps);
            schoolbookBar.style.width = `${Math.round((m.schoolbookOps / maxOps) * 100)}%`;
            karatsubaBar.style.width = `${Math.max(4, Math.round((m.karatsubaBaseOps / maxOps) * 100))}%`;
        } catch (err) {
            errorBox.hidden = false;
            errorBox.textContent = err.message;
        }
    };

    randomBtn.addEventListener('click', () => {
        inputA.value = randomDigits(128);
        inputB.value = randomDigits(128);
        run();
    });

    computeBtn.addEventListener('click', run);
    inputA.addEventListener('input', run);
    inputB.addEventListener('input', run);

    inputA.value = randomDigits(64);
    inputB.value = randomDigits(64);
    run();
}