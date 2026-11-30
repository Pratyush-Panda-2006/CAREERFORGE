export const TRACKS = ['Kick', 'Snare', 'Hi-hat'];
export const emptyPattern = () => TRACKS.map(() => Array(16).fill(false));
export function validateState(value) {
  if (!value || !Number.isInteger(value.bpm) || value.bpm < 40 || value.bpm > 240 ||
      !Array.isArray(value.pattern) || value.pattern.length !== 3 ||
      !value.pattern.every(row => Array.isArray(row) && row.length === 16 && row.every(v => typeof v === 'boolean')))
    throw new TypeError('Use a tempo from 40 to 240 and three rows of sixteen boolean steps.');
  return { bpm: value.bpm, pattern: value.pattern.map(row => [...row]) };
}
export function loadState(storage) {
  try { return validateState(JSON.parse(storage.getItem('beat-forge-pattern-v1'))); }
  catch { return { bpm: 120, pattern: emptyPattern() }; }
}
export function saveState(storage, state) {
  try { storage.setItem('beat-forge-pattern-v1', JSON.stringify(validateState(state))); return true; }
  catch { return false; }
}
// Injectable audio clock and timer keep timing tests independent of browser audio.
export class DrumSequencer {
  constructor({ clock, schedule, cancel, every = fn => setInterval(fn, 25), clear = timer => clearInterval(timer), bpm = 120, pattern = emptyPattern() }) {
    Object.assign(this, validateState({ bpm, pattern }), { clock, schedule, cancel, every, clear });
    this.running = false;
  }
  setTempo(bpm) { validateState({ bpm, pattern: this.pattern }); this.bpm = bpm; }
  start() {
    if (this.running) return;
    this.running = true; this.step = 0; this.nextTime = this.clock() + 0.02;
    this.tick(); this.timer = this.every(() => this.tick());
  }
  tick() {
    if (!this.running) return;
    const now = this.clock();
    // Resume after suspension without flooding the audio graph with stale events.
    if (this.nextTime < now) this.nextTime = now + 0.02;
    while (this.nextTime < now + 0.1) {
      for (let track = 0; track < 3; track++)
        if (this.pattern[track][this.step]) this.schedule(track, this.nextTime);
      this.nextTime += 60 / this.bpm / 4;
      this.step = (this.step + 1) % 16;
    }
  }
  stop() {
    this.running = false; this.clear(this.timer); this.timer = undefined;
    this.cancel(); this.step = 0;
  }
}
export function createAudioAdapter(context) {
  const voices = new Set();
  const noise = context.createBuffer(1, context.sampleRate * 0.2, context.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return {
    clock: () => context.currentTime,
    schedule(track, time) {
      const source = track === 0 ? context.createOscillator() : context.createBufferSource();
      const gain = context.createGain();
      if (track === 0) {
        source.frequency.setValueAtTime(140, time);
        source.frequency.exponentialRampToValueAtTime(45, time + 0.15);
        source.connect(gain);
      } else {
        source.buffer = noise;
        const filter = context.createBiquadFilter(); filter.type = 'highpass';
        filter.frequency.value = track === 1 ? 1000 : 7000;
        source.connect(filter); filter.connect(gain);
      }
      const duration = track === 2 ? 0.05 : 0.18;
      gain.gain.setValueAtTime(0.3, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
      gain.connect(context.destination);
      voices.add(source);
      source.onended = () => { voices.delete(source); source.disconnect(); gain.disconnect(); };
      source.start(time); source.stop(time + duration);
    },
    cancel() { for (const voice of voices) { try { voice.stop(); } catch {} } voices.clear(); }
  };
}

