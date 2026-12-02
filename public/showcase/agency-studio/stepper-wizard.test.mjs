import test from 'node:test';
import assert from 'node:assert/strict';
import { AgencyStudioStepWizard, bookingToText, localToday, parseDay, sprintEndDate } from './stepper-wizard.js';

// 2026-12-01 is a Tuesday. Every test uses it as "today" so the date rules stay stable.
const TODAY = '2026-12-01';

const VALID = {
  company: '  Northwind Coffee  ',
  contactEmail: 'Maya@Northwind.example',
  teamSize: '6',
  sprintType: 'landing',
  deliverables: ['copy', 'wireframes'],
  days: '5',
  startDate: '2026-12-07',
  format: 'remote',
  city: '',
  notes: '',
};

function filled(overrides = {}) {
  const wizard = new AgencyStudioStepWizard({ today: () => TODAY });
  for (const [name, value] of Object.entries({ ...VALID, ...overrides })) wizard.setField(name, value);
  return wizard;
}

test('starts on the team step and blocks Next until it is filled in', () => {
  const wizard = new AgencyStudioStepWizard({ today: () => TODAY });
  assert.equal(wizard.currentStep.id, 'team');
  assert.equal(wizard.isFirstStep, true);
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(Object.keys(wizard.errors).sort(), ['company', 'contactEmail', 'teamSize']);
  assert.equal(wizard.errors.company, 'Company name is required.');
});

test('validateCurrentStep catches a bad email and an out of range team size', () => {
  const wizard = filled({ contactEmail: 'maya@northwind', teamSize: '2.5' });
  const result = wizard.validateCurrentStep();
  assert.equal(result.valid, false);
  assert.match(result.errors.contactEmail, /name@company\.com/);
  assert.match(result.errors.teamSize, /whole number/);
  wizard.setField('teamSize', '41');
  assert.match(wizard.validateCurrentStep().errors.teamSize, /at most 40/);
  assert.equal(wizard.errors.contactEmail !== undefined, true);
});

test('the sprint step needs a type, at least one deliverable, and 4 days for a prototype', () => {
  const wizard = filled({ sprintType: '', deliverables: [] });
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.nextStep(), false);
  assert.equal(wizard.errors.sprintType, 'Choose a sprint type.');
  assert.equal(wizard.errors.deliverables, 'Pick at least one of the deliverables.');

  wizard.setField('sprintType', 'ux');
  wizard.setField('deliverables', ['prototype']);
  wizard.setField('days', '3');
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.days, /at least 4 working days/);
  wizard.setField('days', '4');
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.currentStep.id, 'schedule');
});

test('start date must be a real weekday from today on', () => {
  const wizard = filled();
  wizard.goToStep(2);
  const errorFor = (value) => {
    wizard.setField('startDate', value);
    return wizard.validateCurrentStep().errors.startDate;
  };
  assert.match(errorFor('2026-11-30'), /in the past/);
  assert.match(errorFor('2026-12-05'), /weekday/);
  assert.match(errorFor('2026-02-30'), /real date/);
  assert.equal(errorFor(TODAY), undefined);
});

test('city is only required for on site workshops', () => {
  const wizard = filled();
  wizard.goToStep(2);
  assert.equal(wizard.validateCurrentStep().valid, true);
  wizard.setField('format', 'onsite');
  assert.equal(wizard.validateCurrentStep().errors.city, 'City is required.');
  wizard.setField('city', 'Lisbon');
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.isLastStep, true);
});

test('previousStep keeps answers and step states follow progress', () => {
  const wizard = filled();
  wizard.nextStep();
  wizard.nextStep();
  assert.deepEqual(wizard.getStepStates(), ['complete', 'complete', 'current', 'upcoming']);
  assert.equal(wizard.previousStep(), true);
  assert.deepEqual(wizard.getStepStates(), ['complete', 'current', 'upcoming', 'upcoming']);
  assert.equal(wizard.getFormData().sprintType, 'landing');
  wizard.previousStep();
  assert.equal(wizard.previousStep(), false);
});

test('pills jump back freely but never past a step that fails', () => {
  const wizard = filled({ deliverables: [] });
  assert.equal(wizard.canVisit(1), true);
  assert.equal(wizard.canVisit(3), false);
  assert.equal(wizard.goToStep(3), false);
  wizard.setField('deliverables', ['moodboard']);
  assert.equal(wizard.goToStep(3), true);
  assert.equal(wizard.goToStep(0), true);
  assert.equal(wizard.canVisit(-1), false);
  assert.equal(wizard.canVisit(7), false);
});

test('getFormData trims text, lower-cases the email, parses numbers and orders deliverables', () => {
  const data = filled({ deliverables: ['copy', 'nonsense', 'moodboard'] }).getFormData();
  assert.equal(data.company, 'Northwind Coffee');
  assert.equal(data.contactEmail, 'maya@northwind.example');
  assert.equal(data.teamSize, 6);
  assert.equal(data.days, 5);
  assert.deepEqual(data.deliverables, ['moodboard', 'copy']);
});

test('summary uses option labels and hides the city for remote sprints', () => {
  const groups = filled().getSummary();
  assert.deepEqual(groups.map((g) => g.title), ['Team', 'Sprint', 'Schedule']);
  const values = Object.fromEntries(groups.flatMap((g) => g.items).map((item) => [item.name, item.value]));
  assert.equal(values.teamSize, '6 people');
  assert.equal(values.sprintType, 'Landing page sprint');
  assert.equal(values.deliverables, 'Wireframes, Hero copy');
  assert.equal(values.startDate, 'Monday 2026-12-07');
  assert.equal(values.format, 'Remote');
  assert.equal(values.notes, 'Not set');
  assert.equal('city' in values, false);
  const onsite = filled({ format: 'onsite', city: 'Lisbon' }).getSummary().flatMap((g) => g.items);
  assert.equal(onsite.find((item) => item.name === 'city').value, 'Lisbon');
});

test('submit builds the booking and works out the end date without weekends', () => {
  const wizard = filled({ format: 'onsite', city: 'Lisbon', notes: 'Two people join remotely.' });
  const outcome = wizard.submit();
  assert.equal(outcome.ok, true);
  assert.deepEqual(outcome.booking, {
    company: 'Northwind Coffee',
    contactEmail: 'maya@northwind.example',
    teamSize: 6,
    sprint: 'Landing page sprint',
    deliverables: ['Wireframes', 'Hero copy'],
    workingDays: 5,
    starts: '2026-12-07',
    ends: '2026-12-11',
    format: 'On site in Lisbon',
    notes: 'Two people join remotely.',
  });
  assert.equal(wizard.getStepStates()[3], 'complete');
  const text = bookingToText(outcome.booking);
  assert.match(text, /^Design sprint booking: Northwind Coffee/);
  assert.match(text, /Dates: 2026-12-07 to 2026-12-11/);
  assert.match(text, /Notes: Two people join remotely\./);
});

test('submit sends you back to the first broken step', () => {
  const wizard = filled({ startDate: '2026-12-06' });
  const outcome = wizard.submit();
  assert.equal(outcome.ok, false);
  assert.equal(outcome.stepIndex, 2);
  assert.equal(wizard.currentStep.id, 'schedule');
  assert.match(wizard.errors.startDate, /weekday/);
});

test('date helpers handle weekends, bad input and local today', () => {
  assert.equal(sprintEndDate('2026-12-10', 4), '2026-12-15');
  assert.equal(sprintEndDate('2026-12-07', 1), '2026-12-07');
  assert.equal(sprintEndDate('not a date', 3), null);
  assert.equal(parseDay('2026-13-01'), null);
  assert.equal(parseDay('2026-12-01').getUTCDay(), 2);
  assert.equal(localToday(new Date(2026, 0, 9, 23, 30)), '2026-01-09');
});

test('rejects unknown fields and step lists that are too short', () => {
  assert.throws(() => new AgencyStudioStepWizard().setField('budget', 1), RangeError);
  assert.throws(() => new AgencyStudioStepWizard({ steps: [{ id: 'only', title: 'Only', fields: [] }] }), TypeError);
});
