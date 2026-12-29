const COMMON_WORDS = [
    'password', 'qwerty', 'admin', 'welcome', 'freight', 'supply',
    'logistics', 'cargo', 'letmein', 'iloveyou', '123456', 'pass123'
];

const SEQUENCES = [
    '0123456789',
    'abcdefghijklmnopqrstuvwxyz',
    'qwertyuiop',
    'asdfghjkl',
    'zxcvbnm'
];

const TIER_META = [
    { level: 0, label: 'Empty', className: 'tier-0' },
    { level: 1, label: 'Very Weak', className: 'tier-1' },
    { level: 2, label: 'Weak', className: 'tier-2' },
    { level: 3, label: 'Fair', className: 'tier-3' },
    { level: 4, label: 'Strong', className: 'tier-4' },
    { level: 5, label: 'Very Strong', className: 'tier-5' }
];

export class SupplyChainLogisticsPasswordMeter {
    constructor(guessesPerSecond = 1e10) {
        this.guessesPerSecond = guessesPerSecond;
    }

    getCharsetSize(pwd) {
        let pool = 0;
        if (/[a-z]/.test(pwd)) pool += 26;
        if (/[A-Z]/.test(pwd)) pool += 26;
        if (/[0-9]/.test(pwd)) pool += 10;
        if (/[^a-zA-Z0-9\s]/.test(pwd)) pool += 32;
        if (/\s/.test(pwd)) pool += 1;
        return pool;
    }

    detectWeakPatterns(pwd) {
        if (typeof pwd !== 'string' || !pwd.length) {
            return [];
        }

        const findings = [];
        const lower = pwd.toLowerCase();

        for (const word of COMMON_WORDS) {
            if (lower.includes(word)) {
                findings.push(`Contains common word or token "${word}".`);
                break;
            }
        }

        if (/(.)\1{2,}/.test(pwd)) {
            findings.push('Contains 3 or more repeated consecutive characters.');
        }

        for (let i = 0; i <= lower.length - 4; i += 1) {
            const slice = lower.slice(i, i + 4);
            const reversed = slice.split('').reverse().join('');
            if (SEQUENCES.some((seq) => seq.includes(slice) || seq.includes(reversed))) {
                findings.push(`Contains predictable sequence "${slice}".`);
                break;
            }
        }

        if (/(19|20)\d{2}/.test(pwd)) {
            findings.push('Contains a calendar year pattern.');
        }

        return findings;
    }

    computeEntropyBits(pwd) {
        if (typeof pwd !== 'string' || !pwd.length) {
            return 0;
        }
        const pool = this.getCharsetSize(pwd);
        if (pool <= 0) {
            return 0;
        }
        const rawBits = pwd.length * Math.log2(pool);
        const patterns = this.detectWeakPatterns(pwd);
        const penalty = Math.min(rawBits * 0.55, patterns.length * 14);
        return Number(Math.max(0, rawBits - penalty).toFixed(1));
    }

    estimateCrackTime(bits) {
        const entropy = Number(bits);
        if (!Number.isFinite(entropy) || entropy <= 0) {
            return 'Instant';
        }

        const seconds = Math.pow(2, entropy) / this.guessesPerSecond;
        if (seconds < 0.01) return 'Instant';
        if (seconds < 60) return `${Math.max(1, Math.round(seconds))} sec`;
        const minutes = seconds / 60;
        if (minutes < 60) return `${Math.round(minutes)} min`;
        const hours = minutes / 60;
        if (hours < 24) return `${Math.round(hours)} hr`;
        const days = hours / 24;
        if (days < 365) return `${Math.round(days)} days`;
        const years = days / 365;
        if (years < 1000) return `${Math.round(years)} years`;
        if (years < 1e6) return `${Math.round(years / 1000)}K years`;
        if (years < 1e9) return `${Math.round(years / 1e6)}M years`;
        return 'Centuries+';
    }

    getTier(bits, pwd) {
        if (!pwd || !pwd.length) return TIER_META[0];
        if (bits < 28) return TIER_META[1];
        if (bits < 42) return TIER_META[2];
        if (bits < 58) return TIER_META[3];
        if (bits < 78) return TIER_META[4];
        return TIER_META[5];
    }

    evaluate(pwd) {
        const value = typeof pwd === 'string' ? pwd : '';
        const bits = this.computeEntropyBits(value);
        const warnings = this.detectWeakPatterns(value);
        const crackTime = this.estimateCrackTime(bits);
        const tier = this.getTier(bits, value);

        const criteria = {
            length: value.length >= 12,
            lower: /[a-z]/.test(value),
            upper: /[A-Z]/.test(value),
            number: /[0-9]/.test(value),
            symbol: /[^a-zA-Z0-9\s]/.test(value),
            noWeak: value.length > 0 && warnings.length === 0
        };

        return { bits, warnings, crackTime, tier, criteria };
    }
}

if (typeof document !== 'undefined') {
    const meter = new SupplyChainLogisticsPasswordMeter();

    const pwdInput = document.getElementById('password-input');
    const toggleBtn = document.getElementById('toggle-visibility-btn');
    const entropyBadge = document.getElementById('entropy-badge');
    const tierLabel = document.getElementById('tier-label');
    const crackTimeEl = document.getElementById('crack-time-value');
    const segments = Array.from(document.querySelectorAll('.strength-segment'));
    const warningsBox = document.getElementById('warnings-box');
    const warningsList = document.getElementById('warnings-list');

    const checklistEls = {
        length: document.getElementById('chk-length'),
        lower: document.getElementById('chk-lower'),
        upper: document.getElementById('chk-upper'),
        number: document.getElementById('chk-number'),
        symbol: document.getElementById('chk-symbol'),
        noWeak: document.getElementById('chk-patterns')
    };

    const update = () => {
        const result = meter.evaluate(pwdInput.value);

        entropyBadge.textContent = `${result.bits.toFixed(1)} bits`;
        tierLabel.textContent = result.tier.label;
        tierLabel.className = `tier-label ${result.tier.className}`;
        crackTimeEl.textContent = result.crackTime;

        segments.forEach((seg, idx) => {
            const active = idx < result.tier.level;
            seg.className = `strength-segment ${active ? result.tier.className : ''}`;
        });

        Object.entries(checklistEls).forEach(([key, el]) => {
            const met = Boolean(result.criteria[key]);
            el.classList.toggle('is-met', met);
            const icon = el.querySelector('.check-icon');
            if (icon) icon.textContent = met ? '✓' : '○';
        });

        warningsList.innerHTML = '';
        if (result.warnings.length) {
            warningsBox.hidden = false;
            result.warnings.forEach((msg) => {
                const li = document.createElement('li');
                li.textContent = msg;
                warningsList.appendChild(li);
            });
        } else {
            warningsBox.hidden = true;
        }
    };

    toggleBtn.addEventListener('click', () => {
        const hidden = pwdInput.type === 'password';
        pwdInput.type = hidden ? 'text' : 'password';
        toggleBtn.textContent = hidden ? 'Hide' : 'Show';
        toggleBtn.setAttribute('aria-pressed', String(hidden));
    });

    pwdInput.addEventListener('input', update);
    update();
}