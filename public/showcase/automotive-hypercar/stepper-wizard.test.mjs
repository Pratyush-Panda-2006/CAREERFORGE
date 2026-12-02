import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AutomotiveHypercarStepWizard } from './stepper-wizard.js';

const VALID = {
  fullName: 'Mira Okafor',
  email: 'mira@example.com',
  region: 'europe',
  paint: 'apex-red',
  wheels: 'carbon-21',
  interior: 'alcantara',
  deliveryMethod: 'collection',
  deliveryWindow: 'six-months',
};

function filled(overrides = {}) {
  const wizard = new AutomotiveHypercarStepWizard();
  for (const [name, value] of Object.entries({ ...VALID, ...overrides })) wizard.setField(name, value);
  return wizard;
}

test('next is blocked until the driver step is filled in', () => {
  const wizard = new AutomotiveHypercarStepWizard();
  assert.equal(wizard.isFirstStep, true);
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(Object.keys(wizard.errors), ['fullName', 'email', 'region']);
  assert.equal(wizard.errors.fullName, 'Full name is required.');
  assert.equal(wizard.currentIndex, 0);
});

test('validateCurrentStep catches bad formats and unknown options', () => {
  const wizard = filled({ email: 'mira@example', region: 'mars', fullName: 'M' });
  const result = wizard.validateCurrentStep();
  assert.equal(result.valid, false);
  assert.match(result.errors.email, /name@example\.com/);
  assert.match(result.errors.region, /from the list/);
  assert.match(result.errors.fullName, /at least 2/);
  wizard.setField('email', 'mira@example.com');
  wizard.setField('region', 'europe');
  wizard.setField('fullName', 'Mira');
  assert.equal(wizard.validateCurrentStep().valid, true);
  assert.deepEqual(wizard.errors, {});
});

test('city and postal code are only required for enclosed transport', () => {
  const wizard = filled({ deliveryMethod: 'transport' });
  wizard.nextStep();
  wizard.nextStep();
  assert.equal(wizard.currentStep.id, 'delivery');
  assert.equal(wizard.isFieldActive('city'), true);
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(Object.keys(wizard.errors), ['city', 'postalCode']);

  wizard.setField('city', 'Stuttgart');
  wizard.setField('postalCode', '7!');
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.postalCode, /3 to 10/);

  wizard.setField('deliveryMethod', 'collection');
  assert.equal(wizard.isFieldActive('postalCode'), false);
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
  assert.equal(wizard.getFormData().paint, 'apex-red');
  wizard.previousStep();
  assert.equal(wizard.previousStep(), false);
});

test('pills jump back freely but never past a step that fails', () => {
  const wizard = filled({ wheels: '' });
  assert.equal(wizard.canVisit(1), true);
  assert.equal(wizard.goToStep(3), false);
  assert.equal(wizard.currentIndex, 0);
  wizard.setField('wheels', 'forged-20');
  assert.equal(wizard.goToStep(3), true);
  assert.equal(wizard.goToStep(1), true);
  assert.equal(wizard.canVisit(7), false);
  assert.equal(wizard.canVisit(-1), false);
});

test('getFormData trims, collapses spaces and drops fields that do not apply', () => {
  const data = filled({ fullName: '  Mira   Okafor ', city: 'Lyon', postalCode: ' 69002 ' }).getFormData();
  assert.equal(data.fullName, 'Mira Okafor');
  assert.equal(data.city, null);
  assert.equal(data.postalCode, null);
  const shipped = filled({ deliveryMethod: 'transport', city: 'Lyon', postalCode: 'sw1a 1aa' }).getFormData();
  assert.equal(shipped.city, 'Lyon');
  assert.equal(shipped.postalCode, 'SW1A 1AA');
});

test('summary uses option labels and hides the address on factory collection', () => {
  const groups = filled().getSummary();
  assert.deepEqual(groups.map((group) => group.title), ['Driver', 'Build', 'Delivery']);
  assert.deepEqual(groups.map((group) => group.index), [0, 1, 2]);
  const values = Object.fromEntries(groups.flatMap((group) => group.items).map((item) => [item.name, item.value]));
  assert.equal(values.paint, 'Apex Red');
  assert.equal(values.wheels, '21 inch carbon aero');
  assert.equal(values.deliveryMethod, 'Factory collection');
  assert.equal('city' in values, false);
  const shipped = filled({ deliveryMethod: 'transport', city: 'Lyon', postalCode: '69002' }).getSummary();
  assert.equal(shipped[2].items.find((item) => item.name === 'city').value, 'Lyon');
});

test('submit builds the request and marks the review step done', () => {
  const wizard = filled({ deliveryMethod: 'transport', city: 'Lyon', postalCode: '69002' });
  const outcome = wizard.submit();
  assert.equal(outcome.ok, true);
  assert.deepEqual(outcome.request.build, { paint: 'Apex Red', wheels: '21 inch carbon aero', interior: 'Black Alcantara' });
  assert.deepEqual(outcome.request.delivery, { method: 'Enclosed transport', city: 'Lyon', postalCode: '69002', window: 'Within 6 months' });
  assert.equal(wizard.getStepStates()[3], 'complete');
  assert.deepEqual(filled().submit().request.delivery, { method: 'Factory collection', window: 'Within 6 months' });
});

test('submit jumps to the first broken step with its errors', () => {
  const wizard = filled();
  assert.equal(wizard.goToStep(3), true);
  wizard.setField('interior', '');
  const outcome = wizard.submit();
  assert.equal(outcome.ok, false);
  assert.equal(outcome.stepIndex, 1);
  assert.equal(wizard.currentStep.id, 'build');
  assert.equal(wizard.errors.interior, 'Interior is required.');
});

test('rejects unknown fields and too few steps', () => {
  assert.throws(() => new AutomotiveHypercarStepWizard().setField('turbo', 'yes'), RangeError);
  assert.throws(() => new AutomotiveHypercarStepWizard({ steps: [] }), TypeError);
});
