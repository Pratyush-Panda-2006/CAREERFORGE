import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RealEstateLuxeTourGuide } from './virtual-tour.js';

describe('RealEstateLuxeTourGuide', () => {
    it('clamps step boundaries and persists completion flag', () => {
        const tour = new RealEstateLuxeTourGuide();
        tour.startTour([{ id: 'a' }, { id: 'b' }]);
        assert.equal(tour.prevStep().id, 'a');
        assert.equal(tour.currentStep, 0);
        assert.equal(tour.nextStep().id, 'b');
        assert.equal(tour.nextStep(), null);
        assert.equal(tour.completed, true);
        assert.equal(tour.active, false);
    });

    it('avoids viewport collisions when positioning tooltips', () => {
        const tour = new RealEstateLuxeTourGuide();
        const edgeTarget = { getBoundingClientRect: () => ({ top: 650, left: 1200, bottom: 700, right: 1270 }) };
        const coords = tour.calculateTooltipCoords(edgeTarget, { width: 1280, height: 720 }, { width: 260, height: 110 });
        assert.ok(coords.left <= 1280 - 260 - 12);
        assert.ok(coords.top <= 720 - 110 - 12);
        assert.ok(coords.top >= 12 && coords.left >= 12);
    });
});