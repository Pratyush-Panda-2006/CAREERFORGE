export class PetAdoptionHavenStateDebugger {
    constructor() {
        this.snapshots = [];
        this.currentIndex = -1;
    }

    recordSnapshot(action, state) {
        const cloned = structuredClone(state);
        this.snapshots = this.snapshots.slice(0, this.currentIndex + 1);
        const entry = { index: this.snapshots.length, action, state: cloned, timestamp: Date.now() };
        this.snapshots.push(entry);
        this.currentIndex = this.snapshots.length - 1;
        return entry;
    }

    jumpToStep(index) {
        if (!Number.isInteger(index) || index < 0 || index >= this.snapshots.length) {
            throw new RangeError(`Step index ${index} out of bounds.`);
        }
        this.currentIndex = index;
        return structuredClone(this.snapshots[index]);
    }

    computeDiff(s1 = {}, s2 = {}) {
        const keys = new Set([...Object.keys(s1), ...Object.keys(s2)]);
        const diff = {};
        for (const key of keys) {
            if (!(key in s1)) diff[key] = { type: 'added', from: undefined, to: s2[key] };
            else if (!(key in s2)) diff[key] = { type: 'removed', from: s1[key], to: undefined };
            else if (JSON.stringify(s1[key]) !== JSON.stringify(s2[key])) {
                diff[key] = { type: 'changed', from: s1[key], to: s2[key] };
            }
        }
        return diff;
    }

    exportReplay() {
        return JSON.stringify({ currentIndex: this.currentIndex, snapshots: this.snapshots }, null, 2);
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const scrubber = document.getElementById('scrubber');
        const historyBody = document.getElementById('history-body');
        const diffView = document.getElementById('diff-view');
        const dbg = new PetAdoptionHavenStateDebugger();
        dbg.recordSnapshot('INTAKE_PET', { availablePets: 24, pendingAdoptions: 3, fosterReady: false });
        dbg.recordSnapshot('APPROVE_HOME', { availablePets: 23, pendingAdoptions: 4, fosterReady: true });
        const render = () => {
            scrubber.max = String(Math.max(0, dbg.snapshots.length - 1));
            scrubber.value = String(dbg.currentIndex);
            historyBody.innerHTML = dbg.snapshots.map((s) => `<tr class="${s.index === dbg.currentIndex ? 'active' : ''}"><td>#${s.index}</td><td>${s.action}</td></tr>`).join('');
            const prev = dbg.currentIndex > 0 ? dbg.snapshots[dbg.currentIndex - 1].state : {};
            const curr = dbg.snapshots[dbg.currentIndex]?.state || {};
            const diff = dbg.computeDiff(prev, curr);
            diffView.innerHTML = Object.entries(diff).map(([k, v]) => `<div><strong>${k}</strong>: <span class="diff-del">${JSON.stringify(v.from)}</span> <span class="diff-add">${JSON.stringify(v.to)}</span></div>`).join('') || 'No changes';
        };
        scrubber?.addEventListener('input', () => { dbg.jumpToStep(Number(scrubber.value)); render(); });
        document.getElementById('export-btn')?.addEventListener('click', () => { diffView.textContent = dbg.exportReplay(); });
        render();
    });
}