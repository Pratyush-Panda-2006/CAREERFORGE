import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FitnessCrossfitProStepWizard,
  estimateWorkoutMetrics,
  checkField,
} from './stepper-wizard.js';

const VALID_INPUT = {
  wodName: 'Morning Engine 20',
  modality: 'amrap',
  division: 'rx',
  durationMin: '20',
  workSec: '40',
  restSec: '20',
  bodyWeightKg: '75',
  hrZone: 'zone4',
  coachNotes: 'Keep wall balls unbroken',
};

function createFilledWizard(overrides = {}) {
  const wizard = new FitnessCrossfitProStepWizard();
  for (const [key, value] of Object.entries({ ...VALID_INPUT, ...overrides })) {
    wizard.set(key, value);
  }
  return wizard;
}

test('starts at step 0 and blocks nextStep() until Step 1 passes validation', () => {
  const wizard = new FitnessCrossfitProStepWizard();
  assert.equal(wizard.index, 0);
  assert.equal(wizard.isFirst, true);
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(Object.keys(wizard.errors).sort(), ['division', 'modality', 'wodName']);
  assert.equal(wizard.index, 0);
});

test('validateCurrentStep enforces WOD title length and character rules', () => {
  const wizard = createFilledWizard({ wodName: 'ab' });
  let res = wizard.validateCurrentStep();
  assert.equal(res.valid, false);
  assert.match(res.errors.wodName, /between 3 and 40/);

  wizard.set('wodName', '_InvalidStart');
  res = wizard.validateCurrentStep();
  assert.equal(res.valid, false);
  assert.match(res.errors.wodName, /start with a letter or number/);

  wizard.set('wodName', 'Fran Benchmark');
  assert.equal(wizard.validateCurrentStep().valid, true);
});

test('enforces cross-step validation gates for modality and division limits', () => {
  const tabataTooLong = createFilledWizard({
    modality: 'tabata',
    durationMin: '30',
    workSec: '20',
    restSec: '10',
  });
  assert.equal(tabataTooLong.nextStep(), true);
  assert.equal(tabataTooLong.nextStep(), false);
  assert.match(tabataTooLong.errors.durationMin, /Tabata sprint blocks cannot exceed 24 minutes/);

  const scaledTooLong = createFilledWizard({
    division: 'scaled',
    durationMin: '50',
  });
  assert.equal(scaledTooLong.nextStep(), true);
  assert.equal(scaledTooLong.nextStep(), false);
  assert.match(scaledTooLong.errors.durationMin, /Scaled division workouts are capped at 45/);

  const emomOverflow = createFilledWizard({
    modality: 'emom',
    workSec: '50',
    restSec: '15',
  });
  emomOverflow.nextStep();
  assert.equal(emomOverflow.nextStep(), false);
  assert.match(emomOverflow.errors.restSec, /Work \+ Rest cannot exceed 60 seconds/);
});

test('enforces Tabata HR zone gate on Step 3', () => {
  const wizard = createFilledWizard({
    modality: 'tabata',
    durationMin: '16',
    workSec: '20',
    restSec: '10',
    hrZone: 'zone2',
  });
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.hrZone, /Zone 3 or higher/);

  wizard.set('hrZone', 'zone4');
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.isLast, true);
});

test('previousStep preserves values and updates dynamic step indicator states', () => {
  const wizard = createFilledWizard();
  assert.deepEqual(wizard.getStepStates(), ['current', 'todo', 'todo', 'todo']);
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.nextStep(), true);
  assert.deepEqual(wizard.getStepStates(), ['done', 'done', 'current', 'todo']);

  assert.equal(wizard.previousStep(), true);
  assert.equal(wizard.index, 1);
  assert.deepEqual(wizard.getStepStates(), ['done', 'current', 'todo', 'todo']);
  assert.equal(wizard.getFormData().wodName, 'Morning Engine 20');

  assert.equal(wizard.previousStep(), true);
  assert.equal(wizard.previousStep(), false);
});

test('canReach and goToStep allow jumping back freely and prevent skipping invalid steps', () => {
  const wizard = createFilledWizard({ durationMin: '' });
  assert.equal(wizard.canReach(1), true);
  assert.equal(wizard.canReach(2), false);
  assert.equal(wizard.goToStep(3), false);

  wizard.set('durationMin', '20');
  assert.equal(wizard.goToStep(3), true);
  assert.equal(wizard.index, 3);
  assert.equal(wizard.goToStep(0), true);
  assert.equal(wizard.index, 0);
  assert.equal(wizard.canReach(-1), false);
  assert.equal(wizard.canReach(9), false);
});

test('getFormData trims text and parses numeric fields accurately', () => {
  const wizard = createFilledWizard({
    wodName: '  Hero WOD Murph  ',
    durationMin: ' 45 ',
    bodyWeightKg: ' 72.5 ',
    coachNotes: '   ',
  });
  const data = wizard.getFormData();
  assert.equal(data.wodName, 'Hero WOD Murph');
  assert.equal(data.durationMin, 45);
  assert.equal(data.bodyWeightKg, 72.5);
  assert.equal(data.coachNotes, '');

  const badNum = createFilledWizard({ durationMin: 'twenty' }).getFormData();
  assert.ok(Number.isNaN(badNum.durationMin));
});

test('getSummary and finish() aggregate readable labels and compute calorie projections', () => {
  const wizard = createFilledWizard();
  wizard.nextStep();
  wizard.nextStep();
  wizard.nextStep();

  const summary = wizard.getSummary();
  assert.equal(summary.length, 3);
  assert.equal(summary[0].items[0].value, 'Morning Engine 20');
  assert.match(summary[0].items[1].value, /AMRAP/);

  const outcome = wizard.finish();
  assert.equal(outcome.ok, true);
  assert.equal(wizard.getStepStates()[3], 'done');
  assert.ok(outcome.metrics.estimatedCalories > 0);
  assert.equal(outcome.spec.schedule.estimatedRounds, 20);
  assert.equal(outcome.spec.title, 'Morning Engine 20');

  const directMetrics = estimateWorkoutMetrics(wizard.getFormData());
  assert.deepEqual(outcome.metrics, directMetrics);
  assert.equal(checkField('coachNotes', { coachNotes: 'a'.repeat(121) }) !== null, true);
});
