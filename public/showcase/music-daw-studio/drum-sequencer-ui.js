import { TRACKS, loadState, saveState, DrumSequencer, createAudioAdapter } from './drum-sequencer.js';
const panel = document.getElementById('sequencer');
const status = document.getElementById('beat-status');
let storage;
try { storage = localStorage; } catch {}
const state = loadState(storage);
const tempo = document.getElementById('beat-tempo'); tempo.value = state.bpm;
let engine, context, pending = false;
const persist = () => { if (!saveState(storage, state)) status.textContent = 'Storage unavailable. Your pattern works for this session.'; };
TRACKS.forEach((name, track) => {
  const group = document.createElement('fieldset');
  const legend = document.createElement('legend'); legend.textContent = name; group.append(legend);
  for (let step = 0; step < 16; step++) {
    const button = document.createElement('button'); button.type = 'button';
    button.textContent = step + 1; button.setAttribute('aria-label', `${name}, step ${step + 1}`);
    button.setAttribute('aria-pressed', state.pattern[track][step]);
    button.addEventListener('click', () => {
      state.pattern[track][step] = !state.pattern[track][step];
      if (engine) engine.pattern[track][step] = state.pattern[track][step];
      button.setAttribute('aria-pressed', state.pattern[track][step]); persist();
    });
    group.append(button);
  }
  panel.append(group);
});
tempo.addEventListener('input', () => {
  const bpm = Number(tempo.value);
  if (Number.isInteger(bpm) && bpm >= 40 && bpm <= 240) {
    state.bpm = bpm; engine?.setTempo(bpm); persist();
  }
});
tempo.addEventListener('change', () => {
  const bpm = Number(tempo.value);
  if (!Number.isInteger(bpm) || bpm < 40 || bpm > 240) {
    status.textContent = 'Enter a whole-number tempo between 40 and 240.'; tempo.value = state.bpm; return;
  }
  state.bpm = bpm; engine?.setTempo(bpm); persist();
});
const play = document.getElementById('beat-play');
function stop() { engine?.stop(); play.setAttribute('aria-pressed', 'false'); status.textContent = 'Stopped.'; }
play.addEventListener('click', async () => {
  if (pending) return;
  if (engine?.running) { stop(); return; }
  pending = true; play.disabled = true;
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) throw new Error('Web Audio is unavailable in this browser.');
    context ||= new Audio();
    await context.resume();
    if (document.hidden) return;
    engine ||= new DrumSequencer({ ...state, ...createAudioAdapter(context) });
    engine.start(); play.setAttribute('aria-pressed', 'true'); status.textContent = 'Playing. Press Play / Stop to stop.';
  } catch (error) { status.textContent = `Playback unavailable: ${error.message}`; }
  finally { pending = false; play.disabled = false; }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
window.addEventListener('pagehide', () => { stop(); context?.close(); });
