export class QuantumForgeReceiptGenerator {
    constructor(canvas = null) {
        this.canvas = canvas;
    }

    computeBarcodeParity(code = '') {
        const sum = Array.from(String(code)).reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
        return sum % 2;
    }

    drawBarcode(ctx, code = 'QF-001', x = 40, y = 380) {
        const chars = Array.from(String(code));
        const parity = this.computeBarcodeParity(code);
        let cursorX = x;
        ctx.fillStyle = '#0f172a';
        for (let i = 0; i < chars.length; i++) {
            const width = (chars[i].charCodeAt(0) % 3) + 2;
            ctx.fillRect(cursorX, y, width, 48);
            cursorX += width + 3;
        }
        ctx.fillRect(cursorX, y, parity ? 4 : 2, 48);
        return { endX: cursorX + (parity ? 4 : 2), parity };
    }

    renderCanvas(ctx, data = {}) {
        const w = ctx.canvas?.width || 420;
        const h = ctx.canvas?.height || 520;
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 20px monospace';
        ctx.fillText(String(data.title || 'QUANTUM FORGE RECEIPT'), 32, 56);
        ctx.font = '14px monospace';
        ctx.fillText(`Run ID: ${data.sampleId || 'QPU-2026-09'}`, 32, 100);
        ctx.fillText(`Status: ${data.status || 'COHERENCE VERIFIED'}`, 32, 130);
        const barcode = this.drawBarcode(ctx, data.sampleId || 'QPU-2026-09', 32, 200);
        return { width: w, height: h, barcode };
    }

    downloadBlob(filename = 'quantum-forge-receipt.png', canvasEl = this.canvas) {
        if (!canvasEl || typeof canvasEl.toDataURL !== 'function') return null;
        const dataUrl = canvasEl.toDataURL('image/png');
        if (typeof document !== 'undefined') {
            const a = document.createElement('a');
            a.href = dataUrl;
            a.download = filename;
            a.click();
        }
        return dataUrl;
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const canvas = document.getElementById('receipt-canvas');
        const titleIn = document.getElementById('receipt-title');
        const sampleIn = document.getElementById('sample-id');
        const gen = new QuantumForgeReceiptGenerator(canvas);
        const redraw = () => gen.renderCanvas(canvas.getContext('2d'), { title: titleIn.value, sampleId: sampleIn.value });
        titleIn?.addEventListener('input', redraw);
        sampleIn?.addEventListener('input', redraw);
        document.getElementById('zoom-btn')?.addEventListener('click', () => canvas.classList.toggle('is-zoomed'));
        document.getElementById('download-btn')?.addEventListener('click', () => gen.downloadBlob(`${sampleIn.value || 'receipt'}.png`));
        redraw();
    });
}