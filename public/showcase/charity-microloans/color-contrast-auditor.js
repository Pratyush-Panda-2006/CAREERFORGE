const PRESETS = [
  { label: 'Emerald on Forest', fg: '#d1fae5', bg: '#06281e' },
  { label: 'High Contrast Light', fg: '#06281e', bg: '#f0fdf4' },
  { label: 'Gold Accent', fg: '#fde68a', bg: '#0b221a' },
  { label: 'Low Contrast Alert', fg: '#6ee7b7', bg: '#34d399' }
];

export class CharityMicroloansContrastAuditor {
  normalizeHex(hex) {
    if (typeof hex !== 'string') {
      throw new Error('Color value must be a hex string.');
    }
    const clean = hex.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(clean)) {
      return `#${clean.split('').map((ch) => ch + ch).join('').toLowerCase()}`;
    }
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      return `#${clean.toLowerCase()}`;
    }
    throw new Error(`Invalid hex color "${hex}". Use #RGB or #RRGGBB.`);
  }

  hexToRgb(hex) {
    const normalized = this.normalizeHex(hex).slice(1);
    return {
      r: parseInt(normalized.slice(0, 2), 16),
      g: parseInt(normalized.slice(2, 4), 16),
      b: parseInt(normalized.slice(4, 6), 16)
    };
  }

  channelToLinear(channel) {
    const srgb = channel / 255;
    return srgb <= 0.03928
      ? srgb / 12.92
      : Math.pow((srgb + 0.055) / 1.055, 2.4);
  }

  getLuminance(hex) {
    const { r, g, b } = this.hexToRgb(hex);
    const rl = this.channelToLinear(r);
    const gl = this.channelToLinear(g);
    const bl = this.channelToLinear(b);
    return Number((0.2126 * rl + 0.7152 * gl + 0.0722 * bl).toFixed(6));
  }

  calculateRatio(fgHex, bgHex) {
    const lum1 = this.getLuminance(fgHex);
    const lum2 = this.getLuminance(bgHex);
    const lighter = Math.max(lum1, lum2);
    const darker = Math.min(lum1, lum2);
    return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
  }

  evaluateWcagCompliance(ratio) {
    const value = Number(ratio);
    const aaNormal = value >= 4.5;
    const aaLarge = value >= 3.0;
    const aaaNormal = value >= 7.0;
    const aaaLarge = value >= 4.5;
    const grade = aaaNormal ? 'AAA' : aaNormal ? 'AA' : aaLarge ? 'AA Large' : 'Fail';

    return {
      ratio: value,
      grade,
      aaNormal,
      aaLarge,
      aaaNormal,
      aaaLarge
    };
  }
}

if (typeof document !== 'undefined') {
  const auditor = new CharityMicroloansContrastAuditor();

  const fgPicker = document.getElementById('fg-picker');
  const bgPicker = document.getElementById('bg-picker');
  const fgHexInput = document.getElementById('fg-hex');
  const bgHexInput = document.getElementById('bg-hex');
  const swapBtn = document.getElementById('swap-colors-btn');
  const ratioValue = document.getElementById('ratio-value');
  const overallGrade = document.getElementById('overall-grade');
  const gaugeFill = document.getElementById('ratio-gauge-fill');
  const previewFrame = document.getElementById('preview-frame');
  const previewSampleInput = document.getElementById('preview-text-input');
  const previewHeading = document.getElementById('preview-heading');
  const previewBody = document.getElementById('preview-body');
  const previewMeta = document.getElementById('preview-meta');
  const errorBanner = document.getElementById('color-error');
  const presetBar = document.getElementById('preset-bar');

  const chips = {
    aaNormal: document.getElementById('chip-aa-normal'),
    aaLarge: document.getElementById('chip-aa-large'),
    aaaNormal: document.getElementById('chip-aaa-normal'),
    aaaLarge: document.getElementById('chip-aaa-large')
  };

  const setChip = (el, passed) => {
    el.textContent = passed ? 'PASS' : 'FAIL';
    el.className = `status-chip ${passed ? 'is-pass' : 'is-fail'}`;
  };

  const update = () => {
    try {
      const fg = auditor.normalizeHex(fgHexInput.value);
      const bg = auditor.normalizeHex(bgHexInput.value);

      fgPicker.value = fg;
      bgPicker.value = bg;
      errorBanner.hidden = true;
      errorBanner.textContent = '';

      const fgLum = auditor.getLuminance(fg);
      const bgLum = auditor.getLuminance(bg);
      const ratio = auditor.calculateRatio(fg, bg);
      const compliance = auditor.evaluateWcagCompliance(ratio);

      ratioValue.textContent = `${ratio.toFixed(2)}:1`;
      overallGrade.textContent = compliance.grade;
      overallGrade.className = `grade-pill ${compliance.aaaNormal ? 'is-aaa' : compliance.aaNormal ? 'is-aa' : 'is-fail'
        }`;

      const gaugePct = Math.min(100, Math.round((ratio / 21) * 100));
      gaugeFill.style.width = `${gaugePct}%`;
      gaugeFill.dataset.level = compliance.aaaNormal ? 'aaa' : compliance.aaNormal ? 'aa' : 'fail';

      setChip(chips.aaNormal, compliance.aaNormal);
      setChip(chips.aaLarge, compliance.aaLarge);
      setChip(chips.aaaNormal, compliance.aaaNormal);
      setChip(chips.aaaLarge, compliance.aaaLarge);

      previewFrame.style.color = fg;
      previewFrame.style.backgroundColor = bg;
      previewMeta.textContent = `FG ${fg} (L ${fgLum.toFixed(3)}) · BG ${bg} (L ${bgLum.toFixed(3)})`;
    } catch (err) {
      errorBanner.hidden = false;
      errorBanner.textContent = err.message;
    }
  };

  const syncPreviewText = () => {
    const custom = previewSampleInput.value.trim();
    previewHeading.textContent = custom || 'Fund a Community Cooperative';
    previewBody.textContent = custom
      ? `${custom} — Zero-fee microloans empower local artisans and farmers with transparent repayment milestones.`
      : 'Every contribution funds verified small-business loans with 98% community repayment and clear impact reporting.';
  };

  fgPicker.addEventListener('input', () => {
    fgHexInput.value = fgPicker.value;
    update();
  });

  bgPicker.addEventListener('input', () => {
    bgHexInput.value = bgPicker.value;
    update();
  });

  fgHexInput.addEventListener('input', update);
  bgHexInput.addEventListener('input', update);
  previewSampleInput.addEventListener('input', syncPreviewText);

  swapBtn.addEventListener('click', () => {
    const nextFg = bgHexInput.value;
    const nextBg = fgHexInput.value;
    fgHexInput.value = nextFg;
    bgHexInput.value = nextBg;
    update();
  });

  PRESETS.forEach((preset) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-btn';
    btn.textContent = preset.label;
    btn.addEventListener('click', () => {
      fgHexInput.value = preset.fg;
      bgHexInput.value = preset.bg;
      update();
    });
    presetBar.appendChild(btn);
  });

  update();
}