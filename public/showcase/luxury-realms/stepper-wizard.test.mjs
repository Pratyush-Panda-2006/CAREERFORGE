import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, LuxuryRealmsStepWizard, toISODate } from './stepper-wizard.js';

// Fixed clock: 1 December 2026, local time.
const today = () => new Date(2026, 11, 1, 9, 30);
const wizard = () => new LuxuryRealmsStepWizard({ today });

function fill(w, values) {
  for (const [name, value] of Object.entries(values)) w.setField(name, value);
}

const RESIDENCE = { residence: 'royal', arrival: '2027-01-10', nights: '5' };
const GUESTS = { leadName: 'Meera Kapoor', email: 'meera@example.com', adults: '4', children: '2', occasion: 'anniversary' };
const ARRIVAL = { transfer: 'jet', departureAirport: 'eglf', arrivalTime: '14:30', notes: 'Vegetarian menu please.' };

function completed() {
  const w = wizard();
  fill(w, RESIDENCE);
  assert.equal(w.nextStep(), true);
  fill(w, GUESTS);
  assert.equal(w.nextStep(), true);
  fill(w, ARRIVAL);
  assert.equal(w.nextStep(), true);
  return w;
}

test('date helpers work on local calendar days', () => {
  assert.equal(toISODate(today()), '2026-12-01');
  assert.equal(addDays('2026-12-29', 5), '2027-01-03');
  assert.equal(addDays('2028-02-27', 2), '2028-02-29');
});

test('an empty first step blocks nextStep and lists every problem', () => {
  const w = wizard();
  assert.equal(w.nextStep(), false);
  assert.equal(w.index, 0);
  assert.deepEqual(Object.keys(w.errors).sort(), ['arrival', 'nights', 'residence']);
  w.setField('residence', 'coral');
  assert.equal('residence' in w.errors, false);
});

test('arrival dates and nights are range checked', () => {
  const w = wizard();
  const arrivalError = (value) => {
    w.setField('arrival', value);
    return w.validateCurrentStep().errors.arrival;
  };
  fill(w, { residence: 'overwater', nights: '3' });
  assert.match(arrivalError('2026-11-30'), /past/);
  assert.equal(arrivalError('2026-12-01'), undefined);
  assert.match(arrivalError('2028-07-01'), /18 months/);
  assert.match(arrivalError('2027-02-30'), /not a real date/);

  w.setField('arrival', '2027-03-01');
  for (const [nights, pattern] of [['1', /2 to 28/], ['29', /2 to 28/], ['2.5', /whole number/]]) {
    w.setField('nights', nights);
    assert.match(w.validateCurrentStep().errors.nights, pattern);
  }
  w.setField('nights', '28');
  assert.equal(w.validateCurrentStep().valid, true);
});

test('guest step checks contact details and the residence capacity', () => {
  const w = wizard();
  fill(w, { ...RESIDENCE, residence: 'overwater' });
  w.nextStep();
  fill(w, { leadName: 'M', email: 'meera@', adults: '0' });
  let { errors } = w.validateCurrentStep();
  assert.match(errors.leadName, /2 to 60/);
  assert.match(errors.email, /name@example.com/);
  assert.match(errors.adults, /At least one adult/);

  fill(w, { leadName: 'Meera Kapoor', email: 'meera@example.com', adults: '6', children: '3' });
  ({ errors } = w.validateCurrentStep());
  assert.equal(errors.adults, 'Overwater Horizon Villa sleeps up to 8. You have 9 guests.');

  w.setField('children', '');
  assert.equal(w.getFormData().children, 0);
  assert.equal(w.nextStep(), true);
});

test('arrival rules depend on the transfer and unused fields come back as null', () => {
  const w = wizard();
  fill(w, { ...RESIDENCE, ...GUESTS });
  w.nextStep();
  w.nextStep();
  assert.equal(w.step.id, 'arrival');

  w.setField('transfer', 'jet');
  assert.deepEqual(Object.keys(w.validateCurrentStep().errors).sort(), ['arrivalTime', 'departureAirport']);
  fill(w, { departureAirport: 'lhr', arrivalTime: '10:00' });
  assert.match(w.validateCurrentStep().errors.departureAirport, /ICAO/);
  w.setField('departureAirport', ' tffj ');
  assert.equal(w.validateCurrentStep().valid, true);
  assert.equal(w.getFormData().departureAirport, 'TFFJ');

  fill(w, { transfer: 'seaplane', arrivalTime: '18:45' });
  assert.match(w.validateCurrentStep().errors.arrivalTime, /daylight/);
  assert.equal(w.getFormData().departureAirport, null);
  w.setField('arrivalTime', '17:30');
  assert.equal(w.validateCurrentStep().valid, true);

  w.setField('transfer', 'own');
  w.setField('arrivalTime', '');
  assert.equal(w.validateCurrentStep().valid, true);
  assert.equal(w.getFormData().arrivalTime, null);

  w.setField('notes', 'x'.repeat(301));
  assert.match(w.validateCurrentStep().errors.notes, /301/);
});

test('previousStep goes back freely and pills only jump forward over valid steps', () => {
  const w = wizard();
  assert.equal(w.previousStep(), false);
  assert.equal(w.canVisit(2), false);
  assert.equal(w.goToStep(3), false);
  fill(w, RESIDENCE);
  assert.equal(w.canVisit(1), true);
  assert.equal(w.canVisit(2), false);
  assert.equal(w.goToStep(1), true);
  fill(w, GUESTS);
  assert.equal(w.goToStep(2), true);
  assert.equal(w.previousStep(), true);
  assert.equal(w.goToStep(0), true);
  assert.equal(w.canVisit(9), false);

  // Breaking step 1 from step 1 locks the later pills again.
  w.setField('nights', '40');
  assert.equal(w.canVisit(2), false);
  assert.equal(w.nextStep(), false);
  assert.equal(w.index, 0);
});

test('step states mark finished steps done and the review only after submit', () => {
  const w = completed();
  assert.deepEqual(w.getStepStates(), ['done', 'done', 'done', 'current']);
  w.goToStep(1);
  assert.deepEqual(w.getStepStates(), ['done', 'current', 'done', 'todo']);
  w.setField('email', 'nope');
  assert.deepEqual(w.getStepStates(), ['done', 'current', 'done', 'todo']);
  w.goToStep(0);
  assert.equal(w.getStepStates()[1], 'todo');
  assert.equal(w.canVisit(3), false);
});

test('getFormData parses numbers, trims text and keeps the occasion key', () => {
  const data = completed().getFormData();
  assert.deepEqual(data, {
    residence: 'royal', arrival: '2027-01-10', nights: 5,
    leadName: 'Meera Kapoor', email: 'meera@example.com', adults: 4, children: 2, occasion: 'anniversary',
    transfer: 'jet', departureAirport: 'EGLF', arrivalTime: '14:30', notes: 'Vegetarian menu please.'
  });
});

test('summary, estimate and brief read back the answers', () => {
  const w = completed();
  const { groups, estimate } = w.getSummary();
  assert.deepEqual(groups.map((g) => [g.index, g.title]), [[0, 'Residence'], [1, 'Guests'], [2, 'Arrival']]);
  assert.deepEqual(groups[0].rows[2], ['Nights', '5 (leave 2027-01-15)']);
  assert.deepEqual(groups[1].rows[2], ['Guests', '4 adults, 2 children']);
  assert.deepEqual(groups[2].rows[1], ['Flying from', 'EGLF']);
  assert.equal(estimate, '$140,000 for 5 nights at $28,000 a night');

  const outcome = w.submit();
  assert.equal(outcome.ok, true);
  assert.match(outcome.reference, /^AR-[0-9A-Z]{7}$/);
  assert.equal(outcome.reference, completed().getReference());
  assert.ok(outcome.brief.startsWith(`Aura Realm stay request ${outcome.reference}`));
  assert.ok(outcome.brief.includes('  Transfer: Private jet, then a short boat ride'));
  assert.ok(outcome.brief.endsWith('Illustrative estimate: $140,000 for 5 nights at $28,000 a night'));
  assert.equal(w.getStepStates()[3], 'done');
});

test('submit re-checks everything and sends you to the first broken step', () => {
  const w = completed();
  w.goToStep(0);
  // Ten guests fit the Royal estate but not the Overwater villa.
  w.setField('residence', 'overwater');
  w.setField('adults', '8');
  assert.equal(w.goToStep(3), false);
  const outcome = w.submit();
  assert.equal(outcome.ok, false);
  assert.equal(outcome.stepIndex, 1);
  assert.equal(w.index, 1);
  assert.match(w.errors.adults, /sleeps up to 8/);
});

test('rejects bad setup and unknown fields', () => {
  assert.throws(() => new LuxuryRealmsStepWizard({ steps: [] }), TypeError);
  assert.throws(() => wizard().setField('budget', '1'), RangeError);
  const w = completed();
  w.reset();
  assert.equal(w.index, 0);
  assert.equal(w.getFormData().leadName, '');
});
