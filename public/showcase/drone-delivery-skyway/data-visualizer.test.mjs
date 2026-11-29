import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DroneDeliverySkywayRadarChart } from './data-visualizer.js';

describe('DroneDeliverySkywayRadarChart', () => {
    it('converts polar coordinates to cartesian accurately', () => {
        const chart = new DroneDeliverySkywayRadarChart(100, 100, 100);
        assert.deepEqual(chart.polarToCartesian(50, 0), { x: 150, y: 100 });
        assert.deepEqual(chart.polarToCartesian(50, Math.PI / 2), { x: 100, y: 150 });
    });

    it('normalizes and formats SVG polygon point strings', () => {
        const chart = new DroneDeliverySkywayRadarChart(100, 100, 100);
        const pts = chart.generatePolygonPoints([100, 150, -10, 50]);
        assert.equal(pts.split(' ').length, 4);
        assert.equal(pts, '100,0 200,100 100,100 50,100');
    });

    it('computes enclosed polygon area precisely', () => {
        const chart = new DroneDeliverySkywayRadarChart(100, 100, 100);
        const area = chart.computeEnclosedArea([100, 100, 100, 100]);
        assert.equal(area, 20000);
    });
});