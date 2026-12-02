import test from 'node:test';
import assert from 'node:assert/strict';
import { CulinaryBistroStepWizard, checkEventDate, formatEventDate, parseIsoDate } from './stepper-wizard.js';

// 2026-12-01 is a Tuesday; 2026-12-12 a Saturday; 2026-12-07 a Monday.
const TODAY = '2026-12-01';

const VALID = {
  occasion: 'anniversary',
  eventDate: '2026-12-12',
  seating: '19:30',
  guests: '12',
  menu: 'tasting',
  pairing: 'classic',
  dietary: ['vegetarian', 'nut-allergy'],
  notes: '  Two vegetarian guests  ',
  fullName: 'Camille Martin',
  email: 'Camille@Example.com',
  phone: '+33 1 23 45 67 89'
};

function filled(overrides = {}) {
  const wizard = new CulinaryBistroStepWizard({ today: TODAY });
  for (const [name, value] of Object.entries({ ...VALID, ...overrides })) wizard.setField(name, value);
  return wizard;
}

test('starts on the event step and blocks nextStep until it is filled', () => {
  const wizard = new CulinaryBistroStepWizard({ today: TODAY });
  assert.equal(wizard.currentStep.id, 'event');
  assert.equal(wizard.isFirstStep, true);
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(Object.keys(wizard.errors).sort(), ['eventDate', 'guests', 'occasion', 'seating']);
  assert.equal(wizard.errors.guests, 'Guests is required.');
});

test('event date needs notice, stays in the booking window and skips Mondays', () => {
  assert.equal(checkEventDate('2026-12-12', TODAY), null);
  assert.match(checkEventDate('2026-12-02', TODAY), /2 days notice/);
  assert.match(checkEventDate('2026-11-20', TODAY), /2 days notice/);
  assert.match(checkEventDate('2027-07-01', TODAY), /180 days ahead/);
  assert.match(checkEventDate('2026-12-07', TODAY), /closed on Mondays/);
  assert.equal(checkEventDate('2026-02-30', TODAY), 'Pick a real date.');
  assert.equal(parseIsoDate('12/12/2026'), null);
  assert.equal(formatEventDate('2026-12-12'), 'Saturday 12 December 2026');
});

test('validateCurrentStep checks the guest range and whole numbers', () => {
  const wizard = filled({ guests: '30' });
  assert.match(wizard.validateCurrentStep().errors.guests, /at most 24/);
  wizard.setField('guests', '7.5');
  assert.match(wizard.validateCurrentStep().errors.guests, /whole number/);
  wizard.setField('guests', '4');
  assert.match(wizard.validateCurrentStep().errors.guests, /at least 6/);
  wizard.setField('guests', '6');
  assert.equal(wizard.validateCurrentStep().valid, true);
});

test('grand cru pairing is only allowed with the tasting menu', () => {
  const wizard = filled({ menu: 'seasonal', pairing: 'grandcru' });
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.currentStep.id, 'menu');
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.pairing, /7-course tasting/);
  wizard.setField('menu', 'tasting');
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.currentStep.id, 'contact');
});

test('contact step checks email format and the optional phone', () => {
  const wizard = filled({ email: 'camille@', phone: '12ab' });
  wizard.goToStep(2);
  const result = wizard.validateCurrentStep();
  assert.match(result.errors.email, /name@example.com/);
  assert.match(result.errors.phone, /7 to 15 digits/);
  wizard.setField('email', 'camille@example.fr');
  wizard.setField('phone', '');
  assert.equal(wizard.validateCurrentStep().valid, true);
});

test('previousStep keeps answers and step states follow progress', () => {
  const wizard = filled();
  wizard.nextStep();
  wizard.nextStep();
  assert.deepEqual(wizard.getStepStates(), ['complete', 'complete', 'current', 'upcoming']);
  assert.equal(wizard.previousStep(), true);
  assert.deepEqual(wizard.getStepStates(), ['complete', 'current', 'upcoming', 'upcoming']);
  assert.equal(wizard.getFormData().menu, 'tasting');
  wizard.previousStep();
  assert.equal(wizard.previousStep(), false);
});

test('pills jump back freely but never past a step that fails', () => {
  const wizard = filled({ fullName: '' });
  assert.equal(wizard.canVisit(2), true);
  assert.equal(wizard.canVisit(3), false);
  assert.equal(wizard.goToStep(3), false);
  wizard.setField('fullName', 'Camille Martin');
  assert.equal(wizard.goToStep(3), true);
  assert.equal(wizard.goToStep(0), true);
  assert.equal(wizard.canVisit(-1), false);
  assert.equal(wizard.canVisit(4), false);
});

test('getFormData trims text, parses guests and keeps dietary order', () => {
  const data = filled({ dietary: ['nut-allergy', 'bogus', 'vegetarian'] }).getFormData();
  assert.equal(data.notes, 'Two vegetarian guests');
  assert.equal(data.guests, 12);
  assert.equal(data.email, 'camille@example.com');
  assert.deepEqual(data.dietary, ['vegetarian', 'nut-allergy']);
  assert.deepEqual(filled({ dietary: 'gluten-free' }).getFormData().dietary, ['gluten-free']);
});

test('estimate and summary use the menu, pairing and guest count', () => {
  const wizard = filled();
  assert.deepEqual(wizard.getEstimate(), { guests: 12, menuPrice: 140, pairingPrice: 55, perGuest: 195, total: 2340 });
  const groups = wizard.getSummary();
  assert.deepEqual(groups.map((group) => group.title), ['Event', 'Menu', 'Contact']);
  const values = Object.fromEntries(groups.flatMap((group) => group.items).map((item) => [item.name, item.value]));
  assert.equal(values.eventDate, 'Saturday 12 December 2026');
  assert.equal(values.menu, "Chef's 7-course tasting");
  assert.equal(values.dietary, 'Vegetarian, Nut allergy');
  assert.equal(filled({ phone: '' }).getSummary()[2].items[2].value, 'Not given');
  assert.equal(filled({ menu: '' }).getEstimate(), null);
});

test('submit builds the enquiry text and marks the review step done', () => {
  const wizard = filled();
  const outcome = wizard.submit();
  assert.equal(outcome.ok, true);
  assert.match(outcome.text, /^Lumière Bistro - private dining enquiry/);
  assert.match(outcome.text, /Occasion: Anniversary/);
  assert.match(outcome.text, /Estimate: 12 guests x €195 = €2,340 \(before service\)/);
  assert.deepEqual(wizard.getStepStates(), ['complete', 'complete', 'complete', 'complete']);
  wizard.goToStep(1);
  assert.deepEqual(wizard.getStepStates(), ['complete', 'current', 'complete', 'upcoming']);
});

test('submit jumps back to the first broken step', () => {
  const wizard = filled({ eventDate: '2026-12-07' });
  wizard.goToStep(2);
  const outcome = wizard.submit();
  assert.equal(outcome.ok, false);
  assert.equal(outcome.stepIndex, 0);
  assert.equal(wizard.currentStep.id, 'event');
  assert.match(wizard.errors.eventDate, /Mondays/);
});

test('rejects unknown fields and too few steps', () => {
  assert.throws(() => new CulinaryBistroStepWizard().setField('dessert', 'yes'), RangeError);
  assert.throws(() => new CulinaryBistroStepWizard({ steps: [{ id: 'only', fields: [] }] }), TypeError);
  assert.equal(new CulinaryBistroStepWizard({ today: new Date(2026, 11, 1) }).today, TODAY);
});
