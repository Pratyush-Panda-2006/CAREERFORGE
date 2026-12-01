import test from 'node:test';
import assert from 'node:assert/strict';
import { RealEstateLuxeStepWizard, parseDate } from './stepper-wizard.js';

// Fixed "today" so the closing window checks do not depend on the real date.
const TODAY = () => new Date(2026, 11, 1);

const VALID = {
  estate: 'glass-horizon',
  offerPrice: '14000000',
  deposit: '3',
  financing: 'jumbo',
  downPayment: '25',
  lender: '  Pacific Private Bank ',
  buyerName: 'Elena Marsh',
  email: 'elena@example.com',
  closingDate: '2027-01-15',
  contingencies: ['inspection', 'appraisal']
};

function filled(overrides = {}) {
  const wizard = new RealEstateLuxeStepWizard({ today: TODAY });
  for (const [name, value] of Object.entries({ ...VALID, ...overrides })) wizard.setField(name, value);
  return wizard;
}

test('starts on the offer step and blocks next until required fields are filled', () => {
  const wizard = new RealEstateLuxeStepWizard({ today: TODAY });
  assert.equal(wizard.currentIndex, 0);
  assert.equal(wizard.isFirstStep, true);
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(Object.keys(wizard.errors).sort(), ['deposit', 'estate', 'offerPrice']);
  assert.equal(wizard.errors.estate, 'Residence is required.');
});

test('validateCurrentStep checks the offer against the asking price band', () => {
  const wizard = filled({ offerPrice: '5000000', deposit: '12' });
  const result = wizard.validateCurrentStep();
  assert.equal(result.valid, false);
  assert.match(result.errors.offerPrice, /between \$7,250,000 and \$21,750,000/);
  assert.match(result.errors.deposit, /at most 10%/);

  wizard.setField('offerPrice', '14000000.5');
  wizard.setField('deposit', '3');
  assert.match(wizard.validateCurrentStep().errors.offerPrice, /whole number/);
  wizard.setField('offerPrice', '14000000');
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.currentStep.id, 'financing');
});

test('loan fields are only required when the buyer borrows', () => {
  const wizard = filled({ financing: 'cash', downPayment: '', lender: '' });
  wizard.nextStep();
  assert.equal(wizard.isFieldActive('lender'), false);
  assert.equal(wizard.validateCurrentStep().valid, true);
  assert.equal(wizard.getFormData().lender, null);

  wizard.setField('financing', 'bridge');
  const result = wizard.validateCurrentStep();
  assert.deepEqual(Object.keys(result.errors).sort(), ['downPayment', 'lender']);
  wizard.setField('downPayment', '10');
  wizard.setField('lender', 'Aurum Credit');
  assert.match(wizard.validateCurrentStep().errors.downPayment, /at least 20%/);
});

test('closing step checks email, the closing window and a cash loan contingency', () => {
  const wizard = filled({ email: 'elena@', closingDate: '2026-12-05', financing: 'cash', contingencies: ['financing'] });
  wizard.goToStep(2);
  const result = wizard.validateCurrentStep();
  assert.match(result.errors.email, /name@example\.com/);
  assert.match(result.errors.closingDate, /at least 14 days/);
  assert.match(result.errors.contingencies, /only applies when you borrow/);

  wizard.setField('closingDate', '2027-06-30');
  assert.match(wizard.validateCurrentStep().errors.closingDate, /within 120 days/);
  wizard.setField('closingDate', '2027-02-30');
  assert.match(wizard.validateCurrentStep().errors.closingDate, /real date/);
});

test('previousStep keeps answers and the step states follow progress', () => {
  const wizard = filled();
  wizard.nextStep();
  wizard.nextStep();
  assert.deepEqual(wizard.getStepStates(), ['complete', 'complete', 'current', 'upcoming']);
  assert.equal(wizard.previousStep(), true);
  assert.deepEqual(wizard.getStepStates(), ['complete', 'current', 'upcoming', 'upcoming']);
  assert.equal(wizard.getFormData().lender, 'Pacific Private Bank');
  wizard.previousStep();
  assert.equal(wizard.previousStep(), false);
});

test('pills can jump back freely but not past an invalid step', () => {
  const wizard = filled({ lender: '' });
  assert.equal(wizard.canVisit(1), true);
  assert.equal(wizard.canVisit(3), false);
  assert.equal(wizard.goToStep(3), false);
  wizard.setField('lender', 'Aurum Credit');
  assert.equal(wizard.goToStep(3), true);
  assert.equal(wizard.goToStep(0), true);
  assert.equal(wizard.canVisit(9), false);
});

test('getFormData trims text, parses numbers and keeps known contingencies in order', () => {
  const data = filled({ contingencies: ['appraisal', 'bogus', 'inspection'] }).getFormData();
  assert.equal(data.lender, 'Pacific Private Bank');
  assert.equal(data.offerPrice, 14000000);
  assert.equal(data.deposit, 3);
  assert.deepEqual(data.contingencies, ['inspection', 'appraisal']);
});

test('summary shows labels, amounts and dates, submit drafts the letter', () => {
  const wizard = filled();
  const groups = wizard.getSummary();
  assert.deepEqual(groups.map((g) => g.title), ['Offer', 'Financing', 'Closing']);
  const values = Object.fromEntries(groups.flatMap((g) => g.items).map((item) => [item.name, item.value]));
  assert.equal(values.estate, 'The Glass Horizon Villa, Malibu, California');
  assert.equal(values.offerPrice, '$14,000,000');
  assert.equal(values.deposit, '3% ($420,000)');
  assert.equal(values.financing, 'Jumbo mortgage');
  assert.equal(values.closingDate, 'January 15, 2027');
  assert.equal(values.contingencies, 'Home inspection, Appraisal');

  const outcome = wizard.submit();
  assert.equal(outcome.ok, true);
  assert.match(outcome.letter, /^Letter of intent: The Glass Horizon Villa, Malibu, California/);
  assert.match(outcome.letter, /\$14,000,000 \(-3\.4% vs asking \$14,500,000\)/);
  assert.match(outcome.letter, /loan of \$10,500,000 from Pacific Private Bank/);
  assert.equal(wizard.getStepStates()[3], 'complete');
});

test('a cash offer leaves the loan lines out of the summary and letter', () => {
  const wizard = filled({ financing: 'cash', contingencies: [] });
  const names = wizard.getSummary().flatMap((g) => g.items).map((item) => item.name);
  assert.equal(names.includes('lender'), false);
  const { letter } = wizard.submit();
  assert.match(letter, /Financing: All cash, no loan/);
  assert.match(letter, /Contingencies: None \(as-is offer\)/);
});

test('submit jumps back to the first broken step', () => {
  const wizard = filled({ buyerName: 'E' });
  const outcome = wizard.submit();
  assert.equal(outcome.ok, false);
  assert.equal(outcome.stepIndex, 2);
  assert.equal(wizard.currentStep.id, 'closing');
  assert.match(wizard.errors.buyerName, /at least 2/);
});

test('rejects unknown fields and bad step lists, parseDate rejects fake days', () => {
  assert.throws(() => new RealEstateLuxeStepWizard().setField('nope', 1), RangeError);
  assert.throws(() => new RealEstateLuxeStepWizard({ steps: [] }), TypeError);
  assert.equal(parseDate('2027-02-29'), null);
  assert.equal(parseDate('2028-02-29').getDate(), 29);
  assert.equal(parseDate('15/01/2027'), null);
});
