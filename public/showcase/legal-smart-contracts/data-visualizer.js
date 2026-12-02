export class LegalSmartContractsRadarChart {
    constructor(centerX = 160, centerY = 160, maxRadius = 120) {
        this.cx = centerX;
        this.cy = centerY;
        this.maxRadius = maxRadius;
        this.lastMetrics = [];
    }

    polarToCartesian(radius, angleRad) {
        return {
            x: Number((this.cx + radius * Math.cos(angleRad)).toFixed(2)),
            y: Number((this.cy + radius * Math.sin(angleRad)).toFixed(2)),
        };
    }

    generatePolygonPoints(metrics = []) {
        this.lastMetrics = metrics;
        const count = metrics.length;
        if (count === 0) return '';
        return metrics
            .map((val, idx) => {
                const clamped = Math.max(0, Math.min(100, Number(val) || 0));
                const r = (clamped / 100) * this.maxRadius;
                const angle = (idx * 2 * Math.PI) / count - Math.PI / 2;
                const { x, y } = this.polarToCartesian(r, angle);
                return `${x},${y}`;
            })
            .join(' ');
    }

    computeEnclosedArea(metrics = this.lastMetrics) {
        const pts = this.generatePolygonPoints(metrics).split(' ').filter(Boolean).map((p) => p.split(',').map(Number));
        if (pts.length < 3) return 0;
        let sum = 0;
        for (let i = 0; i < pts.length; i++) {
            const [x1, y1] = pts[i];
            const [x2, y2] = pts[(i + 1) % pts.length];
            sum += x1 * y2 - x2 * y1;
        }
        return Number((Math.abs(sum) / 2).toFixed(2));
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const svg = document.getElementById('radar-svg');
        const sliders = Array.from(document.querySelectorAll('.metric-slider'));
        const toggleSample = document.getElementById('toggle-sample');
        const toggleBase = document.getElementById('toggle-baseline');
        const areaOut = document.getElementById('area-readout');
        const chart = new LegalSmartContractsRadarChart(160, 160, 120);
        const render = () => {
            const vals = sliders.map((s) => Number(s.value));
            const basePts = chart.generatePolygonPoints([76, 80, 72, 74, 78]);
            const samplePts = chart.generatePolygonPoints(vals);
            const area = chart.computeEnclosedArea(vals);
            if (areaOut) areaOut.textContent = `${area} px²`;
            svg.innerHTML = `<circle cx="160" cy="160" r="40" class="web-ring"/><circle cx="160" cy="160" r="80" class="web-ring"/><circle cx="160" cy="160" r="120" class="web-ring"/>${toggleBase?.checked ? `<polygon points="${basePts}" class="poly-base"/>` : ''}${toggleSample?.checked ? `<polygon points="${samplePts}" class="poly-sample"/>` : ''}`;
        };
        sliders.forEach((s) => s.addEventListener('input', render));
        toggleSample?.addEventListener('change', render);
        toggleBase?.addEventListener('change', render);
        render();
    });
}