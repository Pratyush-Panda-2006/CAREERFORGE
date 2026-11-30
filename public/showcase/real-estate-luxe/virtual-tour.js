export class RealEstateLuxeTourGuide {
    constructor(storageKey = 'real_estate_luxe_tour_done') {
        this.storageKey = storageKey;
        this.steps = [];
        this.currentStep = 0;
        this.active = false;
        this.completed = typeof localStorage !== 'undefined' && localStorage.getItem(storageKey) === 'true';
    }

    startTour(steps = []) {
        this.steps = steps;
        this.currentStep = 0;
        this.active = steps.length > 0;
        return this.steps[0] || null;
    }

    nextStep() {
        if (this.currentStep >= this.steps.length - 1) {
            this.completed = true;
            this.active = false;
            if (typeof localStorage !== 'undefined') localStorage.setItem(this.storageKey, 'true');
            return null;
        }
        this.currentStep += 1;
        return this.steps[this.currentStep];
    }

    prevStep() {
        this.currentStep = Math.max(0, this.currentStep - 1);
        return this.steps[this.currentStep] || null;
    }

    calculateTooltipCoords(targetEl, viewport = { width: 1280, height: 720 }, tip = { width: 260, height: 110 }) {
        const rect = targetEl?.getBoundingClientRect?.() || { top: 40, left: 40, bottom: 100, right: 200 };
        const left = Math.max(12, Math.min(rect.left, viewport.width - tip.width - 12));
        const top = rect.bottom + tip.height + 16 <= viewport.height ? rect.bottom + 12 : Math.max(12, rect.top - tip.height - 12);
        return { top: Math.round(top), left: Math.round(left) };
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const scrim = document.getElementById('tour-scrim');
        const tip = document.getElementById('tour-tooltip');
        const tipText = document.getElementById('tour-text');
        const dots = document.getElementById('tour-dots');
        const tour = new RealEstateLuxeTourGuide();
        const steps = [
            { id: 'penthouse-card', text: 'Step 1: Panoramic Skyline Penthouse View' },
            { id: 'floorplan-card', text: 'Step 2: Interactive 3D Marble Floorplan' },
            { id: 'concierge-card', text: 'Step 3: Private Viewing Concierge' },
        ];
        const render = () => {
            document.querySelectorAll('.tour-highlight').forEach((el) => el.classList.remove('tour-highlight'));
            if (!tour.active) { scrim.hidden = true; tip.hidden = true; return; }
            scrim.hidden = false; tip.hidden = false;
            const step = steps[tour.currentStep];
            const target = document.getElementById(step.id);
            target?.classList.add('tour-highlight');
            const { top, left } = tour.calculateTooltipCoords(target, { width: window.innerWidth, height: window.innerHeight });
            tip.style.top = `${top}px`; tip.style.left = `${left}px`;
            tipText.textContent = step.text;
            dots.innerHTML = steps.map((_, i) => `<span class="dot ${i === tour.currentStep ? 'is-active' : ''}"></span>`).join('');
        };
        document.getElementById('start-tour-btn')?.addEventListener('click', () => { tour.startTour(steps); render(); });
        document.getElementById('next-step-btn')?.addEventListener('click', () => { tour.nextStep(); render(); });
        document.getElementById('prev-step-btn')?.addEventListener('click', () => { tour.prevStep(); render(); });
        document.getElementById('skip-tour-btn')?.addEventListener('click', () => { tour.active = false; tour.completed = true; render(); });
    });
}