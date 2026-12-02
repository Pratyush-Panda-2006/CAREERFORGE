import test from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadStepWizard, isHttpsUrl, slugify } from './stepper-wizard.js';

const VALID = {
  workspaceName: 'Acme Inference Prod',
  workspaceSlug: 'Acme-Inference',
  region: 'eu-central-1',
  provider: 'gcp',
  endpointUrl: 'https://llm-gateway.acme.example/v1',
  gpuNodes: '4',
  latencyWarn: '800',
  latencyCritical: '2000',
  monthlyBudget: '12500.5',
  alertEmail: 'oncall@acme.example'
};

function filled(overrides = {}) {
  const wizard = new SaasLaunchpadStepWizard();
  for (const [name, value] of Object.entries({ ...VALID, ...overrides })) wizard.setField(name, value);
  return wizard;
}

test('starts on the workspace step and blocks nextStep until it is filled', () => {
  const wizard = new SaasLaunchpadStepWizard();
  assert.equal(wizard.currentStep.id, 'workspace');
  assert.equal(wizard.isFirstStep, true);
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(Object.keys(wizard.errors).sort(), ['region', 'workspaceName', 'workspaceSlug']);
  assert.equal(wizard.errors.workspaceName, 'Workspace name is required.');
  assert.equal(wizard.currentIndex, 0);
});

test('validateCurrentStep checks length, slug format and the region list', () => {
  const wizard = filled({ workspaceName: 'Ab', workspaceSlug: 'acme--prod', region: 'mars-1' });
  const result = wizard.validateCurrentStep();
  assert.equal(result.valid, false);
  assert.match(result.errors.workspaceName, /at least 3/);
  assert.match(result.errors.workspaceSlug, /single hyphens/);
  assert.equal(result.errors.region, 'Choose a data region.');

  wizard.setField('workspaceName', 'Acme');
  wizard.setField('workspaceSlug', '-acme');
  assert.match(wizard.validateCurrentStep().errors.workspaceSlug, /single hyphens/);
  wizard.setField('workspaceSlug', 'acme-prod');
  wizard.setField('region', 'us-east-1');
  assert.equal(wizard.validateCurrentStep().valid, true);
  assert.deepEqual(wizard.errors, {});
});

test('the cluster step needs an https endpoint and a whole node count in range', () => {
  const wizard = filled({ endpointUrl: 'http://gateway.local', gpuNodes: '2.5' });
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.currentStep.id, 'cluster');
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.endpointUrl, /https:\/\//);
  assert.match(wizard.errors.gpuNodes, /whole number/);

  wizard.setField('gpuNodes', '65');
  assert.match(wizard.validateCurrentStep().errors.gpuNodes, /at most 64/);
  wizard.setField('gpuNodes', '8');
  wizard.setField('endpointUrl', 'https://gateway.acme.example');
  assert.equal(wizard.nextStep(), true);
});

test('critical latency must be above the warning latency and the email must look real', () => {
  const wizard = filled({ latencyWarn: '1500', latencyCritical: '900', alertEmail: 'oncall@acme', monthlyBudget: '10' });
  wizard.nextStep();
  wizard.nextStep();
  assert.equal(wizard.currentStep.id, 'alerts');
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.latencyCritical, /higher than the warning/);
  assert.match(wizard.errors.alertEmail, /name@company\.com/);
  assert.match(wizard.errors.monthlyBudget, /at least 50/);

  wizard.setField('latencyCritical', '3000');
  wizard.setField('alertEmail', 'oncall@acme.example');
  wizard.setField('monthlyBudget', '900');
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.isLastStep, true);
  assert.equal(wizard.nextStep(), false, 'there is nothing after review');
});

test('previousStep goes back and clears errors, but not past the first step', () => {
  const wizard = filled();
  wizard.nextStep();
  wizard.setField('gpuNodes', '');
  wizard.validateCurrentStep();
  assert.ok(wizard.errors.gpuNodes);
  assert.equal(wizard.previousStep(), true);
  assert.equal(wizard.currentIndex, 0);
  assert.deepEqual(wizard.errors, {});
  assert.equal(wizard.previousStep(), false);
});

test('pills can jump back anytime but only forward past passing steps', () => {
  const wizard = filled({ endpointUrl: 'not a url' });
  assert.equal(wizard.canVisit(1), true);
  assert.equal(wizard.canVisit(2), false, 'cluster step is broken');
  assert.equal(wizard.goToStep(3), false);
  assert.equal(wizard.goToStep(1), true);
  assert.deepEqual(wizard.getStepStates(), ['complete', 'current', 'upcoming', 'upcoming']);

  wizard.setField('endpointUrl', 'https://gateway.acme.example');
  assert.equal(wizard.goToStep(3), true);
  assert.deepEqual(wizard.getStepStates(), ['complete', 'complete', 'complete', 'current']);
  assert.equal(wizard.goToStep(0), true);
  assert.deepEqual(wizard.getStepStates(), ['current', 'complete', 'complete', 'upcoming']);
  assert.equal(wizard.goToStep(9), false);
  assert.equal(wizard.goToStep(-1), false);
});

test('getFormData trims, lowercases the slug and parses numbers', () => {
  const data = filled({ workspaceName: '  Acme  ', gpuNodes: ' 4 ', monthlyBudget: 'abc' }).getFormData();
  assert.equal(data.workspaceName, 'Acme');
  assert.equal(data.workspaceSlug, 'acme-inference');
  assert.equal(data.gpuNodes, 4);
  assert.equal(data.latencyWarn, 800);
  assert.equal(data.monthlyBudget, null);
  assert.equal(new SaasLaunchpadStepWizard().getFormData().region, '');
});

test('getSummary shows option labels and units for the review card', () => {
  const summary = filled().getSummary();
  assert.deepEqual(summary.map((group) => [group.id, group.index]), [['workspace', 0], ['cluster', 1], ['alerts', 2]]);
  const value = (name) => summary.flatMap((group) => group.items).find((item) => item.name === name).value;
  assert.equal(value('region'), 'EU (Frankfurt)');
  assert.equal(value('provider'), 'Google Cloud');
  assert.equal(value('gpuNodes'), '4 nodes');
  assert.equal(value('latencyCritical'), '2000 ms');
  assert.equal(value('monthlyBudget'), '$12,500.5');
  assert.equal(new SaasLaunchpadStepWizard().getSummary()[0].items[0].value, 'Not set');
});

test('launch re-checks every step and builds the manifest', () => {
  const broken = filled({ alertEmail: '' });
  broken.goToStep(3);
  broken.setField('alertEmail', '');
  const failed = broken.launch();
  assert.equal(failed.ok, false);
  assert.equal(failed.stepIndex, 2);
  assert.equal(broken.currentStep.id, 'alerts');
  assert.ok(broken.errors.alertEmail);

  const wizard = filled();
  wizard.goToStep(3);
  const outcome = wizard.launch();
  assert.equal(outcome.ok, true);
  assert.deepEqual(outcome.manifest, {
    workspace: { name: 'Acme Inference Prod', slug: 'acme-inference', region: 'eu-central-1' },
    cluster: { provider: 'gcp', inferenceEndpoint: 'https://llm-gateway.acme.example/v1', gpuNodes: 4 },
    alerts: { p95LatencyMs: { warning: 800, critical: 2000 }, notify: ['oncall@acme.example'] },
    budget: { monthlyUsd: 12500.5, currency: 'USD' }
  });
  assert.equal(wizard.getStepStates()[3], 'current');
  wizard.goToStep(0);
  assert.equal(wizard.getStepStates()[3], 'complete');
  wizard.setField('workspaceName', 'Acme 2');
  assert.equal(wizard.getStepStates()[3], 'upcoming', 'editing after launch needs a new launch');
});

test('slugify and isHttpsUrl helpers', () => {
  assert.equal(slugify('Acme ML Platform!'), 'acme-ml-platform');
  assert.equal(slugify('  Café   Ops  '), 'cafe-ops');
  assert.equal(slugify('x'.repeat(40)).length, 30);
  assert.equal(slugify('abcdefghijklmnopqrstuvwxyz abcd efg'), 'abcdefghijklmnopqrstuvwxyz-abc');
  assert.equal(slugify(null), '');
  assert.equal(isHttpsUrl('https://gateway.acme.example:8443/v1'), true);
  assert.equal(isHttpsUrl('http://gateway.acme.example'), false);
  assert.equal(isHttpsUrl('https://user:secret@gateway.acme.example'), false);
  assert.equal(isHttpsUrl('gateway.acme.example'), false);
  assert.equal(isHttpsUrl(''), false);
});

test('rejects bad setup', () => {
  assert.throws(() => new SaasLaunchpadStepWizard({ steps: [] }), TypeError);
  assert.throws(() => new SaasLaunchpadStepWizard().setField('nope', 'x'), RangeError);
  const wizard = new SaasLaunchpadStepWizard({ initialData: { gpuNodes: '2' } });
  wizard.setField('gpuNodes', '9');
  wizard.reset();
  assert.equal(wizard.values.gpuNodes, '2');
});
