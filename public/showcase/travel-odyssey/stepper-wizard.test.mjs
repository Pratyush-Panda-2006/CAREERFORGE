import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TravelOdysseyStepWizard, addDays, parseIsoDate } from './stepper-wizard.js';

// Fixed "today" so the notice and season rules give the same answer on every run.
const now = () => new Date(2026, 11, 1, 10, 30);

const VALID = {
  leadName: 'Maya Lindqvist',
  email: ' Maya@Example.com ',
  partySize: '3',
  expedition: 'aurora',
  departureDate: '2027-01-20',
  nights: '6',
  lodging: 'cabin',
  rooms: '2',
  notes: 'One vegetarian.'
};

function filled(overrides = {}) {
  const wizard = new TravelOdysseyStepWizard({ now });
  for (const [name, value] of Object.entries({ ...VALID, ...overrides })) wizard.setField(name, value);
  return wizard;
}

test('nextStep is blocked until the first step passes', () => {
  const wizard = new TravelOdysseyStepWizard({ now });
  assert.equal(wizard.currentIndex, 0);
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(Object.keys(wizard.errors).sort(), ['email', 'leadName', 'partySize']);
  assert.equal(wizard.errors.leadName, 'Lead traveller name is required.');

  wizard.setField('leadName', 'Maya');
  wizard.setField('email', 'maya@example');
  wizard.setField('partySize', '2.5');
  const result = wizard.validateCurrentStep();
  assert.match(result.errors.email, /name@example\.com/);
  assert.match(result.errors.partySize, /whole number/);
  assert.equal(wizard.errors.leadName, undefined);
});

test('departure needs 14 days of notice and a date inside the trip season', () => {
  const wizard = filled({ departureDate: '2026-12-10' });
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.departureDate, /14 days/);
  assert.equal(wizard.earliestDeparture(), '2026-12-15');

  wizard.setField('expedition', 'patagonia');
  wizard.setField('departureDate', '2027-07-04');
  wizard.setField('nights', '9');
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.departureDate, /November to March, not in July/);

  wizard.setField('departureDate', '2026-02-30');
  assert.match(wizard.validateCurrentStep().errors.departureDate, /real date/);
  wizard.setField('departureDate', '2027-12-02');
  assert.equal(wizard.nextStep(), true);
});

test('nights follow the range of the chosen expedition', () => {
  const wizard = filled({ nights: '14' });
  wizard.nextStep();
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.nights, /4 to 10 nights/);
  wizard.setField('expedition', 'kyoto');
  wizard.setField('departureDate', '2027-07-04');
  wizard.setField('nights', '12');
  assert.equal(wizard.nextStep(), true);
});

test('rooms have to fit the party for the chosen lodging', () => {
  const wizard = filled({ rooms: '1' });
  wizard.goToStep(2);
  assert.equal(wizard.currentStep.id, 'stay');
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.rooms, /3 travellers need at least 2 private cabins/);
  wizard.setField('lodging', 'lodge');
  assert.equal(wizard.validateCurrentStep().valid, true);
  wizard.setField('rooms', '4');
  assert.match(wizard.validateCurrentStep().errors.rooms, /more rooms than travellers/);
  wizard.setField('notes', 'x'.repeat(281));
  assert.match(wizard.validateCurrentStep().errors.notes, /at most 280/);
});

test('previousStep keeps answers and pills only jump past valid steps', () => {
  const wizard = filled({ email: 'nope' });
  assert.equal(wizard.canVisit(1), false);
  assert.equal(wizard.goToStep(3), false);
  wizard.setField('email', 'maya@example.com');
  assert.equal(wizard.goToStep(3), true);
  assert.deepEqual(wizard.getStepStates(), ['complete', 'complete', 'complete', 'current']);
  assert.equal(wizard.previousStep(), true);
  assert.equal(wizard.goToStep(0), true);
  assert.equal(wizard.previousStep(), false);
  assert.equal(wizard.getFormData().nights, 6);
  assert.equal(wizard.canVisit(7), false);
});

test('changing the party size later reopens the stay gate', () => {
  const wizard = filled();
  assert.equal(wizard.goToStep(3), true);
  wizard.goToStep(0);
  wizard.setField('partySize', '6');
  assert.equal(wizard.canVisit(3), false);
  assert.equal(wizard.goToStep(2), true);
  assert.match(wizard.validateCurrentStep().errors.rooms, /at least 3 private cabins/);
});

test('getFormData trims, lower-cases the email and parses numbers', () => {
  const data = filled({ leadName: '  Maya  ' }).getFormData();
  assert.equal(data.leadName, 'Maya');
  assert.equal(data.email, 'maya@example.com');
  assert.equal(data.partySize, 3);
  assert.equal(data.rooms, 2);
  assert.equal(data.departureDate, '2027-01-20');
});

test('summary shows labels and the return date, submit builds the request', () => {
  const wizard = filled();
  const groups = wizard.getSummary();
  assert.deepEqual(groups.map((group) => group.title), ['Travellers', 'Voyage', 'Stay']);
  const values = Object.fromEntries(groups.flatMap((group) => group.items).map((item) => [item.name, item.value]));
  assert.equal(values.expedition, 'Reykjavik Aurora Glaciers');
  assert.equal(values.nights, '6 nights');
  assert.equal(values.returnDate, '2027-01-26');
  assert.equal(values.lodging, 'Private cabin');

  const outcome = wizard.submit();
  assert.equal(outcome.ok, true);
  assert.deepEqual(outcome.request.expedition, {
    id: 'aurora', name: 'Reykjavik Aurora Glaciers', departure: '2027-01-20', nights: 6, returnDate: '2027-01-26'
  });
  assert.deepEqual(outcome.request.stay, { lodging: 'cabin', rooms: 2, notes: 'One vegetarian.' });
  assert.equal(wizard.getStepStates()[3], 'complete');
});

test('submit moves back to the first step that fails', () => {
  const wizard = filled({ nights: '' });
  const outcome = wizard.submit();
  assert.equal(outcome.ok, false);
  assert.equal(outcome.stepIndex, 1);
  assert.equal(wizard.currentStep.id, 'voyage');
  assert.equal(wizard.errors.nights, 'Nights is required.');
});

test('date helpers handle month ends and bad input', () => {
  assert.equal(addDays('2027-01-28', 6), '2027-02-03');
  assert.equal(addDays('2028-02-27', 2), '2028-02-29');
  assert.equal(addDays('soon', 3), null);
  assert.equal(parseIsoDate('2027-13-01'), null);
  assert.throws(() => new TravelOdysseyStepWizard().setField('nope', 1), RangeError);
  assert.throws(() => new TravelOdysseyStepWizard({ steps: [] }), TypeError);
});
