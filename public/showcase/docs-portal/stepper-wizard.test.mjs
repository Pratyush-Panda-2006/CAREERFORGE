import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DocsPortalStepWizard, checkWebhookUrl } from './stepper-wizard.js';

const VALID = {
  projectName: 'Support triage bot',
  environment: 'staging',
  ownerEmail: 'Dev.Team@Example.com',
  scopes: ['agents:read', 'agents:dispatch'],
  expiresInDays: '30',
  webhookUrl: '',
  webhookEvents: []
};

function filled(overrides = {}) {
  const wizard = new DocsPortalStepWizard();
  for (const [name, value] of Object.entries({ ...VALID, ...overrides })) wizard.setField(name, value);
  return wizard;
}

describe('DocsPortalStepWizard', () => {
  it('starts on step one and blocks next until the required fields are filled', () => {
    const wizard = new DocsPortalStepWizard();
    assert.equal(wizard.currentIndex, 0);
    assert.equal(wizard.isFirstStep, true);
    assert.equal(wizard.nextStep(), false);
    assert.deepEqual(Object.keys(wizard.errors).sort(), ['environment', 'ownerEmail', 'projectName']);
    assert.equal(wizard.errors.projectName, 'Project name is required.');
  });

  it('validateCurrentStep reports format problems', () => {
    const wizard = filled({ projectName: 'ab', ownerEmail: 'not-an-email', environment: 'qa' });
    const result = wizard.validateCurrentStep();
    assert.equal(result.valid, false);
    assert.match(result.errors.projectName, /at least 3/);
    assert.match(result.errors.ownerEmail, /name@company\.com/);
    assert.match(result.errors.environment, /valid environment/);
  });

  it('needs at least one scope and a whole-number lifetime', () => {
    const wizard = filled({ scopes: [], expiresInDays: '12.5' });
    assert.equal(wizard.nextStep(), true);
    assert.equal(wizard.currentStep.id, 'access');
    assert.equal(wizard.nextStep(), false);
    assert.equal(wizard.errors.scopes, 'Pick at least one scope.');
    assert.match(wizard.errors.expiresInDays, /whole number/);
    wizard.setField('scopes', ['models:read', 'made:up']);
    wizard.setField('expiresInDays', '400');
    assert.match(wizard.validateCurrentStep().errors.expiresInDays, /at most 365 days/);
    wizard.setField('expiresInDays', '365');
    assert.equal(wizard.nextStep(), true);
  });

  it('caps production keys at 90 days', () => {
    const wizard = filled({ environment: 'production', expiresInDays: '120' });
    wizard.nextStep();
    assert.equal(wizard.nextStep(), false);
    assert.equal(wizard.errors.expiresInDays, 'Production keys can last at most 90 days.');
    wizard.setField('expiresInDays', '90');
    assert.equal(wizard.nextStep(), true);
  });

  it('the webhook step is optional but its URL and events go together', () => {
    const wizard = filled();
    wizard.nextStep();
    wizard.nextStep();
    assert.equal(wizard.currentStep.id, 'webhook');
    assert.equal(wizard.validateCurrentStep().valid, true, 'both empty is fine');

    wizard.setField('webhookUrl', 'https://hooks.example.com/prisma');
    assert.equal(wizard.validateCurrentStep().errors.webhookEvents, 'Pick at least one event for the webhook.');

    wizard.setField('webhookUrl', '');
    wizard.setField('webhookEvents', ['task.failed']);
    assert.equal(wizard.validateCurrentStep().errors.webhookUrl, 'Add a webhook URL, or untick the events.');

    wizard.setField('webhookUrl', 'http://hooks.example.com/prisma');
    assert.match(wizard.validateCurrentStep().errors.webhookUrl, /must use https/);
    wizard.setField('webhookUrl', 'http://localhost:4000/hooks');
    assert.equal(wizard.nextStep(), true);
    assert.equal(wizard.isLastStep, true);
  });

  it('previousStep keeps answers and step states follow progress', () => {
    const wizard = filled();
    wizard.nextStep();
    wizard.nextStep();
    assert.deepEqual(wizard.getStepStates(), ['complete', 'complete', 'current', 'upcoming']);
    assert.equal(wizard.previousStep(), true);
    assert.deepEqual(wizard.getStepStates(), ['complete', 'current', 'upcoming', 'upcoming']);
    assert.equal(wizard.getFormData().projectName, 'Support triage bot');
    wizard.previousStep();
    assert.equal(wizard.previousStep(), false);
  });

  it('pills jump back freely but not past a step that fails', () => {
    const wizard = filled({ scopes: [] });
    assert.equal(wizard.canVisit(1), true);
    assert.equal(wizard.canVisit(3), false);
    assert.equal(wizard.goToStep(3), false);
    wizard.setField('scopes', ['agents:read']);
    assert.equal(wizard.goToStep(3), true);
    assert.equal(wizard.goToStep(0), true);
    assert.equal(wizard.canVisit(-1), false);
    assert.equal(wizard.canVisit(10), false);
  });

  it('getFormData trims, lower-cases the email, orders scopes and parses numbers', () => {
    const data = filled({ projectName: '  Search indexer  ', scopes: ['embeddings:write', 'agents:dispatch', 'nope'] }).getFormData();
    assert.equal(data.projectName, 'Search indexer');
    assert.equal(data.ownerEmail, 'dev.team@example.com');
    assert.deepEqual(data.scopes, ['agents:dispatch', 'embeddings:write']);
    assert.equal(data.expiresInDays, 30);
    assert.deepEqual(data.webhookEvents, []);
  });

  it('summary uses option labels and submit builds the key request', () => {
    const wizard = filled({ webhookUrl: 'https://hooks.example.com/prisma', webhookEvents: ['task.failed', 'task.completed'] });
    const groups = wizard.getSummary();
    assert.deepEqual(groups.map((g) => g.title), ['Project', 'Access', 'Webhook']);
    assert.deepEqual(groups.map((g) => g.index), [0, 1, 2]);
    const values = Object.fromEntries(groups.flatMap((g) => g.items).map((item) => [item.name, item.value]));
    assert.equal(values.environment, 'Staging');
    assert.equal(values.scopes, 'agents:dispatch, agents:read');
    assert.equal(values.expiresInDays, '30 days');
    assert.equal(values.webhookEvents, 'task.completed, task.failed');

    const outcome = wizard.submit();
    assert.equal(outcome.ok, true);
    assert.deepEqual(outcome.request, {
      name: 'Support triage bot',
      environment: 'staging',
      owner_email: 'dev.team@example.com',
      scopes: ['agents:dispatch', 'agents:read'],
      expires_in_days: 30,
      webhook: { url: 'https://hooks.example.com/prisma', events: ['task.completed', 'task.failed'] }
    });
    assert.equal(wizard.getStepStates()[3], 'complete');
  });

  it('an empty webhook shows up as not set and becomes null in the request', () => {
    const wizard = filled();
    const webhook = wizard.getSummary().find((g) => g.id === 'webhook').items;
    assert.deepEqual(webhook.map((item) => item.value), ['Not set', 'None']);
    assert.equal(wizard.submit().request.webhook, null);
  });

  it('submit jumps back to the first broken step', () => {
    const wizard = filled({ expiresInDays: '0' });
    wizard.goToStep(3);
    const outcome = wizard.submit();
    assert.equal(outcome.ok, false);
    assert.equal(outcome.stepIndex, 1);
    assert.equal(wizard.currentStep.id, 'access');
    assert.equal(wizard.errors.expiresInDays, 'Key lifetime must be at least 1 day.');
    wizard.setField('expiresInDays', '1');
    assert.equal(wizard.getSummary()[1].items[1].value, '1 day');
  });

  it('rejects unknown fields and bad step lists, and reset clears everything', () => {
    assert.throws(() => new DocsPortalStepWizard().setField('apiSecret', 'x'), RangeError);
    assert.throws(() => new DocsPortalStepWizard({ steps: [] }), TypeError);
    const wizard = filled();
    wizard.nextStep();
    wizard.reset();
    assert.equal(wizard.currentIndex, 0);
    assert.equal(wizard.getFormData().projectName, '');
    assert.deepEqual(wizard.getFormData().scopes, []);
  });
});

describe('checkWebhookUrl', () => {
  it('accepts https anywhere and http only for local hosts', () => {
    assert.equal(checkWebhookUrl('https://hooks.example.com/prisma'), null);
    assert.equal(checkWebhookUrl('http://127.0.0.1:8080/cb'), null);
    assert.equal(checkWebhookUrl('http://localhost/cb'), null);
    assert.match(checkWebhookUrl('http://example.com/cb'), /https/);
    assert.match(checkWebhookUrl('ftp://example.com/cb'), /https/);
    assert.match(checkWebhookUrl('example.com/cb'), /full URL/);
    assert.match(checkWebhookUrl('https://user:pass@example.com/cb'), /username or password/);
  });
});
