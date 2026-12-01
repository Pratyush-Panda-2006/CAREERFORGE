import test from 'node:test';
import assert from 'node:assert/strict';
import { NonprofitImpactStepWizard, daysUntil, localToday } from './stepper-wizard.js';

const TODAY = '2026-12-01';
const VALID = {
  organizerName: 'Asha Verma',
  email: 'asha@example.org',
  groupType: 'school',
  siteName: 'River buffer',
  region: 'asia',
  areaHectares: '2.35',
  landPermission: true,
  plantingDate: '2027-01-15',
  saplings: '600',
  volunteers: '12'
};

function filled(overrides = {}) {
  const wizard = new NonprofitImpactStepWizard({ today: TODAY });
  for (const [name, value] of Object.entries({ ...VALID, ...overrides })) wizard.setField(name, value);
  return wizard;
}

test('the first step blocks Next until required fields are filled', () => {
  const wizard = new NonprofitImpactStepWizard({ today: TODAY });
  assert.equal(wizard.currentIndex, 0);
  assert.equal(wizard.isFirstStep, true);
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(Object.keys(wizard.errors), ['organizerName', 'email', 'groupType']);
  assert.equal(wizard.errors.organizerName, 'Your name is required.');
  assert.equal(wizard.previousStep(), false);
});

test('validateCurrentStep checks email format, lengths and radio choices', () => {
  const wizard = filled({ email: 'asha@', organizerName: 'A', groupType: 'club' });
  const result = wizard.validateCurrentStep();
  assert.equal(result.valid, false);
  assert.match(result.errors.email, /name@example\.org/);
  assert.match(result.errors.organizerName, /at least 2/);
  assert.match(result.errors.groupType, /from the list/);
  wizard.setField('email', 'asha@example.org');
  assert.equal(wizard.errors.email, undefined);
});

test('site step needs a valid area and landowner permission', () => {
  const wizard = filled({ areaHectares: '0.05', landPermission: false });
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.currentStep.id, 'site');
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.areaHectares, /at least 0.1/);
  assert.match(wizard.errors.landPermission, /landowner/);
  wizard.setField('areaHectares', '1.234');
  wizard.setField('landPermission', true);
  assert.match(wizard.validateCurrentStep().errors.areaHectares, /2 decimal places/);
  wizard.setField('areaHectares', '2.35');
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.currentStep.id, 'plan');
});

test('planting date must be after today and within a year', () => {
  for (const [date, pattern] of [['2026-12-01', /after today/], ['2027-12-05', /within 365 days/], ['2027-02-30', /not a real date/]]) {
    const wizard = filled({ plantingDate: date });
    wizard.goToStep(2);
    assert.match(wizard.validateCurrentStep().errors.plantingDate, pattern);
  }
  assert.equal(daysUntil('2026-12-02', TODAY), 1);
  assert.equal(daysUntil('nope', TODAY), null);
  assert.match(localToday(new Date(2026, 0, 5)), /^2026-01-05$/);
});

test('saplings have to fit the volunteer count', () => {
  const wizard = filled({ saplings: '1000', volunteers: '10' });
  assert.equal(wizard.goToStep(2), true);
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.volunteers, /at least 17 volunteers/);
  wizard.setField('volunteers', '17');
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.isLastStep, true);
  assert.equal(wizard.nextStep(), false);
});

test('pills can go back freely but not skip past a failing step', () => {
  const wizard = filled({ siteName: '' });
  assert.equal(wizard.canOpen(1), true);
  assert.equal(wizard.canOpen(2), false);
  assert.equal(wizard.goToStep(3), false);
  assert.equal(wizard.canOpen(9), false);
  assert.equal(wizard.goToStep(1), true);
  assert.equal(wizard.goToStep(0), true);
  assert.deepEqual(wizard.getStepStates(), ['current', 'upcoming', 'upcoming', 'upcoming']);
  wizard.setField('siteName', 'River buffer');
  assert.equal(wizard.goToStep(3), true);
  assert.deepEqual(wizard.getStepStates(), ['complete', 'complete', 'complete', 'current']);
});

test('getFormData parses numbers, checkboxes and trims text', () => {
  const wizard = filled({ organizerName: '  Asha Verma  ', saplings: ' 600 ', areaHectares: 'x' });
  const data = wizard.getFormData();
  assert.equal(data.organizerName, 'Asha Verma');
  assert.equal(data.saplings, 600);
  assert.equal(data.areaHectares, null);
  assert.equal(data.landPermission, true);
  assert.equal(filled({ landPermission: 'on' }).getFormData().landPermission, true);
  assert.equal(new NonprofitImpactStepWizard({ today: TODAY }).getFormData().landPermission, false);
  assert.throws(() => wizard.setField('nope', 1), RangeError);
});

test('summary and plan figures read nicely on the review step', () => {
  const wizard = filled();
  const summary = wizard.getSummary();
  assert.deepEqual(summary.map((group) => group.title), ['Organizer', 'Site', 'Planting plan']);
  const site = Object.fromEntries(summary[1].items.map((item) => [item.name, item.value]));
  assert.deepEqual(site, { siteName: 'River buffer', region: 'Asia', areaHectares: '2.35 ha', landPermission: 'Confirmed' });
  assert.equal(summary[0].items[2].value, 'School or university');
  assert.deepEqual(wizard.getPlanFigures(), { perVolunteer: 50, perHectare: 255, daysAway: 45 });
});

test('submit jumps to the first broken step, then builds the brief', () => {
  const wizard = filled({ region: '' });
  wizard.currentIndex = 3;
  const failed = wizard.submit();
  assert.equal(failed.ok, false);
  assert.equal(failed.stepIndex, 1);
  assert.equal(wizard.currentIndex, 1);
  assert.ok(failed.errors.region);

  wizard.setField('region', 'asia');
  const ok = wizard.submit();
  assert.equal(ok.ok, true);
  assert.equal(ok.brief.split('\n')[0], 'Community planting day: River buffer (Asia)');
  assert.match(ok.brief, /Date: 2027-01-15, 45 days from today/);
  assert.match(ok.brief, /Volunteers: 12 \(about 50 saplings each\)/);
  wizard.goToStep(3);
  assert.equal(wizard.getStepStates()[3], 'current');
});

test('reset clears values, errors and position', () => {
  const wizard = filled();
  wizard.goToStep(3);
  wizard.submit();
  wizard.reset();
  assert.equal(wizard.currentIndex, 0);
  assert.equal(wizard.finished, false);
  assert.equal(wizard.values.organizerName, '');
  assert.equal(wizard.values.landPermission, false);
  assert.throws(() => new NonprofitImpactStepWizard({ steps: [] }), TypeError);
});
