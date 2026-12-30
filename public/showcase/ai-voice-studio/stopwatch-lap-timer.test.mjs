import test from 'node:test';
import assert from 'node:assert/strict';
import { AiVoiceStudioLapStopwatch, formatMs, formatDelta } from './stopwatch-lap-timer.js';

function makeBooth(startAt = 0) {
  const clock = { t: startAt };
  const sw = new AiVoiceStudioLapStopwatch(() => clock.t);
  return { clock, sw };
}

function readTakes(clock, sw, marks) {
  sw.start();
  for (const t of marks) {
    clock.t = t;
    sw.recordLap();
  }
}

test('formatMs pads minutes, seconds and milliseconds', () => {
  assert.equal(formatMs(0), '00:00.000');
  assert.equal(formatMs(1234), '00:01.234');
  assert.equal(formatMs(59999), '00:59.999');
  assert.equal(formatMs(60000), '01:00.000');
  assert.equal(formatMs(98765), '01:38.765');
});

test('formatMs switches to hours and guards bad input', () => {
  assert.equal(formatMs(3600000), '1:00:00.000');
  assert.equal(formatMs(7384005), '2:03:04.005');
  assert.equal(formatMs(-50), '00:00.000');
  assert.equal(formatMs(NaN), '00:00.000');
  assert.equal(formatMs(-Infinity), '00:00.000');
  assert.equal(formatMs(0.4), '00:00.000');
});

test('formatDelta shows sign, zero and missing values', () => {
  assert.equal(formatDelta(1250), '+00:01.250');
  assert.equal(formatDelta(-400), '-00:00.400');
  assert.equal(formatDelta(0), '\u00b100:00.000');
  assert.equal(formatDelta(-0.3), '\u00b100:00.000');
  assert.equal(formatDelta(null), '\u2014');
  assert.equal(formatDelta(undefined), '\u2014');
  assert.equal(formatDelta(Infinity), '\u2014');
});

test('a new stopwatch is idle with no laps', () => {
  const { sw } = makeBooth(500);
  assert.equal(sw.running, false);
  assert.equal(sw.getElapsed(), 0);
  assert.equal(sw.getCurrentLap(), 0);
  assert.deepEqual(sw.getLapStats(), {
    count: 0,
    fastest: null,
    slowest: null,
    average: 0,
    totalLapTime: 0,
    laps: [],
  });
});

test('start and pause accumulate elapsed time', () => {
  const { clock, sw } = makeBooth(2000);
  assert.equal(sw.start(), true);
  clock.t = 2900;
  assert.equal(sw.getElapsed(), 900);
  assert.equal(sw.pause(), true);
  clock.t = 12000;
  assert.equal(sw.getElapsed(), 900);
  assert.equal(sw.start(), true);
  clock.t = 12100;
  assert.equal(sw.getElapsed(), 1000);
});

test('start while running and pause while idle are no-ops', () => {
  const { clock, sw } = makeBooth(0);
  assert.equal(sw.pause(), false);
  sw.start();
  clock.t = 350;
  assert.equal(sw.start(), false);
  assert.equal(sw.getElapsed(), 350);
  sw.pause();
  assert.equal(sw.pause(), false);
  assert.equal(sw.getElapsed(), 350);
});

test('recordLap stores split and session total', () => {
  const { clock, sw } = makeBooth(0);
  sw.start();
  clock.t = 91500;
  const a = sw.recordLap();
  clock.t = 182000;
  const b = sw.recordLap();
  assert.deepEqual(a, { index: 1, split: 91500, total: 91500 });
  assert.deepEqual(b, { index: 2, split: 90500, total: 182000 });
});

test('recordLap before starting or twice at the same instant returns null', () => {
  const { clock, sw } = makeBooth(0);
  assert.equal(sw.recordLap(), null);
  sw.start();
  assert.equal(sw.recordLap(), null);
  clock.t = 250;
  assert.ok(sw.recordLap());
  assert.equal(sw.recordLap(), null);
  assert.equal(sw.laps.length, 1);
});

test('getCurrentLap counts from the last recorded lap', () => {
  const { clock, sw } = makeBooth(0);
  sw.start();
  clock.t = 3000;
  assert.equal(sw.getCurrentLap(), 3000);
  sw.recordLap();
  assert.equal(sw.getCurrentLap(), 0);
  clock.t = 4200;
  assert.equal(sw.getCurrentLap(), 1200);
});

test('a take keeps counting across a short pause (pause and resume)', () => {
  const { clock, sw } = makeBooth(0);
  sw.start();
  clock.t = 800;
  sw.pause();
  clock.t = 60000;
  sw.start();
  clock.t = 60700;
  const lap = sw.recordLap();
  assert.equal(lap.split, 1500);
  assert.equal(lap.total, 1500);
});

test('recording a lap while paused uses the paused elapsed time', () => {
  const { clock, sw } = makeBooth(0);
  sw.start();
  clock.t = 700;
  sw.pause();
  clock.t = 5000;
  const lap = sw.recordLap();
  assert.equal(lap.total, 700);
  assert.equal(sw.recordLap(), null);
});

test('getLapStats finds fastest and slowest and computes gaps', () => {
  const { clock, sw } = makeBooth(0);
  readTakes(clock, sw, [2000, 3600, 6400, 8400]);
  // splits: 2000, 1600, 2800, 2000
  const s = sw.getLapStats();
  assert.equal(s.count, 4);
  assert.equal(s.fastest.index, 2);
  assert.equal(s.slowest.index, 3);
  assert.equal(s.average, 2100);
  assert.equal(s.totalLapTime, 8400);
  assert.deepEqual(s.laps.map((l) => l.deltaPrev), [null, -400, 1200, -800]);
  assert.deepEqual(s.laps.map((l) => l.deltaBest), [400, 0, 1200, 400]);
  assert.deepEqual(s.laps.map((l) => l.deltaAvg), [-100, -500, 700, -100]);
  assert.deepEqual(s.laps.map((l) => l.isFastest), [false, true, false, false]);
  assert.deepEqual(s.laps.map((l) => l.isSlowest), [false, false, true, false]);
});

test('a single lap is not flagged fastest or slowest', () => {
  const { clock, sw } = makeBooth(0);
  readTakes(clock, sw, [640]);
  const s = sw.getLapStats();
  assert.equal(s.laps[0].isFastest, false);
  assert.equal(s.laps[0].isSlowest, false);
  assert.equal(s.laps[0].deltaPrev, null);
  assert.equal(s.laps[0].deltaBest, 0);
  assert.equal(s.laps[0].deltaAvg, 0);
  assert.equal(s.fastest.index, 1);
});

test('ties go to the earliest lap', () => {
  const { clock, sw } = makeBooth(0);
  readTakes(clock, sw, [500, 1000, 1500]);
  const s = sw.getLapStats();
  assert.equal(s.fastest.index, 1);
  assert.equal(s.slowest.index, 1);
  assert.equal(s.laps.filter((l) => l.isFastest).length, 1);
  assert.equal(s.laps.filter((l) => l.isSlowest).length, 1);
});

test('stats are deterministic and do not mutate the stored laps', () => {
  const { clock, sw } = makeBooth(0);
  readTakes(clock, sw, [700, 1900]);
  const first = sw.getLapStats();
  const second = sw.getLapStats();
  assert.deepEqual(first, second);
  first.laps[0].split = 99999;
  assert.equal(sw.laps[0].split, 700);
  assert.equal(sw.getLapStats().laps[0].split, 700);
});

test('reset clears everything and allows a fresh session', () => {
  const { clock, sw } = makeBooth(0);
  readTakes(clock, sw, [1500]);
  sw.reset();
  assert.equal(sw.running, false);
  assert.equal(sw.getElapsed(), 0);
  assert.equal(sw.getCurrentLap(), 0);
  assert.equal(sw.getLapStats().count, 0);
  clock.t = 2000;
  sw.start();
  clock.t = 2300;
  assert.deepEqual(sw.recordLap(), { index: 1, split: 300, total: 300 });
});

test('a clock that jumps backwards never produces negative time', () => {
  const { clock, sw } = makeBooth(1000);
  sw.start();
  clock.t = 400;
  assert.equal(sw.getElapsed(), 0);
  assert.equal(sw.recordLap(), null);
  sw.pause();
  assert.equal(sw.getElapsed(), 0);
});

test('a clock returning a non-number falls back safely', () => {
  const sw = new AiVoiceStudioLapStopwatch(() => NaN);
  assert.equal(sw.start(), true);
  assert.equal(sw.getElapsed(), 0);
  assert.equal(sw.recordLap(), null);
});

test('toJSON exports the lap stats', () => {
  const { clock, sw } = makeBooth(0);
  readTakes(clock, sw, [1000, 2500]);
  const parsed = JSON.parse(sw.toJSON());
  assert.equal(parsed.count, 2);
  assert.equal(parsed.fastest.index, 1);
  assert.equal(parsed.slowest.index, 2);
  assert.equal(parsed.laps[1].deltaPrev, 500);
  assert.equal(parsed.laps[1].deltaBest, 500);
  assert.equal(JSON.parse(makeBooth().sw.toJSON()).count, 0);
});

test('toCSV has a header, one row per lap and a blank first delta', () => {
  const { clock, sw } = makeBooth(0);
  readTakes(clock, sw, [1000, 1800]);
  const lines = sw.toCSV().split('\n');
  assert.equal(lines[0], 'take,split_ms,delta_prev_ms,delta_best_ms,delta_avg_ms,total_ms,flag');
  assert.equal(lines.length, 3);
  assert.equal(lines[1], '1,1000.000,,200.000,100.000,1000.000,longest');
  assert.equal(lines[2], '2,800.000,-200.000,0.000,-100.000,1800.000,quickest');
  assert.equal(makeBooth().sw.toCSV(), 'take,split_ms,delta_prev_ms,delta_best_ms,delta_avg_ms,total_ms,flag');
});

test('default clock works without an injected one', () => {
  const sw = new AiVoiceStudioLapStopwatch();
  sw.start();
  assert.ok(sw.getElapsed() >= 0);
  sw.pause();
  const frozen = sw.getElapsed();
  assert.equal(sw.getElapsed(), frozen);
});

test('a long narration session formats with hours and keeps take totals', () => {
  const { clock, sw } = makeBooth(0);
  readTakes(clock, sw, [1800000, 3700000]);
  const s = sw.getLapStats();
  assert.equal(formatMs(s.laps[1].total), '1:01:40.000');
  assert.equal(s.laps[1].split, 1900000);
  assert.equal(s.fastest.index, 1);
});

test('csv rows keep seven columns and flag the quickest and longest takes', () => {
  const { clock, sw } = makeBooth(0);
  readTakes(clock, sw, [100, 300, 350]);
  const rows = sw.toCSV().split('\n').slice(1);
  assert.equal(rows.length, 3);
  for (const row of rows) assert.equal(row.split(',').length, 7);
  assert.ok(rows[2].endsWith(',quickest'));
  assert.ok(rows[1].endsWith(',longest'));
});
