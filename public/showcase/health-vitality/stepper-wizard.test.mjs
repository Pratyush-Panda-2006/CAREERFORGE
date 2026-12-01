import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthVitalityStepWizard, parseIsoDate, timeToMinutes } from './stepper-wizard.js';

const TODAY = '2026-03-10';

const VALID = {
  nickname: '  Lunch break walk ',
  habit: 'walking',
  experience: 'returning',
  days: ['fri', 'mon', 'wed'],
  dayPart: 'afternoon',
  reminder: '12:30',
  dailyTarget: '20',
  startDate: '2026-03-16'
};

function filled(overrides = {}) {
  const wizard = new HealthVitalityStepWizard({ today: TODAY });
  for (const [name, value] of Object.entries({ ...VALID, ...overrides })) wizard.setField(name, value);
  return wizard;
}

test('starts on step one and blocks next until the required fields are set', () => {
  const wizard = new HealthVitalityStepWizard({ today: TODAY });
  assert.equal(wizard.currentIndex, 0);
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(Object.keys(wizard.errors).sort(), ['experience', 'habit', 'nickname']);
  assert.equal(wizard.errors.nickname, 'Plan name is required.');
  assert.equal(wizard.currentIndex, 0);
});

test('validateCurrentStep checks length and option values', () => {
  const wizard = filled({ nickname: 'x', habit: 'skydiving' });
  const result = wizard.validateCurrentStep();
  assert.equal(result.valid, false);
  assert.match(result.errors.nickname, /at least 2/);
  assert.match(result.errors.habit, /valid habit/);
  wizard.setField('nickname', 'Morning walk');
  wizard.setField('habit', 'walking');
  assert.equal(wizard.validateCurrentStep().valid, true);
});

test('schedule needs a day and a reminder inside the chosen part of the day', () => {
  const wizard = filled({ days: [], reminder: '19:00' });
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.currentStep.id, 'schedule');
  assert.equal(wizard.nextStep(), false);
  assert.equal(wizard.errors.days, 'Pick at least one day.');
  assert.match(wizard.errors.reminder, /afternoon \(12:00 to 16:59\)/);

  wizard.setField('days', ['tue']);
  wizard.setField('dayPart', 'evening');
  wizard.setField('reminder', '7pm');
  assert.match(wizard.validateCurrentStep().errors.reminder, /look like 07:30/);
  wizard.setField('reminder', '19:00');
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.currentStep.id, 'target');
});

test('the daily target range follows the habit and must be a whole number', () => {
  const wizard = filled({ habit: 'hydration', dailyTarget: '40' });
  wizard.goToStep(2);
  assert.match(wizard.validateCurrentStep().errors.dailyTarget, /between 1 and 20 glasses/);
  wizard.setField('dailyTarget', '2.5');
  assert.match(wizard.validateCurrentStep().errors.dailyTarget, /whole number/);
  wizard.setField('dailyTarget', 'abc');
  assert.match(wizard.validateCurrentStep().errors.dailyTarget, /must be a number/);
  wizard.setField('dailyTarget', '8');
  assert.equal(wizard.validateCurrentStep().valid, true);
});

test('start date has to be a real date from today up to 60 days ahead', () => {
  const wizard = filled();
  wizard.goToStep(2);
  for (const [value, pattern] of [
    ['2026-03-09', /in the past/],
    ['2026-05-10', /within 60 days/],
    ['2026-02-30', /real date/],
    ['10/03/2026', /real date/]
  ]) {
    wizard.setField('startDate', value);
    assert.match(wizard.validateCurrentStep().errors.startDate, pattern, value);
  }
  for (const value of [TODAY, '2026-05-09']) {
    wizard.setField('startDate', value);
    assert.equal(wizard.validateCurrentStep().valid, true, value);
  }
});

test('previousStep keeps answers and the pills follow progress', () => {
  const wizard = filled();
  wizard.nextStep();
  wizard.nextStep();
  assert.deepEqual(wizard.getStepStates(), ['complete', 'complete', 'current', 'upcoming']);
  assert.equal(wizard.previousStep(), true);
  assert.deepEqual(wizard.getStepStates(), ['complete', 'current', 'upcoming', 'upcoming']);
  assert.equal(wizard.getFormData().reminder, '12:30');
  wizard.previousStep();
  assert.equal(wizard.previousStep(), false);
});

test('pills jump back freely but never past a step that fails', () => {
  const wizard = filled({ reminder: '' });
  assert.equal(wizard.canVisit(1), true);
  assert.equal(wizard.canVisit(3), false);
  assert.equal(wizard.goToStep(3), false);
  wizard.setField('reminder', '13:15');
  assert.equal(wizard.goToStep(3), true);
  assert.equal(wizard.goToStep(0), true);
  assert.equal(wizard.canVisit(7), false);
});

test('getFormData trims text, orders days Mon to Sun and parses numbers', () => {
  const data = filled().getFormData();
  assert.equal(data.nickname, 'Lunch break walk');
  assert.deepEqual(data.days, ['mon', 'wed', 'fri']);
  assert.equal(data.dailyTarget, 20);
  assert.deepEqual(new HealthVitalityStepWizard().getFormData().days, []);
});

test('summary uses option labels and units, submit builds the plan', () => {
  const wizard = filled();
  const groups = wizard.getSummary();
  assert.deepEqual(groups.map((group) => group.title), ['Habit', 'Schedule', 'Target']);
  const values = Object.fromEntries(groups.flatMap((group) => group.items).map((item) => [item.name, item.value]));
  assert.equal(values.habit, 'Walking');
  assert.equal(values.experience, 'Picking it back up');
  assert.equal(values.days, 'Mon, Wed, Fri');
  assert.equal(values.dayPart, 'Afternoon');
  assert.equal(values.dailyTarget, '20 minutes');

  const outcome = wizard.submit();
  assert.equal(outcome.ok, true);
  assert.equal(outcome.plan.weeklyTotal, '60 minutes');
  assert.equal(outcome.plan.text, 'Walking, 20 minutes on Mon, Wed and Fri, reminder at 12:30, starting 2026-03-16. That adds up to 60 minutes a week.');
  assert.equal(wizard.getStepStates()[3], 'complete');
  wizard.goToStep(3);
  assert.equal(wizard.submit().ok, true);
  assert.deepEqual(wizard.getStepStates(), ['complete', 'complete', 'complete', 'complete']);
  wizard.setField('reminder', '13:00');
  assert.equal(wizard.getStepStates()[3], 'current');
});

test('submit goes back to the first step that fails', () => {
  const wizard = filled({ dayPart: 'morning' });
  const outcome = wizard.submit();
  assert.equal(outcome.ok, false);
  assert.equal(outcome.stepIndex, 1);
  assert.equal(wizard.currentStep.id, 'schedule');
  assert.match(wizard.errors.reminder, /morning/);
});

test('rejects unknown fields, unknown days and bad step lists', () => {
  assert.throws(() => new HealthVitalityStepWizard().setField('weight', 1), RangeError);
  assert.throws(() => new HealthVitalityStepWizard({ steps: [] }), TypeError);
  const wizard = filled({ days: ['mon', 'funday'] });
  wizard.goToStep(1);
  assert.match(wizard.validateCurrentStep().errors.days, /valid days/);
});

test('date and time helpers are strict', () => {
  assert.equal(parseIsoDate('2026-02-28').getDate(), 28);
  assert.equal(parseIsoDate('2026-13-01'), null);
  assert.equal(timeToMinutes('07:30'), 450);
  assert.equal(timeToMinutes('24:00'), null);
  assert.equal(timeToMinutes('7:30'), null);
});
