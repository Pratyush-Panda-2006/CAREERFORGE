import test from 'node:test';
import assert from 'node:assert/strict';
import { DocsPortalLapStopwatch, formatMs, formatDelta } from './stopwatch-lap-timer.js';

function make(startAt = 0) {
  const clock = { t: startAt };
  const sw = new DocsPortalLapStopwatch(() => clock.t);
  return { clock, sw };
}

/** Run a stopwatch through the given splits, labelling each lap. */
function lapsOf(splits, labels = []) {
  const { clock, sw } = make(0);
  sw.start();
  splits.forEach((s, i) => {
    clock.t += s;
    sw.recordLap(labels[i] || '');
  });
  return sw;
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
    median: 0,
    totalLapTime: 0,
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

test('start twice and pause while stopped are no-ops', () => {
  const { clock, sw } = make(0);
  assert.equal(sw.pause(), false);
  assert.equal(sw.start(), true);
  assert.equal(sw.start(), false);
  clock.t = 400;
  assert.equal(sw.getElapsed(), 400);
  assert.equal(sw.pause(), true);
  assert.equal(sw.pause(), false);
});

test('recordLap stores split, total and the endpoint label', () => {
  const { clock, sw } = make(0);
  sw.start();
  clock.t = 120;
  const a = sw.recordLap('GET /v2/agents');
  clock.t = 420;
  const b = sw.recordLap('POST /v2/dispatch');
  assert.deepEqual(a, { index: 1, label: 'GET /v2/agents', split: 120, total: 120 });
  assert.deepEqual(b, { index: 2, label: 'POST /v2/dispatch', split: 300, total: 420 });
});

test('recordLap without a label stores an empty string', () => {
  const sw = lapsOf([100]);
  assert.equal(sw.laps[0].label, '');
  const { clock, sw: other } = make(0);
  other.start();
  clock.t = 5;
  assert.equal(other.recordLap(undefined).label, '');
  clock.t = 9;
  assert.equal(other.recordLap(null).label, '');
});

test('recordLap ignores zero-length laps and laps before starting', () => {
  const { clock, sw } = make(0);
  assert.equal(sw.recordLap('x'), null);
  sw.start();
  assert.equal(sw.recordLap('x'), null);
  clock.t = 50;
  assert.ok(sw.recordLap('x'));
  assert.equal(sw.recordLap('x'), null); // double click, same millisecond
  assert.equal(sw.laps.length, 1);
});

test('pausing keeps lap splits free of paused time', () => {
  const { clock, sw } = make(0);
  sw.start();
  clock.t = 200;
  sw.recordLap('a');
  sw.pause();
  clock.t = 10000;
  sw.start();
  clock.t = 10300;
  const lap = sw.recordLap('b');
  assert.equal(lap.split, 300);
  assert.equal(lap.total, 500);
});

test('a clock that runs backwards never gives negative time', () => {
  const { clock, sw } = make(1000);
  sw.start();
  clock.t = 1100;
  assert.equal(sw.getElapsed(), 100);
  clock.t = 900;
  assert.equal(sw.getElapsed(), 0);
  assert.equal(sw.recordLap('x'), null);
});

test('a non-finite clock reading is treated as no progress', () => {
  const { clock, sw } = make(10);
  sw.start();
  clock.t = NaN;
  assert.equal(sw.getElapsed(), 0);
  const bad = new DocsPortalLapStopwatch(() => NaN);
  assert.equal(bad.start(), true);
  assert.equal(bad.getElapsed(), 0);
});

test('getLapStats flags nothing for a single lap', () => {
  const stats = lapsOf([250], ['GET /v2/agents']).getLapStats();
  assert.equal(stats.count, 1);
  assert.equal(stats.laps[0].isFastest, false);
  assert.equal(stats.laps[0].isSlowest, false);
  assert.equal(stats.laps[0].deltaPrev, null);
  assert.equal(stats.laps[0].deltaAvg, 0);
  assert.equal(stats.median, 250);
});

test('getLapStats finds fastest, slowest, average and totals', () => {
  const stats = lapsOf([300, 100, 500, 200], ['a', 'b', 'c', 'd']).getLapStats();
  assert.equal(stats.count, 4);
  assert.equal(stats.fastest.index, 2);
  assert.equal(stats.fastest.label, 'b');
  assert.equal(stats.slowest.index, 3);
  assert.equal(stats.slowest.label, 'c');
  assert.equal(stats.average, 275);
  assert.equal(stats.totalLapTime, 1100);
  assert.deepEqual(stats.laps.map((l) => l.isFastest), [false, true, false, false]);
  assert.deepEqual(stats.laps.map((l) => l.isSlowest), [false, false, true, false]);
});

test('split deltas are against the previous lap and the average', () => {
  const stats = lapsOf([300, 100, 500, 200]).getLapStats();
  assert.deepEqual(stats.laps.map((l) => l.deltaPrev), [null, -200, 400, -300]);
  assert.deepEqual(stats.laps.map((l) => l.deltaAvg), [25, -175, 225, -75]);
  assert.deepEqual(stats.laps.map((l) => l.total), [300, 400, 900, 1100]);
});

test('median handles odd and even lap counts', () => {
  assert.equal(lapsOf([300, 100, 500]).getLapStats().median, 300);
  assert.equal(lapsOf([300, 100, 500, 200]).getLapStats().median, 250);
});

test('ties go to the earliest lap', () => {
  const stats = lapsOf([200, 100, 100, 200]).getLapStats();
  assert.equal(stats.fastest.index, 2);
  assert.equal(stats.slowest.index, 1);
});

test('all equal laps still flag one fastest and one slowest', () => {
  const stats = lapsOf([100, 100, 100]).getLapStats();
  assert.equal(stats.fastest.index, 1);
  assert.equal(stats.slowest.index, 1);
  assert.equal(stats.laps.filter((l) => l.isFastest).length, 1);
});

test('reset clears time, laps and running state', () => {
  const { clock, sw } = make(0);
  sw.start();
  clock.t = 300;
  sw.recordLap('x');
  sw.reset();
  assert.equal(sw.running, false);
  assert.equal(sw.getElapsed(), 0);
  assert.equal(sw.getLapStats().count, 0);
  clock.t = 400;
  sw.start();
  clock.t = 450;
  assert.equal(sw.recordLap('y').index, 1);
});

test('toJSON is parseable and matches getLapStats', () => {
  const sw = lapsOf([120, 340], ['GET /v2/agents', 'POST /v2/dispatch']);
  assert.deepEqual(JSON.parse(sw.toJSON()), JSON.parse(JSON.stringify(sw.getLapStats())));
});

test('toCSV has a header, one row per lap and escapes labels', () => {
  const sw = lapsOf([120, 340, 90], ['GET /v2/agents', 'say "hi", ok', 'GET /v2/events (SSE)']);
  const lines = sw.toCSV().split('\n');
  assert.equal(lines[0], 'lap,endpoint,split_ms,delta_prev_ms,delta_avg_ms,total_ms,flag');
  assert.equal(lines.length, 4);
  assert.match(lines[1], /^1,GET \/v2\/agents,120\.000,,/);
  assert.match(lines[2], /^2,"say ""hi"", ok",340\.000,220\.000,/);
  assert.ok(lines[2].endsWith(',slowest'));
  assert.ok(lines[3].endsWith(',fastest'));
});

test('toCSV of an empty stopwatch is only the header', () => {
  const { sw } = make(0);
  assert.equal(sw.toCSV(), 'lap,endpoint,split_ms,delta_prev_ms,delta_avg_ms,total_ms,flag');
});

test('results are deterministic for the same clock sequence', () => {
  const a = lapsOf([111, 222, 333], ['a', 'b', 'c']);
  const b = lapsOf([111, 222, 333], ['a', 'b', 'c']);
  assert.equal(a.toJSON(), b.toJSON());
  assert.equal(a.toCSV(), b.toCSV());
});
