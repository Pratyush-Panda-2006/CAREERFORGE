import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PetAdoptionHavenStepWizard,
  computeAdoptionReadiness,
  checkField,
} from './stepper-wizard.js';

const VALID_INPUT = {
  applicantName: 'Maya Lin',
  applicantEmail: 'maya.lin@example.org',
  applicationType: 'adoption',
  housingType: 'fenced_house',
  householdSize: '2',
  hasChildren: 'none',
  existingPets: '1',
  preferredSpecies: 'dog',
  activityLevel: 'moderate',
  dailyAloneHours: '4',
  vetReference: 'Oakridge Vet Clinic - Dr. Patel',
};

function createFilledWizard(overrides = {}) {
  const wizard = new PetAdoptionHavenStepWizard();
  for (const [key, value] of Object.entries({ ...VALID_INPUT, ...overrides })) {
    wizard.set(key, value);
  }
  return wizard;
}

test('starts at step 0 and blocks nextStep() until Step 1 passes validation', () => {
  const wizard = new PetAdoptionHavenStepWizard();
  assert.equal(wizard.index, 0);
  assert.equal(wizard.isFirst, true);
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(Object.keys(wizard.errors).sort(), [
    'applicantEmail',
    'applicantName',
    'applicationType',
  ]);
  assert.equal(wizard.index, 0);
});

test('validateCurrentStep enforces name and email rules', () => {
  const wizard = createFilledWizard({ applicantName: 'A', applicantEmail: 'not-an-email' });
  const res = wizard.validateCurrentStep();
  assert.equal(res.valid, false);
  assert.match(res.errors.applicantName, /between 2 and 60/);
  assert.match(res.errors.applicantEmail, /valid email/);

  wizard.set('applicantName', '1Invalid');
  assert.match(wizard.validateCurrentStep().errors.applicantName, /start with a letter/);

  wizard.set('applicantName', "Elena O'Connor");
  wizard.set('applicantEmail', 'elena@rescue.org');
  assert.equal(wizard.validateCurrentStep().valid, true);
});

test('enforces cross-step validation gates for apartments and temporary foster hours', () => {
  const aptTooManyPets = createFilledWizard({
    housingType: 'apartment',
    existingPets: '4',
  });
  assert.equal(aptTooManyPets.nextStep(), true);
  assert.equal(aptTooManyPets.nextStep(), false);
  assert.match(aptTooManyPets.errors.existingPets, /limited to at most 3 existing pets/);

  const fosterTooLongAlone = createFilledWizard({
    applicationType: 'temporary_foster',
    dailyAloneHours: '8',
  });
  assert.equal(fosterTooLongAlone.nextStep(), true);
  assert.equal(fosterTooLongAlone.nextStep(), true);
  assert.equal(fosterTooLongAlone.nextStep(), false);
  assert.match(fosterTooLongAlone.errors.dailyAloneHours, /6 or fewer unsupervised hours/);

  const aptDogAlone = createFilledWizard({
    housingType: 'apartment',
    preferredSpecies: 'dog',
    dailyAloneHours: '10',
  });
  assert.equal(aptDogAlone.nextStep(), true);
  assert.equal(aptDogAlone.nextStep(), true);
  assert.equal(aptDogAlone.nextStep(), false);
  assert.match(aptDogAlone.errors.dailyAloneHours, /8 or fewer daily hours alone/);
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
  assert.equal(wizard.getFormData().applicantName, 'Maya Lin');

  assert.equal(wizard.previousStep(), true);
  assert.equal(wizard.previousStep(), false);
});

test('canReach and goToStep allow jumping back freely and prevent skipping invalid steps', () => {
  const wizard = createFilledWizard({ housingType: '' });
  assert.equal(wizard.canReach(1), true);
  assert.equal(wizard.canReach(2), false);
  assert.equal(wizard.goToStep(3), false);

  wizard.set('housingType', 'fenced_house');
  assert.equal(wizard.goToStep(3), true);
  assert.equal(wizard.index, 3);
  assert.equal(wizard.goToStep(0), true);
  assert.equal(wizard.index, 0);
  assert.equal(wizard.canReach(-1), false);
  assert.equal(wizard.canReach(9), false);
});

test('getFormData trims text and parses numeric fields accurately', () => {
  const wizard = createFilledWizard({
    applicantName: '  Maya Lin  ',
    householdSize: ' 3 ',
    existingPets: ' 0 ',
    dailyAloneHours: ' 5 ',
    vetReference: '   ',
  });
  const data = wizard.getFormData();
  assert.equal(data.applicantName, 'Maya Lin');
  assert.equal(data.householdSize, 3);
  assert.equal(data.existingPets, 0);
  assert.equal(data.dailyAloneHours, 5);
  assert.equal(data.vetReference, '');

  const badNum = createFilledWizard({ dailyAloneHours: 'four' }).getFormData();
  assert.ok(Number.isNaN(badNum.dailyAloneHours));

  const blankNum = createFilledWizard({ householdSize: ' ' }).getFormData();
  assert.equal(blankNum.householdSize, null);
});

test('getSummary and finish() aggregate readable labels and compute readiness packet', () => {
  const wizard = createFilledWizard({ hasChildren: 'young' });
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.nextStep(), true);

  const summary = wizard.getSummary();
  assert.equal(summary.length, 3);
  assert.equal(summary[0].items[0].value, 'Maya Lin');
  assert.equal(summary[0].items[2].value, 'Direct Adoption');

  const outcome = wizard.finish();
  assert.equal(outcome.ok, true);
  assert.equal(wizard.getStepStates()[3], 'done');
  assert.ok(outcome.readiness.readinessScore >= 85);
  assert.equal(outcome.packet.applicant.name, 'Maya Lin');
  assert.equal(outcome.packet.companionFit.preferredSpecies, 'dog');
  assert.ok(outcome.readiness.advisories.some((a) => /Young children/.test(a)));

  const directReadiness = computeAdoptionReadiness(wizard.getFormData());
  assert.deepEqual(outcome.readiness, directReadiness);
  assert.equal(checkField('vetReference', { vetReference: 'a'.repeat(121) }) !== null, true);
});
