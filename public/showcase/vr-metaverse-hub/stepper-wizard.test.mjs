import test from 'node:test';
import assert from 'node:assert/strict';
import { VrMetaverseHubStepWizard } from './stepper-wizard.js';

test('VrMetaverseHubStepWizard - initializes with sequential steps and progress tracking', () => {
  const wizard = new VrMetaverseHubStepWizard();
  assert.equal(wizard.currentStep, 0);
  assert.equal(wizard.getProgress().percentage, 25);
  assert.equal(wizard.isComplete(), false);
});

test('VrMetaverseHubStepWizard - validates required fields before advancing', () => {
  const wizard = new VrMetaverseHubStepWizard();
  const attempt = wizard.nextStep();
  assert.equal(attempt.success, false);
  assert.ok(attempt.errors.length > 0);

  wizard.setFieldValue('name', 'Operator Alpha');
  wizard.setFieldValue('email', 'alpha@system.io');
  const passed = wizard.nextStep();
  assert.equal(passed.success, true);
  assert.equal(wizard.currentStep, 1);
});

test('VrMetaverseHubStepWizard - supports backward navigation and formData aggregation', () => {
  const wizard = new VrMetaverseHubStepWizard();
  wizard.setFieldValue('name', 'Operator Alpha');
  wizard.setFieldValue('email', 'alpha@system.io');
  wizard.nextStep();
  assert.equal(wizard.currentStep, 1);

  wizard.previousStep();
  assert.equal(wizard.currentStep, 0);

  const data = wizard.getFormData();
  assert.equal(data.name, 'Operator Alpha');
  assert.equal(data.email, 'alpha@system.io');
});
