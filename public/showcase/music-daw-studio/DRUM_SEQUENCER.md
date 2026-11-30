# Drum sequencer validation

Run `node --test public/showcase/music-daw-studio/drum-sequencer.test.mjs`.
Start `npm run dev` and visit `/showcase/music-daw-studio/index.html`.

Manual browser checklist:
1. Tab to each step and use Space/Enter to toggle it; the pressed state must update.
2. Enable kick steps 1, 5, 9, 13, snare 5 and 13, and alternate hi-hats. Press Play; listen for a repeating four-beat loop.
3. Change tempo from 120 to 60, then 240. Stop and restart repeatedly; only one loop should sound and stopping must silence future notes.
4. Reload: pattern and tempo should return. Invalid or blocked storage should fall back safely.
5. Hide the tab during playback: playback should stop. Test at a narrow viewport: all steps and controls remain reachable.

Timing uses sixteenth notes (`60 / BPM / 4`) and a 100ms scheduling horizon, polled every 25ms. A tempo change affects unscheduled steps; already queued audio can retain the previous timing for up to 100ms. Playback stops when the page is hidden. AudioContext is created/resumed only by the Play gesture. This is a browser-only synthesized drum demo, without microphone access or uploads.
