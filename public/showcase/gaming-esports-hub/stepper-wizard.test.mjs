import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GamingEsportsHubStepWizard } from './stepper-wizard.js';

const VALID = {
  teamName: '  Team   Cyber ',
  teamTag: 'cyb',
  region: 'eu',
  captain: 'Kairo',
  player2: 'Nyx',
  player3: 'Rook_7',
  player4: 'Halo.gg',
  player5: 'Wraith-X',
  substitute: '',
  email: 'captain@example.com',
  discord: 'Cyber.Kairo',
  matchSlot: 'saturday',
  rulesAccepted: true,
};

function filled(overrides = {}) {
  const wizard = new GamingEsportsHubStepWizard();
  for (const [name, value] of Object.entries({ ...VALID, ...overrides })) wizard.setField(name, value);
  return wizard;
}

test('starts on the team step and blocks Next until it is filled in', () => {
  const wizard = new GamingEsportsHubStepWizard();
  assert.equal(wizard.currentStep.id, 'team');
  assert.equal(wizard.isFirstStep, true);
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(Object.keys(wizard.errors).sort(), ['region', 'teamName', 'teamTag']);
  assert.equal(wizard.errors.teamName, 'Team name is required.');
  assert.equal(wizard.currentIndex, 0);
});

test('validateCurrentStep checks team name, tag and region formats', () => {
  const wizard = filled({ teamName: '-x', teamTag: 'TOOLONG', region: 'moon' });
  const result = wizard.validateCurrentStep();
  assert.equal(result.valid, false);
  assert.match(result.errors.teamName, /at least 3/);
  assert.match(result.errors.teamTag, /2 to 5/);
  assert.equal(result.errors.region, 'Choose a region.');

  wizard.setField('teamName', '_Cyber');
  assert.match(wizard.validateCurrentStep().errors.teamName, /start with a letter or number/);
  wizard.setField('teamName', 'Team Cyber');
  wizard.setField('teamTag', 'cyb');
  wizard.setField('region', 'eu');
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.currentStep.id, 'roster');
});

test('roster rejects bad gamer tags and the same player twice', () => {
  const wizard = filled({ player3: 'kairo', player4: 'no spaces', substitute: 'NYX' });
  wizard.nextStep();
  assert.equal(wizard.nextStep(), false);
  assert.equal(wizard.errors.player3, 'Player 3 is already on the roster as captain.');
  assert.match(wizard.errors.player4, /3 to 16 letters/);
  assert.equal(wizard.errors.substitute, 'Substitute is already on the roster as player 2.');
  assert.equal(wizard.errors.captain, undefined, 'only the later duplicate is flagged');

  wizard.setField('player3', 'Rook_7');
  wizard.setField('player4', 'Halo.gg');
  wizard.setField('substitute', '');
  assert.equal(wizard.nextStep(), true, 'the substitute is optional');
});

test('contact step needs a real looking email and a match slot, Discord is optional', () => {
  const wizard = filled({ email: 'captain@nowhere', discord: 'Bad Name!', matchSlot: '' });
  wizard.goToStep(2);
  const result = wizard.validateCurrentStep();
  assert.match(result.errors.email, /name@example.com/);
  assert.match(result.errors.discord, /lowercase letters/);
  assert.equal(result.errors.matchSlot, 'Preferred match slot is required.');

  wizard.setField('email', 'captain@example.com');
  wizard.setField('discord', '');
  wizard.setField('matchSlot', 'sunday');
  assert.equal(wizard.validateCurrentStep().valid, true);
});

test('the review step will not submit until the rules box is ticked', () => {
  const wizard = filled({ rulesAccepted: false });
  assert.equal(wizard.goToStep(3), true);
  const outcome = wizard.submit();
  assert.equal(outcome.ok, false);
  assert.equal(outcome.stepIndex, 3);
  assert.equal(outcome.errors.rulesAccepted, 'Accept the tournament rules to register.');
  wizard.setField('rulesAccepted', 'on');
  assert.equal(wizard.submit().ok, true);
});

test('previousStep keeps answers and the pills follow progress', () => {
  const wizard = filled();
  wizard.nextStep();
  wizard.nextStep();
  assert.deepEqual(wizard.getStepStates(), ['complete', 'complete', 'current', 'upcoming']);
  assert.equal(wizard.previousStep(), true);
  assert.deepEqual(wizard.getStepStates(), ['complete', 'current', 'upcoming', 'upcoming']);
  assert.equal(wizard.getFormData().captain, 'Kairo');
  wizard.previousStep();
  assert.equal(wizard.previousStep(), false);
});

test('pills can jump back any time but not past a step that fails', () => {
  const wizard = filled({ player5: '' });
  assert.equal(wizard.canVisit(1), true);
  assert.equal(wizard.canVisit(2), false);
  assert.equal(wizard.goToStep(3), false);
  wizard.setField('player5', 'Wraith-X');
  assert.equal(wizard.goToStep(3), true);
  assert.equal(wizard.goToStep(0), true);
  assert.equal(wizard.canVisit(7), false);
  assert.equal(wizard.canVisit(1.5), false);
});

test('getFormData trims, fixes case and turns the checkbox into a boolean', () => {
  const data = filled().getFormData();
  assert.equal(data.teamName, 'Team Cyber');
  assert.equal(data.teamTag, 'CYB');
  assert.equal(data.discord, 'cyber.kairo');
  assert.equal(data.rulesAccepted, true);
  assert.equal(new GamingEsportsHubStepWizard().getFormData().rulesAccepted, false);
});

test('summary uses option labels, submit builds the registration and roster sheet', () => {
  const wizard = filled({ substitute: 'Echo' });
  const groups = wizard.getSummary();
  assert.deepEqual(groups.map((g) => g.title), ['Team', 'Roster', 'Contact']);
  const values = Object.fromEntries(groups.flatMap((g) => g.items).map((item) => [item.name, item.value]));
  assert.equal(values.region, 'Europe');
  assert.equal(values.matchSlot, 'Saturday afternoon');
  assert.equal(filled().getSummary()[1].items.find((item) => item.name === 'substitute').value, 'Not set');

  const outcome = wizard.submit();
  assert.equal(outcome.ok, true);
  assert.deepEqual(outcome.registration.roster, { captain: 'Kairo', players: ['Nyx', 'Rook_7', 'Halo.gg', 'Wraith-X'], substitute: 'Echo' });
  assert.equal(outcome.sheet, [
    '[CYB] Team Cyber - Europe',
    'Captain: Kairo',
    'Players: Nyx, Rook_7, Halo.gg, Wraith-X',
    'Substitute: Echo',
    'Contact: captain@example.com / Discord cyber.kairo',
    'Preferred slot: Saturday afternoon',
  ].join('\n'));
  assert.deepEqual(wizard.getStepStates(), ['complete', 'complete', 'complete', 'complete']);
  wizard.setField('discord', 'cyber.nyx');
  assert.equal(wizard.getStepStates()[0], 'current', 'an edit after submit needs another submit');
});

test('submit jumps back to the first step that fails', () => {
  const wizard = filled({ email: '' });
  wizard.goToStep(3);
  const outcome = wizard.submit();
  assert.equal(outcome.ok, false);
  assert.equal(outcome.stepIndex, 2);
  assert.equal(wizard.currentStep.id, 'contact');
  assert.equal(wizard.errors.email, 'Captain email is required.');
});

test('setField clears that field error and reset starts over', () => {
  const wizard = new GamingEsportsHubStepWizard();
  wizard.nextStep();
  assert.ok(wizard.errors.teamName);
  wizard.setField('teamName', 'Team Cyber');
  assert.equal(wizard.errors.teamName, undefined);
  assert.ok(wizard.errors.teamTag, 'other errors stay until fixed');
  wizard.reset();
  assert.deepEqual(wizard.errors, {});
  assert.equal(wizard.getFormData().teamName, '');
});

test('rejects unknown fields and wizards with fewer than two steps', () => {
  assert.throws(() => new GamingEsportsHubStepWizard().setField('coach', 'x'), RangeError);
  assert.throws(() => new GamingEsportsHubStepWizard({ steps: [{ id: 'solo', fields: [] }] }), TypeError);
});
