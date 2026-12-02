import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  audioTypeFor,
  escapeXml,
  formatDuration,
  parseDuration,
  PodcastAudioStreamStepWizard,
  releaseDate,
} from './stepper-wizard.js';

// A fixed "now" so the release date checks do not depend on when the tests run.
const NOW = new Date(2026, 11, 1, 9, 30);

const VALID = {
  title: 'Teaching robots to remember',
  episodeNumber: '143',
  episodeType: 'full',
  description: 'Sarah talks to a robotics founder about memory, planning & "real" hardware.',
  audioUrl: 'https://cdn.example.com/waveform/ep143.mp3',
  duration: '48:00',
  fileSize: '44',
  publishDate: '2026-12-08',
  publishTime: '06:00',
  explicit: 'false',
  rightsConfirmed: true,
};

function filled(overrides = {}) {
  const wizard = new PodcastAudioStreamStepWizard({ now: () => NOW });
  for (const [name, value] of Object.entries({ ...VALID, ...overrides })) wizard.setField(name, value);
  return wizard;
}

test('starts on step one and blocks nextStep until the required fields are filled', () => {
  const wizard = new PodcastAudioStreamStepWizard({ now: () => NOW });
  assert.equal(wizard.currentIndex, 0);
  assert.equal(wizard.isFirstStep, true);
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(Object.keys(wizard.errors).sort(), ['description', 'episodeNumber', 'episodeType', 'title']);
  assert.equal(wizard.errors.title, 'Episode title is required.');
  assert.equal(wizard.previousStep(), false);
});

test('validateCurrentStep catches length, number and option problems', () => {
  const wizard = filled({ title: 'Hi', episodeNumber: '2.5', episodeType: 'teaser', description: 'Too short.' });
  const result = wizard.validateCurrentStep();
  assert.equal(result.valid, false);
  assert.match(result.errors.title, /at least 5/);
  assert.match(result.errors.episodeNumber, /whole number/);
  assert.match(result.errors.episodeType, /valid episode type/);
  assert.match(result.errors.description, /at least 20/);
  wizard.setField('episodeNumber', '0');
  assert.match(wizard.validateCurrentStep().errors.episodeNumber, /at least 1/);
});

test('the audio step checks the URL, duration and file size', () => {
  const wizard = filled({ audioUrl: 'http://cdn.example.com/ep.mp3', duration: '48:75', fileSize: '900' });
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.currentStep.id, 'audio');
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.audioUrl, /https/);
  assert.match(wizard.errors.duration, /48:00 or 1:02:30/);
  assert.match(wizard.errors.fileSize, /at most 500/);
  wizard.setField('audioUrl', 'https://cdn.example.com/ep.wav');
  wizard.setField('duration', '0:00');
  assert.match(wizard.validateCurrentStep().errors.audioUrl, /\.mp3/);
  assert.match(wizard.validateCurrentStep().errors.duration, /between 1 second and 24 hours/);
});

test('the release step rejects past dates, passed times and a missing rights check', () => {
  const wizard = filled({ publishDate: '2026-11-30', rightsConfirmed: false, explicit: '' });
  wizard.nextStep();
  wizard.nextStep();
  assert.equal(wizard.currentStep.id, 'release');
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.publishDate, /in the past/);
  assert.match(wizard.errors.rightsConfirmed, /rights/);
  assert.match(wizard.errors.explicit, /required/);

  wizard.setField('publishDate', '2026-12-01');
  wizard.setField('publishTime', '08:00');
  wizard.setField('rightsConfirmed', true);
  wizard.setField('explicit', 'true');
  assert.match(wizard.validateCurrentStep().errors.publishTime, /already passed/);
  wizard.setField('publishTime', '18:00');
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.isLastStep, true);

  wizard.setField('publishDate', '2026-02-30');
  assert.match(wizard.validateStep(2).errors.publishDate, /real date/);
});

test('previousStep keeps answers and step states follow progress', () => {
  const wizard = filled();
  wizard.nextStep();
  wizard.nextStep();
  assert.deepEqual(wizard.getStepStates(), ['complete', 'complete', 'current', 'upcoming']);
  assert.equal(wizard.previousStep(), true);
  assert.deepEqual(wizard.getStepStates(), ['complete', 'current', 'upcoming', 'upcoming']);
  assert.equal(wizard.getFormData().audioUrl, VALID.audioUrl);
});

test('pills can jump back freely but not past a step that fails', () => {
  const wizard = filled({ duration: '' });
  assert.equal(wizard.canVisit(1), true);
  assert.equal(wizard.canVisit(3), false);
  assert.equal(wizard.goToStep(3), false);
  wizard.setField('duration', '1:02:30');
  assert.equal(wizard.goToStep(3), true);
  assert.equal(wizard.goToStep(0), true);
  assert.equal(wizard.goToStep(0), false);
  assert.equal(wizard.canVisit(7), false);
});

test('getFormData trims text, parses numbers and keeps the checkbox a boolean', () => {
  const data = filled({ title: '  Spatial compute  ', rightsConfirmed: 'on' }).getFormData();
  assert.equal(data.title, 'Spatial compute');
  assert.equal(data.episodeNumber, 143);
  assert.equal(data.fileSize, 44);
  assert.equal(data.rightsConfirmed, true);
  assert.equal(new PodcastAudioStreamStepWizard().getFormData().rightsConfirmed, false);
});

test('the summary shows readable values and submit builds an escaped RSS item', () => {
  const wizard = filled();
  const groups = wizard.getSummary();
  assert.deepEqual(groups.map((g) => g.title), ['Episode', 'Audio', 'Release']);
  const values = Object.fromEntries(groups.flatMap((g) => g.items).map((item) => [item.name, item.value]));
  assert.equal(values.episodeType, 'Full episode');
  assert.equal(values.fileSize, '44 MB');
  assert.equal(values.explicit, 'Clean');
  assert.equal(values.rightsConfirmed, 'Confirmed');

  const outcome = wizard.submit();
  assert.equal(outcome.ok, true);
  assert.match(outcome.xml, /<title>Teaching robots to remember<\/title>/);
  assert.match(outcome.xml, /memory, planning &amp; &quot;real&quot; hardware\./);
  assert.match(outcome.xml, /<enclosure url="https:\/\/cdn\.example\.com\/waveform\/ep143\.mp3" length="46137344" type="audio\/mpeg"\/>/);
  assert.match(outcome.xml, /<itunes:duration>2880<\/itunes:duration>/);
  assert.match(outcome.xml, /<itunes:episode>143<\/itunes:episode>/);
  assert.match(outcome.xml, /<itunes:explicit>false<\/itunes:explicit>/);
  assert.ok(outcome.xml.includes(`<pubDate>${new Date(2026, 11, 8, 6, 0).toUTCString()}</pubDate>`));
  assert.equal(wizard.getStepStates()[3], 'complete');
});

test('submit jumps back to the first broken step', () => {
  const wizard = filled({ fileSize: '-1' });
  wizard.goToStep(3);
  const outcome = wizard.submit();
  assert.equal(outcome.ok, false);
  assert.equal(outcome.stepIndex, 1);
  assert.equal(wizard.currentStep.id, 'audio');
  assert.match(wizard.errors.fileSize, /at least 0.1/);
});

test('helpers parse durations, audio types, dates and XML safely', () => {
  assert.equal(parseDuration('48:00'), 2880);
  assert.equal(parseDuration('1:02:30'), 3750);
  assert.equal(parseDuration('95:10'), 5710);
  assert.equal(parseDuration('2880'), 2880);
  assert.equal(parseDuration('1:75:00'), null);
  assert.equal(parseDuration('an hour'), null);
  assert.equal(formatDuration(3750), '1:02:30');
  assert.equal(formatDuration(2880), '48:00');
  assert.equal(audioTypeFor('https://cdn.example.com/a/ep.M4A?token=1'), 'audio/x-m4a');
  assert.equal(audioTypeFor('ftp://cdn.example.com/ep.mp3'), null);
  assert.equal(audioTypeFor('https://localhost/ep.mp3'), null);
  assert.equal(audioTypeFor('not a url'), null);
  assert.equal(releaseDate('2026-12-08', '06:00').getHours(), 6);
  assert.equal(releaseDate('2026-13-01', '06:00'), null);
  assert.equal(releaseDate('2026-12-08', '25:00'), null);
  assert.equal(escapeXml(`<a href='x'>&</a>`), '&lt;a href=&apos;x&apos;&gt;&amp;&lt;/a&gt;');
});

test('rejects unknown fields and step lists that are too short', () => {
  assert.throws(() => new PodcastAudioStreamStepWizard().setField('guest', 'Ada'), RangeError);
  assert.throws(() => new PodcastAudioStreamStepWizard({ steps: [{ id: 'one', title: 'One', fields: [] }] }), TypeError);
});
