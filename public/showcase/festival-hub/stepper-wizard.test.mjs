import test from 'node:test';
import assert from 'node:assert/strict';
import { FestivalHubStepWizard, bookingText, calculateTotal, formatMoney } from './stepper-wizard.js';

const VALID = {
  tier: 'vip',
  quantity: '2',
  addons: ['locker', 'tent'],
  fullName: '  Mika Tanaka ',
  email: 'Mika@Example.com',
  confirmEmail: 'mika@example.com',
  arrivalDay: 'oct24',
  travel: 'shuttle',
  carPlate: ''
};

function filled(overrides = {}) {
  const wizard = new FestivalHubStepWizard();
  for (const [name, value] of Object.entries({ ...VALID, ...overrides })) wizard.setField(name, value);
  return wizard;
}

test('starts on the pass step and blocks Next until a tier and count are set', () => {
  const wizard = new FestivalHubStepWizard();
  assert.equal(wizard.currentStep.id, 'pass');
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(Object.keys(wizard.errors).sort(), ['quantity', 'tier']);
  assert.equal(wizard.errors.tier, 'Pass tier is required.');
  wizard.setField('tier', 'ga');
  wizard.setField('quantity', '11');
  assert.match(wizard.validateCurrentStep().errors.quantity, /at most 10/);
  wizard.setField('quantity', '2.5');
  assert.match(wizard.validateCurrentStep().errors.quantity, /whole number/);
  wizard.setField('quantity', '3');
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.currentStep.id, 'attendee');
});

test('attendee step checks the email format and that both emails match', () => {
  const wizard = filled({ email: 'mika@', confirmEmail: 'other@example.com', fullName: 'M' });
  wizard.nextStep();
  const result = wizard.validateCurrentStep();
  assert.equal(result.valid, false);
  assert.match(result.errors.email, /name@example.com/);
  assert.match(result.errors.fullName, /at least 2/);
  wizard.setField('email', 'mika@example.com');
  wizard.setField('fullName', 'Mika');
  assert.match(wizard.validateCurrentStep().errors.confirmEmail, /do not match/);
  wizard.setField('confirmEmail', 'MIKA@example.com ');
  assert.equal(wizard.nextStep(), true);
});

test('car plate is only required when arriving by car', () => {
  const wizard = filled({ travel: 'car' });
  wizard.nextStep();
  wizard.nextStep();
  assert.equal(wizard.currentStep.id, 'arrival');
  assert.equal(wizard.nextStep(), false);
  assert.equal(wizard.errors.carPlate, 'Car plate is required.');
  wizard.setField('carPlate', 'ab$12');
  assert.match(wizard.validateCurrentStep().errors.carPlate, /letters, numbers/);
  wizard.setField('carPlate', 'shinagawa 300');
  assert.match(wizard.validateCurrentStep().errors.carPlate, /at most 10/);
  wizard.setField('carPlate', 'tk 12-34');
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.getFormData().carPlate, 'TK 12-34');

  wizard.setField('travel', 'transit');
  assert.equal(wizard.validateStep(2).valid, true);
  assert.equal(wizard.getFormData().carPlate, '');
});

test('previousStep keeps answers and the pills follow progress', () => {
  const wizard = filled();
  wizard.nextStep();
  wizard.nextStep();
  assert.deepEqual(wizard.getStepStates(), ['complete', 'complete', 'current', 'upcoming']);
  assert.equal(wizard.previousStep(), true);
  assert.deepEqual(wizard.getStepStates(), ['complete', 'current', 'upcoming', 'upcoming']);
  assert.equal(wizard.getFormData().fullName, 'Mika Tanaka');
  wizard.previousStep();
  assert.equal(wizard.previousStep(), false);
});

test('pills jump back freely but never past a step that fails', () => {
  const wizard = filled({ confirmEmail: 'nope@example.com' });
  assert.equal(wizard.canVisit(1), true);
  assert.equal(wizard.canVisit(3), false);
  assert.equal(wizard.goToStep(3), false);
  wizard.setField('confirmEmail', 'mika@example.com');
  assert.equal(wizard.goToStep(3), true);
  assert.equal(wizard.goToStep(0), true);
  assert.equal(wizard.canVisit(7), false);
});

test('getFormData trims, lower-cases emails, parses the count and keeps add-on order', () => {
  const data = filled().getFormData();
  assert.equal(data.fullName, 'Mika Tanaka');
  assert.equal(data.email, 'mika@example.com');
  assert.equal(data.quantity, 2);
  assert.deepEqual(data.addons, ['tent', 'locker']);
  assert.deepEqual(filled({ addons: ['tent', 'bogus'] }).getFormData().addons, ['tent']);
});

test('calculateTotal matches the main ticket section maths', () => {
  const small = calculateTotal({ tier: 'vip', quantity: 2, addons: ['tent', 'locker'] });
  assert.deepEqual(small.lines.map((line) => line.cents), [69800, 12000, 5000]);
  assert.equal(small.subtotal, 86800);
  assert.equal(small.discount, 0);
  assert.equal(small.fee, 6944);
  assert.equal(small.total, 93744);

  const group = calculateTotal({ tier: 'ga', quantity: 5, addons: [] });
  assert.equal(group.subtotal, 74500);
  assert.equal(group.discount, 7450);
  assert.equal(group.fee, 5364);
  assert.equal(group.total, 72414);
  assert.equal(calculateTotal({ tier: 'nope', quantity: 2 }).total, 0);
  assert.equal(formatMoney(123456), '$1,234.56');
  assert.equal(formatMoney(-7450), '-$74.50');
});

test('summary shows labels, hides the plate unless driving, submit returns pricing', () => {
  const wizard = filled();
  const groups = wizard.getSummary();
  assert.deepEqual(groups.map((g) => g.title), ['Pass', 'Lead attendee', 'Arrival']);
  const values = Object.fromEntries(groups.flatMap((g) => g.items).map((item) => [item.name, item.value]));
  assert.equal(values.tier, 'VIP Access');
  assert.equal(values.addons, 'Tent Camping, Locker');
  assert.equal(values.travel, 'Festival shuttle');
  assert.equal('carPlate' in values, false);
  assert.equal('confirmEmail' in values, false);
  assert.equal(filled({ addons: [] }).getSummary()[0].items[2].value, 'None');

  const outcome = wizard.submit();
  assert.equal(outcome.ok, true);
  assert.equal(outcome.pricing.total, 93744);
  assert.equal(wizard.getStepStates()[3], 'complete');
  const text = bookingText(wizard.getSummary(), outcome.pricing);
  assert.match(text, /Pass tier: VIP Access/);
  assert.match(text, /Total: \$937\.44/);
});

test('submit jumps back to the first broken step', () => {
  const wizard = filled({ arrivalDay: '' });
  const outcome = wizard.submit();
  assert.equal(outcome.ok, false);
  assert.equal(outcome.stepIndex, 2);
  assert.equal(wizard.currentStep.id, 'arrival');
  assert.equal(wizard.errors.arrivalDay, 'Arrival day is required.');
});

test('rejects unknown fields and too few steps', () => {
  assert.throws(() => new FestivalHubStepWizard().setField('promo', 'x'), RangeError);
  assert.throws(() => new FestivalHubStepWizard({ steps: [{ id: 'only', title: 'Only', fields: [] }] }), TypeError);
});
