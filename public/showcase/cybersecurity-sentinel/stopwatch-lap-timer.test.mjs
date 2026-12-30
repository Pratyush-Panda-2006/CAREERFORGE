import test from 'node:test';
import assert from 'node:assert/strict';
import { CybersecuritySentinelLapStopwatch, formatMs, formatDelta } from './stopwatch-lap-timer.js';

function make(startAt = 0) {
  const clock = { t: startAt };
  const sw = new CybersecuritySentinelLapStopwatch(() => clock.t);
  return { clock, sw };
}

test('formatMs pads minutes, seconds and milliseconds', () => {
  assert.equal(formatMs(0), '00:00.000');
  assert.equal(formatMs(1234), '00:01.234');
  assert.equal(formatMs(59999), '00:59.999');
  assert.equal(formatMs(60000), '01:00.000');
  assert.equal(formatMs(754321), '12:34.321');
});

test('formatMs switches to hours and guards bad input', () => {
  assert.equal(formatMs(3600000), '1:00:00.000');
  assert.equal(formatMs(3723456), '1:02:03.456');
  assert.equal(formatMs(-50), '00:00.000');
  assert.equal(formatMs(NaN), '00:00.000');
  assert.equal(formatMs(Infinity), '00:00.000');
  assert.equal(formatMs(1.6), '00:00.002');
});

test('formatDelta shows sign, zero and missing values', () => {
  assert.equal(formatDelta(1250), '+00:01.250');
  assert.equal(formatDelta(-400), '-00:00.400');
  assert.equal(formatDelta(0), '\u00b100:00.000');
  assert.equal(formatDelta(0.2), '\u00b100:00.000');
  assert.equal(formatDelta(null), '\u2014');
  assert.equal(formatDelta(undefined), '\u2014');
  assert.equal(formatDelta(NaN), '\u2014');
});

test('a new stopwatch is idle with no laps', () => {
  const { sw } = make(500);
  assert.equal(sw.running, false);
  assert.equal(sw.getElapsed(), 0);
  assert.deepEqual(sw.getLapStats(), {
    count: 0,
    fastest: null,
    slowest: null,
    average: 0,
    totalLapTime: 0,
    slaMs: 0,
    breaches: 0,
    laps: [],
  });
});

test('start and pause accumulate elapsed time', () => {
  const { clock, sw } = make(1000);
  assert.equal(sw.start(), true);
  clock.t = 1750;
  assert.equal(sw.getElapsed(), 750);
  assert.equal(sw.pause(), true);
  clock.t = 9000; // time passing while paused does not count
  assert.equal(sw.getElapsed(), 750);
  assert.equal(sw.start(), true);
  clock.t = 9250;
  assert.equal(sw.getElapsed(), 1000);
});

test('start while running and pause while idle are no-ops', () => {
  const { clock, sw } = make(0);
  assert.equal(sw.pause(), false);
  sw.start();
  clock.t = 400;
  assert.equal(sw.start(), false);
  assert.equal(sw.getElapsed(), 400);
  sw.pause();
  assert.equal(sw.pause(), false);
  assert.equal(sw.getElapsed(), 400);
});

test('recordLap stores split and running total', () => {
  const { clock, sw } = make(0);
  sw.start();
  clock.t = 1200;
  const a = sw.recordLap();
  clock.t = 2000;
  const b = sw.recordLap();
  assert.deepEqual(a, { index: 1, split: 1200, total: 1200 });
  assert.deepEqual(b, { index: 2, split: 800, total: 2000 });
});

test('recordLap before starting or twice in the same instant returns null', () => {
  const { clock, sw } = make(0);
  assert.equal(sw.recordLap(), null);
  sw.start();
  assert.equal(sw.recordLap(), null);
  clock.t = 300;
  assert.ok(sw.recordLap());
  assert.equal(sw.recordLap(), null);
  assert.equal(sw.laps.length, 1);
});

test('lap split keeps counting across a pause and resume', () => {
  const { clock, sw } = make(0);
  sw.start();
  clock.t = 1000;
  sw.pause();
  clock.t = 5000;
  sw.start();
  clock.t = 5600;
  const lap = sw.recordLap();
  assert.equal(lap.split, 1600);
  assert.equal(lap.total, 1600);
});

test('recording a lap while paused uses the paused elapsed time', () => {
  const { clock, sw } = make(0);
  sw.start();
  clock.t = 900;
  sw.pause();
  clock.t = 4000;
  const lap = sw.recordLap();
  assert.equal(lap.total, 900);
  assert.equal(sw.recordLap(), null);
});

test('getLapStats finds fastest and slowest and computes deltas', () => {
  const { clock, sw } = make(0);
  sw.start();
  for (const t of [1000, 1800, 3300, 4300]) {
    clock.t = t;
    sw.recordLap();
  }
  // splits: 1000, 800, 1500, 1000
  const s = sw.getLapStats();
  assert.equal(s.count, 4);
  assert.equal(s.fastest.index, 2);
  assert.equal(s.slowest.index, 3);
  assert.equal(s.average, 1075);
  assert.equal(s.totalLapTime, 4300);
  assert.deepEqual(s.laps.map((l) => l.deltaPrev), [null, -200, 700, -500]);
  assert.deepEqual(s.laps.map((l) => l.deltaAvg), [-75, -275, 425, -75]);
  assert.deepEqual(s.laps.map((l) => l.isFastest), [false, true, false, false]);
  assert.deepEqual(s.laps.map((l) => l.isSlowest), [false, false, true, false]);
});

test('a single lap is not flagged fastest or slowest', () => {
  const { clock, sw } = make(0);
  sw.start();
  clock.t = 640;
  sw.recordLap();
  const s = sw.getLapStats();
  assert.equal(s.laps[0].isFastest, false);
  assert.equal(s.laps[0].isSlowest, false);
  assert.equal(s.laps[0].deltaPrev, null);
  assert.equal(s.laps[0].deltaAvg, 0);
  assert.equal(s.fastest.index, 1);
});

test('ties go to the earliest lap', () => {
  const { clock, sw } = make(0);
  sw.start();
  for (const t of [500, 1000, 1500]) {
    clock.t = t;
    sw.recordLap();
  }
  const s = sw.getLapStats();
  assert.equal(s.fastest.index, 1);
  assert.equal(s.slowest.index, 1);
  assert.equal(s.laps.filter((l) => l.isFastest).length, 1);
});

test('stats are deterministic and do not mutate the stored laps', () => {
  const { clock, sw } = make(0);
  sw.start();
  clock.t = 700;
  sw.recordLap();
  clock.t = 1900;
  sw.recordLap();
  const first = sw.getLapStats();
  const second = sw.getLapStats();
  assert.deepEqual(first, second);
  first.laps[0].split = 99999;
  assert.equal(sw.laps[0].split, 700);
  assert.equal(sw.getLapStats().laps[0].split, 700);
});

test('reset clears everything and allows a fresh run', () => {
  const { clock, sw } = make(0);
  sw.start();
  clock.t = 1500;
  sw.recordLap();
  sw.reset();
  assert.equal(sw.running, false);
  assert.equal(sw.getElapsed(), 0);
  assert.equal(sw.getLapStats().count, 0);
  clock.t = 2000;
  sw.start();
  clock.t = 2300;
  const lap = sw.recordLap();
  assert.deepEqual(lap, { index: 1, split: 300, total: 300 });
});

test('a clock that jumps backwards never produces negative time', () => {
  const { clock, sw } = make(1000);
  sw.start();
  clock.t = 400;
  assert.equal(sw.getElapsed(), 0);
  assert.equal(sw.recordLap(), null);
  sw.pause();
  assert.equal(sw.getElapsed(), 0);
});

test('toJSON exports the lap stats', () => {
  const { clock, sw } = make(0);
  sw.start();
  clock.t = 1000;
  sw.recordLap();
  clock.t = 2500;
  sw.recordLap();
  const parsed = JSON.parse(sw.toJSON());
  assert.equal(parsed.count, 2);
  assert.equal(parsed.fastest.index, 1);
  assert.equal(parsed.slowest.index, 2);
  assert.equal(parsed.laps[1].deltaPrev, 500);
  assert.equal(JSON.parse(make().sw.toJSON()).count, 0);
});

test('toCSV has a header, one row per lap and blank first delta', () => {
  const { clock, sw } = make(0);
  sw.start();
  clock.t = 1000;
  sw.recordLap();
  clock.t = 1800;
  sw.recordLap();
  const lines = sw.toCSV().split('\n');
  assert.equal(lines[0], 'alert,split_ms,delta_prev_ms,delta_avg_ms,total_ms,flag,sla_breach');
  assert.equal(lines.length, 3);
  assert.equal(lines[1], '1,1000.000,,100.000,1000.000,slowest,no');
  assert.equal(lines[2], '2,800.000,-200.000,-100.000,1800.000,fastest,no');
  assert.equal(make().sw.toCSV(), 'alert,split_ms,delta_prev_ms,delta_avg_ms,total_ms,flag,sla_breach');
});

test('default clock works without an injected one', () => {
  const sw = new CybersecuritySentinelLapStopwatch();
  sw.start();
  assert.ok(sw.getElapsed() >= 0);
  sw.pause();
  const frozen = sw.getElapsed();
  assert.equal(sw.getElapsed(), frozen);
});

test('setSla accepts positive numbers and switches off for bad values', () => {
  const sw = new CybersecuritySentinelLapStopwatch(() => 0, { slaMs: 30000 });
  assert.equal(sw.slaMs, 30000);
  assert.equal(sw.setSla(0), 0);
  assert.equal(sw.setSla(-5), 0);
  assert.equal(sw.setSla('abc'), 0);
  assert.equal(sw.setSla(undefined), 0);
  assert.equal(sw.setSla('15000'), 15000);
  assert.equal(new CybersecuritySentinelLapStopwatch(() => 0).slaMs, 0);
});

test('laps longer than the triage target are flagged as breaches', () => {
  const { clock, sw } = make(0);
  sw.setSla(1000);
  sw.start();
  clock.t = 900;
  sw.recordLap();
  clock.t = 2400; // 1500 ms split
  sw.recordLap();
  clock.t = 3400; // exactly 1000 ms is not a breach
  sw.recordLap();
  const s = sw.getLapStats();
  assert.deepEqual(s.laps.map((l) => l.breach), [false, true, false]);
  assert.equal(s.breaches, 1);
  assert.equal(s.slaMs, 1000);
});

test('changing the target re-evaluates existing laps and off means no breaches', () => {
  const { clock, sw } = make(0);
  sw.start();
  clock.t = 5000;
  sw.recordLap();
  assert.equal(sw.getLapStats().breaches, 0);
  sw.setSla(2000);
  assert.equal(sw.getLapStats().breaches, 1);
  sw.setSla(0);
  assert.equal(sw.getLapStats().breaches, 0);
});

test('CSV and JSON carry the breach flag', () => {
  const { clock, sw } = make(0);
  sw.setSla(500);
  sw.start();
  clock.t = 400;
  sw.recordLap();
  clock.t = 1400;
  sw.recordLap();
  const lines = sw.toCSV().split('\n');
  assert.ok(lines[1].endsWith(',no'));
  assert.ok(lines[2].endsWith(',yes'));
  const json = JSON.parse(sw.toJSON());
  assert.equal(json.breaches, 1);
  assert.equal(json.laps[1].breach, true);
});

test('reset keeps the triage target but clears laps and breaches', () => {
  const { clock, sw } = make(0);
  sw.setSla(100);
  sw.start();
  clock.t = 300;
  sw.recordLap();
  sw.reset();
  assert.equal(sw.slaMs, 100);
  assert.equal(sw.getLapStats().breaches, 0);
  assert.equal(sw.getLapStats().count, 0);
});
