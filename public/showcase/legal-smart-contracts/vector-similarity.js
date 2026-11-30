function escapeHtml(value) {
    return String(value)
        .replaceAll('&', '&')
        .replaceAll('<', '<')
        .replaceAll('>', '>')
        .replaceAll('"', '"')
        .replaceAll("'", ''');
}

export class LegalSmartContractsVectorIndex {
    constructor() {
        this.entries = [];
    }

    addVector(id, vector, metadata = {}) {
        if (!Array.isArray(vector) || vector.length === 0) {
            throw new Error('Vector must be a non-empty numeric array.');
        }
        const numeric = vector.map((n) => Number(n) || 0);
        const record = { id: String(id), vector: numeric, metadata };
        const existingIdx = this.entries.findIndex((e) => e.id === record.id);
        if (existingIdx >= 0) {
            this.entries[existingIdx] = record;
        } else {
            this.entries.push(record);
        }
        return record;
    }

    cosineSimilarity(vA, vB) {
        const len = Math.min(vA.length, vB.length);
        if (len === 0) return 0;
        let dot = 0;
        let normA = 0;
        let normB = 0;
        for (let i = 0; i < len; i++) {
            dot += vA[i] * vB[i];
            normA += vA[i] * vA[i];
            normB += vB[i] * vB[i];
        }
        const denom = Math.sqrt(normA) * Math.sqrt(normB);
        return denom === 0 ? 0 : Number((dot / denom).toFixed(4));
    }

    euclideanDistance(vA, vB) {
        const len = Math.min(vA.length, vB.length);
        let sumSq = 0;
        for (let i = 0; i < len; i++) {
            const diff = vA[i] - vB[i];
            sumSq += diff * diff;
        }
        return Number(Math.sqrt(sumSq).toFixed(4));
    }

    queryTopK(targetVector, k = 3, options = {}) {
        const metric = options.metric === 'euclidean' ? 'euclidean' : 'cosine';
        const threshold = Number.isFinite(options.threshold) ? options.threshold : 0;
        const limit = Math.max(1, Number(k) || 3);

        const scored = this.entries.map((entry) => {
            const cos = this.cosineSimilarity(targetVector, entry.vector);
            const dist = this.euclideanDistance(targetVector, entry.vector);
            const score = metric === 'euclidean' ? Number((1 / (1 + dist)).toFixed(4)) : cos;
            return {
                id: entry.id,
                score,
                distance: dist,
                vector: entry.vector,
                metadata: entry.metadata,
            };
        });

        return scored
            .filter((item) => item.score >= threshold)
            .sort((a, b) => b.score - a.score)
            .slice(0, limit);
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const queryIn = document.getElementById('query-vector');
        const threshSlider = document.getElementById('threshold-slider');
        const threshOut = document.getElementById('threshold-value');
        const kInput = document.getElementById('topk-input');
        const metricSelect = document.getElementById('metric-select');
        const resultsBody = document.getElementById('results-body');
        const chipsOut = document.getElementById('query-chips');

        if (!queryIn || !resultsBody) return;

        const index = new LegalSmartContractsVectorIndex();
        index.addVector('CLAUSE-ESCROW-01', [0.89, 0.42, 0.94, 0.71], { category: 'Escrow Release', risk: 'Low' });
        index.addVector('CLAUSE-INDEMNITY-04', [0.92, 0.88, 0.35, 0.64], { category: 'Indemnification', risk: 'Medium' });
        index.addVector('CLAUSE-ARB-07', [0.55, 0.48, 0.61, 0.95], { category: 'Arbitration', risk: 'Low' });
        index.addVector('CLAUSE-PENALTY-02', [0.84, 0.79, 0.72, 0.58], { category: 'SLA Penalty', risk: 'High' });
        index.addVector('CLAUSE-FORCE-09', [0.31, 0.67, 0.44, 0.82], { category: 'Force Majeure', risk: 'Medium' });

        const dimLabels = ['Liability', 'Indemnity', 'Escrow', 'Jurisdiction'];

        function render() {
            const target = queryIn.value
                .split(',')
                .map((s) => Number(s.trim()))
                .filter((n) => Number.isFinite(n));

            const threshold = Number(threshSlider?.value || 0);
            if (threshOut) threshOut.textContent = `${Math.round(threshold * 100)}%`;

            if (chipsOut) {
                chipsOut.innerHTML = target
                    .map(
                        (val, idx) =>
                            `<span class="dim-chip"><em>${dimLabels[idx] || `D${idx + 1}`}</em><strong>${val.toFixed(2)}</strong></span>`
                    )
                    .join('');
            }

            if (target.length === 0) {
                resultsBody.innerHTML = '<tr><td colspan="5" class="empty-row">Enter comma-separated numeric dimensions.</td></tr>';
                return;
            }

            const matches = index.queryTopK(target, Number(kInput?.value || 3), {
                metric: metricSelect?.value || 'cosine',
                threshold,
            });

            if (matches.length === 0) {
                resultsBody.innerHTML = '<tr><td colspan="5" class="empty-row">No clauses meet the similarity threshold.</td></tr>';
                return;
            }

            resultsBody.innerHTML = matches
                .map((m, rank) => {
                    const pct = Math.max(0, Math.min(100, Math.round(m.score * 100)));
                    return `
            <tr>
              <td><span class="rank-pill">#${rank + 1}</span></td>
              <td><strong>${escapeHtml(m.id)}</strong></td>
              <td>${escapeHtml(m.metadata.category || '—')} (${escapeHtml(m.metadata.risk || '—')})</td>
              <td>
                <div class="sim-cell">
                  <div class="sim-track"><div class="sim-fill" style="width:${pct}%"></div></div>
                  <span>${pct}%</span>
                </div>
              </td>
              <td><code>${m.distance.toFixed(3)}</code></td>
            </tr>`;
                })
                .join('');
        }

        queryIn.addEventListener('input', render);
        threshSlider?.addEventListener('input', render);
        kInput?.addEventListener('input', render);
        metricSelect?.addEventListener('change', render);
        render();
    });
}