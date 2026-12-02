import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WeatherRadarAtlasSoundSynthesizer, SOUNDS } from './audio-synthesizer.js';

function fakeAudio() {
  const log = { contexts: 0, resumed: 0, notes: [], gains: [] };
  const context = {
    currentTime: 5,
    state: 'suspended',
    destination: {},
    resume() { log.resumed += 1; this.state = 'running'; },
    createAnalyser: () => ({ connect() {} }),
    createGain() {
      const node = {
        gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
        disconnect() {},
      };
      log.gains.push(node);
      return node;
    },
    createOscillator() {
      const note = { connect() {} };
      note.frequency = { setValueAtTime: (value) => { note.freq = value; } };
      note.start = (at) => { note.from = at; };
      note.stop = (at) => { note.to = at; };
      log.notes.push(note);
      return note;
    },
  };
  const synth = new WeatherRadarAtlasSoundSynthesizer({
    createContext: () => { log.contexts += 1; return context; },
  });
  return { synth, context, log };
}

test('no audio context exists until a sound is played', () => {
  const { synth, log } = fakeAudio();
  synth.setVolume(0.3);
  assert.equal(log.contexts, 0);
  assert.equal(synth.isPlaying(), false);
  synth.playClick();
  synth.playClick();
  assert.equal(log.contexts, 1);
  assert.equal(log.resumed, 1);
});

test('playTone schedules the note it was asked for', () => {
  const { synth, log } = fakeAudio();
  assert.equal(synth.playTone(330, 'square', 0.4, 1), true);
  const [note] = log.notes;
  assert.equal(note.freq, 330);
  assert.equal(note.type, 'square');
  assert.equal(note.from, 6);
  assert.equal(note.to, 6.4);
});

test('playTone rejects unusable values without building a context', () => {
  const { synth, log } = fakeAudio();
  assert.equal(synth.playTone(0), false);
  assert.equal(synth.playTone(-1), false);
  assert.equal(synth.playTone(440, 'sine', -0.5), false);
  assert.equal(log.contexts, 0);
});

test('play triggers known chimes and ignores unknown names', () => {
  const { synth, log } = fakeAudio();
  assert.equal(synth.play('success'), true);
  assert.equal(log.notes.length, SOUNDS.success.length);
  assert.equal(synth.play('nonexistent'), false);
});

test('playSuccessChime and playErrorBuzzer play successfully', () => {
  const { synth, log } = fakeAudio();
  assert.equal(synth.playSuccessChime(), true);
  assert.equal(synth.playErrorBuzzer(), true);
});
