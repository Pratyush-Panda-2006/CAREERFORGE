export class PetAdoptionHavenKaratsubaEngine {
    constructor(baseThreshold = 16) {
        this.baseThreshold = baseThreshold;
        this.metrics = {
            recursiveCalls: 0,
            maxDepth: 0,
            schoolbookOps: 0,
            karatsubaBaseOps: 0,
            speedupRatio: 1,
            digitsA: 0,
            digitsB: 0
        };
    }

    _stripZeros(str) {
        const cleaned = String(str).replace(/^0+/, '');
        return cleaned.length ? cleaned : '0';
    }

    _shiftLeft(str, zeros) {
        const clean = this._stripZeros(str);
        if (clean === '0' || zeros <= 0) return clean;
        return clean + '0'.repeat(zeros);
    }

    addStrings(a, b) {
        let i = a.length - 1;
        let j = b.length - 1;
        let carry = 0;
        const out = [];

        while (i >= 0 || j >= 0 || carry > 0) {
            const da = i >= 0 ? a.charCodeAt(i) - 48 : 0;
            const db = j >= 0 ? b.charCodeAt(j) - 48 : 0;
            const sum = da + db + carry;
            out.push(String.fromCharCode((sum % 10) + 48));
            carry = Math.floor(sum / 10);
            i -= 1;
            j -= 1;
        }

        return this._stripZeros(out.reverse().join(''));
    }

    subStrings(a, b) {
        let i = a.length - 1;
        let j = b.length - 1;
        let borrow = 0;
        const out = [];

        while (i >= 0) {
            let diff = (a.charCodeAt(i) - 48) - borrow - (j >= 0 ? b.charCodeAt(j) - 48 : 0);
            if (diff < 0) {
                diff += 10;
                borrow = 1;
            } else {
                borrow = 0;
            }
            out.push(String.fromCharCode(diff + 48));
            i -= 1;
            j -= 1;
        }

        return this._stripZeros(out.reverse().join(''));
    }

    _schoolbook(a, b) {
        const n = a.length;
        const m = b.length;
        const res = new Array(n + m).fill(0);

        for (let i = n - 1; i >= 0; i--) {
            const da = a.charCodeAt(i) - 48;
            for (let j = m - 1; j >= 0; j--) {
                const db = b.charCodeAt(j) - 48;
                const pos = i + j + 1;
                const sum = res[pos] + da * db;
                res[pos] = sum % 10;
                res[pos - 1] += Math.floor(sum / 10);
            }
        }

        this.metrics.karatsubaBaseOps += n * m;
        return this._stripZeros(res.join(''));
    }

    _karatsuba(a, b, depth) {
        this.metrics.recursiveCalls += 1;
        if (depth > this.metrics.maxDepth) {
            this.metrics.maxDepth = depth;
        }

        const x = this._stripZeros(a);
        const y = this._stripZeros(b);

        if (x === '0' || y === '0') {
            return '0';
        }

        const n = Math.max(x.length, y.length);
        if (n <= this.baseThreshold) {
            return this._schoolbook(x, y);
        }

        const half = Math.floor(n / 2);
        const px = x.padStart(n, '0');
        const py = y.padStart(n, '0');

        const high1 = px.slice(0, n - half);
        const low1 = px.slice(n - half);
        const high2 = py.slice(0, n - half);
        const low2 = py.slice(n - half);

        const z0 = this._karatsuba(low1, low2, depth + 1);
        const z1 = this._karatsuba(this.addStrings(low1, high1), this.addStrings(low2, high2), depth + 1);
        const z2 = this._karatsuba(high1, high2, depth + 1);

        const middle = this.subStrings(this.subStrings(z1, z2), z0);

        const part2 = this._shiftLeft(z2, 2 * half);
        const part1 = this._shiftLeft(middle, half);
        return this.addStrings(this.addStrings(part2, part1), z0);
    }

    multiplyKaratsuba(a, b) {
        const rawA = String(a).trim();
        const rawB = String(b).trim();
        if (!/^-?\d+$/.test(rawA) || !/^-?\d+$/.test(rawB)) {
            throw new SyntaxError('Inputs must be valid base-10 integer strings.');
        }

        const negA = rawA.startsWith('-');
        const negB = rawB.startsWith('-');
        const absA = this._stripZeros(rawA.replace(/^-/, ''));
        const absB = this._stripZeros(rawB.replace(/^-/, ''));

        this.metrics = {
            recursiveCalls: 0,
            maxDepth: 0,
            schoolbookOps: absA.length * absB.length,
            karatsubaBaseOps: 0,
            speedupRatio: 1,
            digitsA: absA.length,
            digitsB: absB.length
        };

        const mag = this._karatsuba(absA, absB, 1);
        const ops = Math.max(1, this.metrics.karatsubaBaseOps);
        this.metrics.speedupRatio = Number((this.metrics.schoolbookOps / ops).toFixed(2));

        if (mag === '0') return '0';
        return negA !== negB ? `-${mag}` : mag;
    }

    getMetrics() {
        return { ...this.metrics };
    }
}

if (typeof document !== 'undefined') {
    const engine = new PetAdoptionHavenKaratsubaEngine(16);

    const inputA = document.getElementById('int-a');
    const inputB = document.getElementById('int-b');
    const multiplyBtn = document.getElementById('multiply-btn');
    const randomBtn = document.getElementById('random-btn');
    const productOutput = document.getElementById('product-output');
    const productDigits = document.getElementById('product-digits');
    const callsEl = document.getElementById('recursive-calls');
    const depthEl = document.getElementById('max-depth');
    const schoolbookOpsEl = document.getElementById('schoolbook-ops');
    const karatsubaOpsEl = document.getElementById('karatsuba-ops');
    const speedupEl = document.getElementById('speedup-ratio');
    const speedupFill = document.getElementById('speedup-fill');
    const errorBanner = document.getElementById('error-banner');

    const randomDigits = (count = 128) => {
        let out = String(Math.floor(Math.random() * 9) + 1);
        for (let i = 1; i < count; i++) {
            out += String(Math.floor(Math.random() * 10));
        }
        return out;
    };

    const chunkDigits = (str, size = 8) => {
        const clean = str.replace(/^-/, '');
        const sign = str.startsWith('-') ? '-' : '';
        const chunks = [];
        for (let i = clean.length; i > 0; i -= size) {
            chunks.push(clean.slice(Math.max(0, i - size), i));
        }
        return { sign, chunks: chunks.reverse() };
    };

    const runMultiply = () => {
        if (errorBanner) {
            errorBanner.hidden = true;
            errorBanner.textContent = '';
        }
        try {
            const product = engine.multiplyKaratsuba(inputA.value, inputB.value);
            const metrics = engine.getMetrics();
            const { sign, chunks } = chunkDigits(product, 8);

            if (productOutput) {
                productOutput.innerHTML =
                    (sign ? `<span class="digit-chunk digit-sign">${sign}</span>` : '') +
                    chunks.map((c) => `<span class="digit-chunk">${c}</span>`).join('');
            }
            if (productDigits) {
                productDigits.textContent = `${product.replace(/^-/, '').length} digits`;
            }
            if (callsEl) callsEl.textContent = String(metrics.recursiveCalls);
            if (depthEl) depthEl.textContent = `Depth ${metrics.maxDepth}`;
            if (schoolbookOpsEl) schoolbookOpsEl.textContent = metrics.schoolbookOps.toLocaleString();
            if (karatsubaOpsEl) karatsubaOpsEl.textContent = metrics.karatsubaBaseOps.toLocaleString();
            if (speedupEl) speedupEl.textContent = `${metrics.speedupRatio}x`;
            if (speedupFill) {
                const pct = Math.min(100, Math.round((metrics.karatsubaBaseOps / Math.max(1, metrics.schoolbookOps)) * 100));
                speedupFill.style.width = `${pct}%`;
            }
        } catch (err) {
            if (errorBanner) {
                errorBanner.hidden = false;
                errorBanner.textContent = err.message;
            }
        }
    };

    if (randomBtn) {
        randomBtn.addEventListener('click', () => {
            inputA.value = randomDigits(128);
            inputB.value = randomDigits(128);
            runMultiply();
        });
    }

    if (multiplyBtn) {
        multiplyBtn.addEventListener('click', runMultiply);
    }

    inputA.value = '48291038475619283746501928374651928374651928374651';
    inputB.value = '91827364550192837465019283746519283746519283746519';
    runMultiply();
}