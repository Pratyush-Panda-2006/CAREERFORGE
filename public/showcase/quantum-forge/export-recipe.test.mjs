import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumForgeReceiptGenerator } from './export-receipt.js';

function createMockCtx() {
    const rects = [];
    return {
        rects,
        canvas: { width: 420, height: 520, toDataURL: (t) => `data:${t};base64,MOCK` },
        fillRect(x, y, w, h) { rects.push({ x, y, w, h }); },
        fillText() { },
    };
}

describe('QuantumForgeReceiptGenerator', () => {
    it('renders within canvas coordinate bounds', () => {
        const ctx = createMockCtx();
        const gen = new QuantumForgeReceiptGenerator(ctx.canvas);
        const out = gen.renderCanvas(ctx, { title: 'QPU Run', sampleId: 'QF' });
        assert.equal(out.width, 420);
        assert.ok(out.barcode.endX < out.width);
    });

    it('calculates barcode parity accurately and generates data URL', () => {
        const ctx = createMockCtx();
        const gen = new QuantumForgeReceiptGenerator(ctx.canvas);
        assert.equal(gen.computeBarcodeParity('AA'), 0);
        assert.equal(gen.computeBarcodeParity('AB'), 1);
        assert.equal(gen.downloadBlob('test.png'), 'data:image/png;base64,MOCK');
    });
});