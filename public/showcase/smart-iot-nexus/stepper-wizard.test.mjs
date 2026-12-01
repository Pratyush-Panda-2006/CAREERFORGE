import test from 'node:test';
import assert from 'node:assert/strict';
import { SmartIotNexusStepWizard, isValidHost } from './stepper-wizard.js';

const VALID = {
  deviceName: 'Boiler room probe 2',
  deviceType: 'temperature',
  serial: 'ab12-cd34',
  protocol: 'mqtt',
  gatewayHost: 'gateway.local',
  port: '1883',
  sampleInterval: '60',
  alertLow: '-5',
  alertHigh: '85.5'
};

function filled(overrides = {}) {
  const wizard = new SmartIotNexusStepWizard();
  for (const [name, value] of Object.entries({ ...VALID, ...overrides })) wizard.setField(name, value);
  return wizard;
}

test('starts on the first step and blocks next until required fields are filled', () => {
  const wizard = new SmartIotNexusStepWizard();
  assert.equal(wizard.currentIndex, 0);
  assert.equal(wizard.isFirstStep, true);
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(Object.keys(wizard.errors).sort(), ['deviceName', 'deviceType', 'serial']);
  assert.equal(wizard.errors.deviceName, 'Device name is required.');
});

test('validateCurrentStep reports format and range problems', () => {
  const wizard = filled({ serial: 'AB12CD34', deviceName: 'ab' });
  const result = wizard.validateCurrentStep();
  assert.equal(result.valid, false);
  assert.match(result.errors.serial, /AB12-CD34/);
  assert.match(result.errors.deviceName, /at least 3/);

  wizard.setField('serial', 'ab12-cd34');
  wizard.setField('deviceName', 'Boiler probe');
  assert.equal(wizard.nextStep(), true);
  wizard.setField('port', '70000');
  wizard.setField('gatewayHost', 'bad host!');
  const step2 = wizard.validateCurrentStep();
  assert.match(step2.errors.port, /at most 65535/);
  assert.match(step2.errors.gatewayHost, /hostname or an IPv4/);
});

test('high alert must sit above the low alert', () => {
  const wizard = filled({ alertLow: '50', alertHigh: '20' });
  wizard.nextStep();
  wizard.nextStep();
  assert.equal(wizard.currentStep.id, 'thresholds');
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.alertHigh, /above the low/);
  wizard.setField('alertHigh', '90');
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.isLastStep, true);
});

test('previousStep keeps answers and the step states follow progress', () => {
  const wizard = filled();
  wizard.nextStep();
  wizard.nextStep();
  assert.deepEqual(wizard.getStepStates(), ['complete', 'complete', 'current', 'upcoming']);
  assert.equal(wizard.previousStep(), true);
  assert.deepEqual(wizard.getStepStates(), ['complete', 'current', 'upcoming', 'upcoming']);
  assert.equal(wizard.getFormData().gatewayHost, 'gateway.local');
  wizard.previousStep();
  assert.equal(wizard.previousStep(), false);
});

test('pills can jump back freely but not past an invalid step', () => {
  const wizard = filled({ gatewayHost: '' });
  assert.equal(wizard.canVisit(1), true);
  assert.equal(wizard.canVisit(3), false);
  assert.equal(wizard.goToStep(3), false);
  wizard.setField('gatewayHost', '10.0.0.12');
  assert.equal(wizard.goToStep(3), true);
  assert.equal(wizard.goToStep(0), true);
  assert.equal(wizard.canVisit(9), false);
});

test('getFormData trims, upper-cases the serial and parses numbers', () => {
  const data = filled({ deviceName: '  Line 4 flow  ' }).getFormData();
  assert.equal(data.deviceName, 'Line 4 flow');
  assert.equal(data.serial, 'AB12-CD34');
  assert.equal(data.port, 1883);
  assert.equal(data.alertLow, -5);
  assert.equal(data.alertHigh, 85.5);
});

test('summary shows option labels and units, submit builds the config', () => {
  const wizard = filled();
  const groups = wizard.getSummary();
  assert.deepEqual(groups.map((g) => g.title), ['Device', 'Connectivity', 'Thresholds']);
  const values = Object.fromEntries(groups.flatMap((g) => g.items).map((item) => [item.name, item.value]));
  assert.equal(values.deviceType, 'Temperature probe');
  assert.equal(values.protocol, 'MQTT');
  assert.equal(values.sampleInterval, '60 s');
  assert.equal(values.alertHigh, '85.5 °C');

  const outcome = wizard.submit();
  assert.equal(outcome.ok, true);
  assert.deepEqual(outcome.config.connectivity, { protocol: 'mqtt', host: 'gateway.local', port: 1883 });
  assert.deepEqual(outcome.config.telemetry.alerts, { low: -5, high: 85.5, unit: '°C' });
  assert.equal(wizard.getStepStates()[3], 'complete');
});

test('submit jumps back to the first broken step', () => {
  const wizard = filled({ sampleInterval: '0' });
  const outcome = wizard.submit();
  assert.equal(outcome.ok, false);
  assert.equal(outcome.stepIndex, 2);
  assert.equal(wizard.currentStep.id, 'thresholds');
  assert.match(wizard.errors.sampleInterval, /at least 1/);
});

test('rejects unknown fields and bad step lists', () => {
  assert.throws(() => new SmartIotNexusStepWizard().setField('nope', 1), RangeError);
  assert.throws(() => new SmartIotNexusStepWizard({ steps: [] }), TypeError);
});

test('isValidHost accepts hostnames and IPv4 only', () => {
  assert.equal(isValidHost('broker.example.com'), true);
  assert.equal(isValidHost('192.168.1.20'), true);
  assert.equal(isValidHost('300.1.1.1'), false);
  assert.equal(isValidHost('-bad.local'), false);
  assert.equal(isValidHost(''), false);
});
