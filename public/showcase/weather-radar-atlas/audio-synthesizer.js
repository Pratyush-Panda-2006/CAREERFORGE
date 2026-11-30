// Interface sounds for WeatherRadarAtlas, generated with the Web Audio API.

// Each sound is a list of notes: [frequency in Hz, wave shape, length in seconds, start offset].
export const SOUNDS = {
  click: [[880, 'triangle', 0.05, 0]],
  navigation: [[392, 'sine', 0.09, 0], [587.33, 'sine', 0.12, 0.07]],
  success: [[523.25, 'sine', 0.12, 0], [659.25, 'sine', 0.12, 0.1], [783.99, 'sine', 0.22, 0.2]],
  warning: [[740, 'square', 0.12, 0], [740, 'square', 0.12, 0.2]],
  error: [[160, 'sawtooth', 0.18, 0], [120, 'sawtooth', 0.28, 0.2]],
};

const SILENCE = 0.0001;

export class WeatherRadarAtlasSoundSynthesizer {
  constructor({ createContext = () => new (globalThis.AudioContext || globalThis.webkitAudioContext)() } = {}) {
    this.createContext = createContext;
    this.context = null;
    this.output = null;
    this.analyser = null;
    this.volume = 0.5;
    this.muted = false;
    // Context time at which the last queued note finishes.
    this.busyUntil = 0;
  }

  // Browsers only allow audio after a click or key press, so the context is built on first use.
  ensureContext() {
    if (!this.context) {
      this.context = this.createContext();
      this.output = this.context.createGain();
      this.analyser = this.context.createAnalyser();
      this.output.connect(this.analyser);
      this.analyser.connect(this.context.destination);
      this.updateOutput();
    }
    if (this.context.state === 'suspended') this.context.resume();
    return this.context;
  }

  updateOutput() {
    if (this.output) this.output.gain.value = this.muted ? 0 : this.volume;
  }

  // Level from 0 to 1. Values outside the range are clamped; non numbers are ignored.
  setVolume(level) {
    if (typeof level === 'number' && Number.isFinite(level)) {
      this.volume = Math.min(1, Math.max(0, level));
      this.updateOutput();
    }
    return this.volume;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this.updateOutput();
    return this.muted;
  }

  // Plays a single note. offset delays the start so that notes can form a chime.
  playTone(freq, type = 'sine', duration = 0.15, offset = 0) {
    if (!Number.isFinite(freq) || freq <= 0 || !Number.isFinite(duration) || duration <= 0) return false;
    const context = this.ensureContext();
    const start = context.currentTime + offset;
    const end = start + duration;

    const oscillator = context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(freq, start);

    // A quick rise and fall avoids the click a hard start or stop would make.
    const shape = context.createGain();
    shape.gain.setValueAtTime(SILENCE, start);
    shape.gain.linearRampToValueAtTime(0.8, start + Math.min(0.008, duration / 4));
    shape.gain.exponentialRampToValueAtTime(SILENCE, end);

    oscillator.connect(shape);
    shape.connect(this.output);
    oscillator.onended = () => shape.disconnect();
    oscillator.start(start);
    oscillator.stop(end);
    this.busyUntil = Math.max(this.busyUntil, end);
    return true;
  }

  play(name) {
    if (!Object.hasOwn(SOUNDS, name)) return false;
    SOUNDS[name].forEach((note) => this.playTone(...note));
    return true;
  }

  playClick() { return this.play('click'); }
  playNavigationSweep() { return this.play('navigation'); }
  playSuccessChime() { return this.play('success'); }
  playWarningBeep() { return this.play('warning'); }
  playErrorBuzzer() { return this.play('error'); }

  isPlaying() {
    return Boolean(this.context) && this.context.currentTime < this.busyUntil;
  }
}

if (typeof document !== 'undefined') {
  const synth = new WeatherRadarAtlasSoundSynthesizer();
  const volumeSlider = document.getElementById('volume');
  const levelOutput = document.getElementById('level');
  const muteCheckbox = document.getElementById('mute');
  const statusEl = document.getElementById('status');

  if (volumeSlider && levelOutput) {
    volumeSlider.addEventListener('input', () => {
      const val = Number(volumeSlider.value) / 100;
      synth.setVolume(val);
      levelOutput.textContent = `${volumeSlider.value}%`;
    });
  }

  if (muteCheckbox) {
    muteCheckbox.addEventListener('change', () => {
      synth.setMuted(muteCheckbox.checked);
      if (statusEl) statusEl.textContent = muteCheckbox.checked ? 'Audio output muted.' : 'Audio output unmuted.';
    });
  }

  document.querySelectorAll('[data-sound]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sound = btn.dataset.sound;
      synth.play(sound);
      if (statusEl) statusEl.textContent = `Played synthesized ${sound} chime.`;
    });
  });
}
