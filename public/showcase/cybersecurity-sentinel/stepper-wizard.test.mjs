import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CybersecuritySentinelStepWizard,
  formatLocal,
  isHostname,
  isIPv4,
  parseHostList,
  parseLocalDateTime,
} from './stepper-wizard.js';

// A fixed "now" so the future-date rule does not depend on when the tests run.
const NOW = new Date(2026, 10, 30, 23, 0);
const make = () => new CybersecuritySentinelStepWizard({ now: () => NOW });

const VALID = {
  title: 'Payroll phishing page',
  category: 'phishing',
  severity: 'high',
  detectedAt: '2026-11-30T22:14',
  affectedHosts: 'WS-114\nmail-gw.corp.example\n10.0.4.17\nws-114',
  attackerIp: '203.0.113.42',
  fileHash: 'E3B0C44298FC1C149AFBF4C8996FB92427AE41E4649B934CA495991B7852B855',
  containment: 'in-progress',
  actionsTaken: 'Blocked the sender domain and reset two passwords.',
  reporterEmail: 'analyst@example.com',
  escalate: false,
};

function fill(wizard, values = VALID) {
  for (const [name, value] of Object.entries(values)) wizard.setField(name, value);
  return wizard;
}

test('an empty first step is blocked with a message for every field', () => {
  const wizard = make();
  assert.equal(wizard.nextStep(), false);
  assert.equal(wizard.currentIndex, 0);
  assert.deepEqual(Object.keys(wizard.errors).sort(), ['category', 'detectedAt', 'severity', 'title']);
  assert.deepEqual(wizard.validateCurrentStep().valid, false);
});

test('the incident step checks title length, choices and the detection time', () => {
  const wizard = fill(make(), { ...VALID, title: 'abc', category: 'spam', detectedAt: '2026-12-01T09:00' });
  const { errors } = wizard.validateCurrentStep();
  assert.match(errors.title, /5 to 80/);
  assert.equal(errors.category, 'Choose a category.');
  assert.match(errors.detectedAt, /future/);
  wizard.setField('detectedAt', '2026-02-31T10:00');
  assert.equal(wizard.validateCurrentStep().errors.detectedAt, 'Enter a real date and time.');
  fill(wizard);
  assert.equal(wizard.validateCurrentStep().valid, true);
});

test('nextStep and previousStep walk through the steps', () => {
  const wizard = fill(make());
  assert.equal(wizard.previousStep(), false, 'nothing before the first step');
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.currentStep.id, 'review');
  assert.equal(wizard.nextStep(), false, 'nothing after review');
  assert.equal(wizard.previousStep(), true);
  assert.equal(wizard.currentStep.id, 'response');
});

test('the scope step checks hosts, the source address and the hash', () => {
  const wizard = fill(make());
  wizard.nextStep();
  wizard.setField('affectedHosts', '  \n ');
  wizard.setField('attackerIp', '203.0.113.300');
  wizard.setField('fileHash', 'abc123');
  assert.deepEqual(Object.keys(wizard.validateCurrentStep().errors).sort(), ['affectedHosts', 'attackerIp', 'fileHash']);
  wizard.setField('affectedHosts', 'web-02\nweb 03');
  assert.equal(wizard.validateCurrentStep().errors.affectedHosts, '"web 03" is not a hostname or an IPv4 address.');
  wizard.setField('affectedHosts', Array.from({ length: 26 }, (_, i) => `ws-${i}`).join('\n'));
  assert.match(wizard.validateCurrentStep().errors.affectedHosts, /at most 25/);
  fill(wizard, { affectedHosts: 'web-02', attackerIp: '', fileHash: '' });
  assert.equal(wizard.validateCurrentStep().valid, true, 'source address and hash are optional');
});

test('a critical incident cannot pass the response step without escalation', () => {
  const wizard = fill(make(), { ...VALID, severity: 'critical' });
  wizard.nextStep();
  wizard.nextStep();
  assert.equal(wizard.currentStep.id, 'response');
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(Object.keys(wizard.errors), ['escalate']);
  wizard.setField('escalate', true);
  assert.equal(wizard.nextStep(), true);
  wizard.goToStep(2);
  wizard.setField('reporterEmail', 'analyst@localhost');
  wizard.setField('actionsTaken', 'none');
  assert.deepEqual(Object.keys(wizard.validateCurrentStep().errors).sort(), ['actionsTaken', 'reporterEmail']);
});

test('pills can jump back any time but only forward past passing steps', () => {
  const wizard = make();
  assert.equal(wizard.canVisit(2), false);
  assert.equal(wizard.goToStep(3), false);
  assert.equal(wizard.canVisit(9), false);
  fill(wizard);
  assert.equal(wizard.goToStep(3), true, 'every step before review passes');
  assert.equal(wizard.goToStep(0), true);
  wizard.setField('title', '');
  assert.equal(wizard.canVisit(1), false);
  assert.equal(wizard.goToStep(0), false, 'already there');
});

test('step states show done, current, broken and not started', () => {
  const wizard = fill(make());
  assert.deepEqual(wizard.getStepStates(), ['current', 'upcoming', 'upcoming', 'upcoming']);
  wizard.nextStep();
  wizard.nextStep();
  assert.deepEqual(wizard.getStepStates(), ['complete', 'complete', 'current', 'upcoming']);
  wizard.goToStep(0);
  wizard.setField('affectedHosts', '');
  assert.deepEqual(wizard.getStepStates(), ['current', 'error', 'complete', 'upcoming']);
});

test('getFormData trims, splits the host list and drops empty optional fields', () => {
  const data = fill(make(), { ...VALID, title: '  Payroll phishing page  ', attackerIp: '  ' }).getFormData();
  assert.equal(data.title, 'Payroll phishing page');
  assert.deepEqual(data.affectedHosts, ['ws-114', 'mail-gw.corp.example', '10.0.4.17']);
  assert.equal(data.attackerIp, null);
  assert.equal(data.fileHash, VALID.fileHash.toLowerCase());
  assert.equal(data.escalate, false);
  assert.throws(() => make().setField('password', 'x'), RangeError);
});

test('the summary groups answers by step with readable labels', () => {
  const summary = fill(make()).getSummary();
  assert.deepEqual(summary.map((group) => [group.index, group.id]), [[0, 'incident'], [1, 'scope'], [2, 'response']]);
  const value = (id, name) => summary.find((g) => g.id === id).items.find((item) => item.label === name).value;
  assert.equal(value('incident', 'Severity'), 'High');
  assert.equal(value('incident', 'Detected'), '2026-11-30 22:14');
  assert.match(value('scope', 'File hash'), /\(SHA-256\)$/);
  assert.equal(value('response', 'Containment'), 'In progress');
  assert.equal(fill(make(), { attackerIp: '' }).getSummary()[1].items[1].value, 'Not given');
});

test('submit builds the report with an ID and a response deadline from the severity', () => {
  const wizard = fill(make());
  assert.equal(wizard.goToStep(3), true);
  const outcome = wizard.submit();
  assert.equal(outcome.ok, true);
  assert.equal(outcome.report.id, 'INC-20261130-2214');
  assert.equal(outcome.report.firstResponseDue, '2026-11-30T23:14', 'high means one hour');
  assert.deepEqual(outcome.report.scope.fileHash, { type: 'SHA-256', value: VALID.fileHash.toLowerCase() });
  assert.deepEqual(wizard.getStepStates(), ['complete', 'complete', 'complete', 'current']);
  wizard.setField('severity', 'critical');
  wizard.setField('escalate', true);
  assert.equal(wizard.submit().report.firstResponseDue, '2026-11-30T22:29');
});

test('submit sends you back to the first broken step', () => {
  const wizard = fill(make());
  wizard.goToStep(3);
  wizard.setField('reporterEmail', 'not-an-email');
  const outcome = wizard.submit();
  assert.equal(outcome.ok, false);
  assert.equal(outcome.stepIndex, 2);
  assert.equal(wizard.currentStep.id, 'response');
  assert.deepEqual(Object.keys(wizard.errors), ['reporterEmail']);
});

test('host, address and date helpers', () => {
  assert.equal(isIPv4('192.0.2.255'), true);
  assert.equal(isIPv4('192.0.2'), false);
  assert.equal(isIPv4('192.0.2.256'), false);
  assert.equal(isHostname('dc-01.corp.example'), true);
  assert.equal(isHostname('-bad.example'), false);
  assert.equal(isHostname('10.0.0.999'), false, 'a broken IP is not a hostname either');
  assert.deepEqual(parseHostList('a, b\nA\n\n c '), ['a', 'b', 'c']);
  assert.equal(parseLocalDateTime('2026-11-30 22:14'), null);
  assert.equal(formatLocal(parseLocalDateTime('2026-01-05T07:09')), '2026-01-05T07:09');
});
