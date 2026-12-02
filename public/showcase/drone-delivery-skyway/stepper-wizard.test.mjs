import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DroneDeliverySkywayStepWizard,
  estimateSortieMetrics,
  checkField,
} from './stepper-wizard.js';

const VALID_INPUT = {
  missionCallsign: 'SKY-ALPHA-402',
  droneClass: 'vtol_wing',
  corridorTier: 'mid_transit',
  payloadKg: '3.5',
  distanceKm: '18',
  cruiseAltitudeM: '105',
  windSpeedKt: '12',
  dispatchPriority: 'priority',
  operatorNotes: 'Helipad B2 beacon active',
};

function createFilledWizard(overrides = {}) {
  const wizard = new DroneDeliverySkywayStepWizard();
  for (const [key, value] of Object.entries({ ...VALID_INPUT, ...overrides })) {
    wizard.set(key, value);
  }
  return wizard;
}

test('starts at step 0 and blocks nextStep() until Step 1 passes validation', () => {
  const wizard = new DroneDeliverySkywayStepWizard();
  assert.equal(wizard.index, 0);
  assert.equal(wizard.isFirst, true);
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(
    Object.keys(wizard.errors).sort(),
    ['corridorTier', 'droneClass', 'missionCallsign']
  );
  assert.equal(wizard.index, 0);
});

test('validateCurrentStep enforces mission callsign length and character rules', () => {
  const wizard = createFilledWizard({ missionCallsign: 'S1' });
  let res = wizard.validateCurrentStep();
  assert.equal(res.valid, false);
  assert.match(res.errors.missionCallsign, /between 3 and 36/);

  wizard.set('missionCallsign', '-BAD-START');
  res = wizard.validateCurrentStep();
  assert.equal(res.valid, false);
  assert.match(res.errors.missionCallsign, /start with a letter or number/);

  wizard.set('missionCallsign', 'SKY-BRAVO-12');
  assert.equal(wizard.validateCurrentStep().valid, true);
});

test('enforces cross-step payload, range, and altitude corridor gates on Step 2', () => {
  const lightOverload = createFilledWizard({
    droneClass: 'light_quad',
    payloadKg: '4.5',
    distanceKm: '15',
    corridorTier: 'low_urban',
    cruiseAltitudeM: '110',
  });
  assert.equal(lightOverload.nextStep(), true);
  assert.equal(lightOverload.nextStep(), false);
  assert.match(lightOverload.errors.payloadKg, /at most 3 kg/);
  assert.match(lightOverload.errors.distanceKm, /cannot exceed 12 km/);
  assert.match(lightOverload.errors.cruiseAltitudeM, /between 60 and 90 m AGL/);
});

test('enforces airframe wind ceiling and emergency corridor restriction on Step 3', () => {
  const groundedWind = createFilledWizard({
    droneClass: 'light_quad',
    corridorTier: 'low_urban',
    payloadKg: '2.0',
    distanceKm: '8',
    cruiseAltitudeM: '75',
    windSpeedKt: '22',
    dispatchPriority: 'emergency',
  });
  assert.equal(groundedWind.nextStep(), true);
  assert.equal(groundedWind.nextStep(), true);
  assert.equal(groundedWind.nextStep(), false);
  assert.match(groundedWind.errors.windSpeedKt, /grounded above 18 kt/);
  assert.match(groundedWind.errors.dispatchPriority, /Mid Transit or Express High/);

  groundedWind.set('windSpeedKt', '14');
  groundedWind.set('dispatchPriority', 'standard');
  assert.equal(groundedWind.nextStep(), true);
  assert.equal(groundedWind.isLast, true);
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
  assert.equal(wizard.getFormData().missionCallsign, 'SKY-ALPHA-402');

  assert.equal(wizard.previousStep(), true);
  assert.equal(wizard.previousStep(), false);
});

test('canReach and goToStep allow jumping back freely and prevent skipping invalid steps', () => {
  const wizard = createFilledWizard({ distanceKm: '' });
  assert.equal(wizard.canReach(1), true);
  assert.equal(wizard.canReach(2), false);
  assert.equal(wizard.goToStep(3), false);

  wizard.set('distanceKm', '18');
  assert.equal(wizard.goToStep(3), true);
  assert.equal(wizard.index, 3);
  assert.equal(wizard.goToStep(0), true);
  assert.equal(wizard.index, 0);
  assert.equal(wizard.canReach(-1), false);
  assert.equal(wizard.canReach(9), false);
});

test('getFormData trims text and parses numeric fields accurately', () => {
  const wizard = createFilledWizard({
    missionCallsign: '  SKY-DELTA-99  ',
    payloadKg: ' 4.25 ',
    cruiseAltitudeM: ' 115 ',
    operatorNotes: '   ',
  });
  const data = wizard.getFormData();
  assert.equal(data.missionCallsign, 'SKY-DELTA-99');
  assert.equal(data.payloadKg, 4.25);
  assert.equal(data.cruiseAltitudeM, 115);
  assert.equal(data.operatorNotes, '');

  const badNum = createFilledWizard({ payloadKg: 'heavy' }).getFormData();
  assert.ok(Number.isNaN(badNum.payloadKg));
});

test('getSummary and finish() aggregate readable labels and compute sortie telemetry', () => {
  const wizard = createFilledWizard();
  wizard.nextStep();
  wizard.nextStep();
  wizard.nextStep();

  const summary = wizard.getSummary();
  assert.equal(summary.length, 3);
  assert.equal(summary[0].items[0].value, 'SKY-ALPHA-402');
  assert.match(summary[0].items[1].value, /VTOL Wing/);

  const outcome = wizard.finish();
  assert.equal(outcome.ok, true);
  assert.equal(wizard.getStepStates()[3], 'done');
  assert.ok(outcome.metrics.flightTimeMin >= 2);
  assert.ok(outcome.metrics.batteryUsedPct + outcome.metrics.reservePct === 100 || outcome.metrics.reservePct >= 5);
  assert.equal(outcome.spec.callsign, 'SKY-ALPHA-402');
  assert.equal(outcome.spec.corridor.altitudeM, 105);

  const directMetrics = estimateSortieMetrics(wizard.getFormData());
  assert.deepEqual(outcome.metrics, directMetrics);
  assert.equal(checkField('operatorNotes', { operatorNotes: 'x'.repeat(121) }) !== null, true);
});
