import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CryptoExchangeProStepWizard, isEvmAddress, liquidationDistance } from './stepper-wizard.js';

const WALLET = '0x52908400098527886E0F7030069857D2E4169EE7';

const GOOD = {
  accountLabel: 'Main perps',
  walletAddress: WALLET,
  network: 'arbitrum',
  settlementAsset: 'usdc',
  marginMode: 'isolated',
  experience: 'intermediate',
  defaultLeverage: '10',
  stopLossPct: '4.5',
  takeProfitPct: '',
  dailyLossLimit: '500',
  riskAck: true,
  sessionDays: '7',
  marginAlerts: false,
  alertEmail: ''
};

function wizardWith(changes = {}) {
  const wizard = new CryptoExchangeProStepWizard();
  for (const [name, value] of Object.entries({ ...GOOD, ...changes })) wizard.setField(name, value);
  return wizard;
}

function walkTo(wizard, index) {
  while (wizard.currentIndex < index) assert.equal(wizard.nextStep(), true, `stuck on step ${wizard.currentIndex}`);
}

test('an empty first step blocks Next and reports every required field', () => {
  const wizard = new CryptoExchangeProStepWizard();
  assert.equal(wizard.isFirstStep, true);
  assert.equal(wizard.nextStep(), false);
  assert.equal(wizard.currentIndex, 0);
  assert.deepEqual(Object.keys(wizard.errors), ['accountLabel', 'walletAddress', 'network']);
  assert.equal(wizard.errors.network, 'Network is required.');
});

test('wallet step checks the label characters and the address format', () => {
  const wizard = wizardWith({ accountLabel: 'my <script>', walletAddress: '0x1234' });
  const result = wizard.validateCurrentStep();
  assert.equal(result.valid, false);
  assert.match(result.errors.accountLabel, /letters, numbers/);
  assert.match(result.errors.walletAddress, /40 hex/);
  assert.equal(isEvmAddress(WALLET), true);
  assert.equal(isEvmAddress(`${WALLET}0`), false);
  assert.equal(isEvmAddress('52908400098527886E0F7030069857D2E4169EE7'), false);
});

test('leverage is capped by the experience level', () => {
  const wizard = wizardWith({ experience: 'new', defaultLeverage: '20' });
  walkTo(wizard, 1);
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.defaultLeverage, /capped at 5x/);
  wizard.setField('defaultLeverage', '5');
  assert.equal(wizard.nextStep(), true);

  // 100x is allowed for advanced traders as long as the stop loss sits inside the 0.5% liquidation distance.
  walkTo(wizardWith({ experience: 'advanced', defaultLeverage: '100', stopLossPct: '0.3' }), 3);

  wizard.setField('defaultLeverage', '2.5');
  wizard.goToStep(1);
  assert.match(wizard.validateCurrentStep().errors.defaultLeverage, /whole number/);
});

test('the stop loss has to trigger before the liquidation distance', () => {
  assert.equal(liquidationDistance(10), 9.5);
  assert.equal(liquidationDistance(100), 0.5);
  assert.equal(liquidationDistance(0), null);

  const wizard = wizardWith({ defaultLeverage: '20', stopLossPct: '6' });
  walkTo(wizard, 2);
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.stopLossPct, /At 20x .* about a 4.5% move/);
  wizard.setField('stopLossPct', '4');
  assert.equal(wizard.nextStep(), true);
});

test('the risk box must be ticked and take profit is optional but range checked', () => {
  const wizard = wizardWith({ riskAck: false, takeProfitPct: '0' });
  walkTo(wizard, 2);
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.riskAck, /liquidation risk/);
  assert.match(wizard.errors.takeProfitPct, /at least 0.1/);
  wizard.setField('riskAck', true);
  wizard.setField('takeProfitPct', '');
  assert.equal(wizard.nextStep(), true);
});

test('alert email is only required when margin alerts are on', () => {
  const wizard = wizardWith({ marginAlerts: true });
  walkTo(wizard, 3);
  assert.equal(wizard.nextStep(), false);
  assert.equal(wizard.errors.alertEmail, 'Alert email is required when margin alerts are on.');
  wizard.setField('alertEmail', 'trader@example');
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.alertEmail, /does not look like/);
  wizard.setField('alertEmail', 'trader@example.com');
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.isLastStep, true);
  assert.equal(wizard.nextStep(), false, 'there is no step after review');
});

test('previousStep goes back and clears errors, but not past the first step', () => {
  const wizard = wizardWith({ dailyLossLimit: '' });
  walkTo(wizard, 2);
  wizard.nextStep();
  assert.ok(wizard.errors.dailyLossLimit);
  assert.equal(wizard.previousStep(), true);
  assert.equal(wizard.currentIndex, 1);
  assert.deepEqual(wizard.errors, {});
  wizard.previousStep();
  assert.equal(wizard.previousStep(), false);
});

test('pills can jump back freely but only forward over valid steps', () => {
  const wizard = wizardWith({ stopLossPct: '' });
  assert.equal(wizard.goToStep(4), false);
  assert.equal(wizard.goToStep(2), true, 'wallet and margin are valid');
  assert.equal(wizard.goToStep(3), false, 'risk controls are missing a stop loss');
  assert.equal(wizard.goToStep(0), true);
  assert.equal(wizard.goToStep(9), false);
  assert.deepEqual(wizard.getStepStates(), ['current', 'complete', 'upcoming', 'upcoming', 'upcoming']);
});

test('getFormData parses numbers, booleans and blanks', () => {
  const data = wizardWith({ takeProfitPct: ' 12.5 ', marginAlerts: 'on' }).getFormData();
  assert.equal(data.defaultLeverage, 10);
  assert.equal(data.stopLossPct, 4.5);
  assert.equal(data.takeProfitPct, 12.5);
  assert.equal(data.riskAck, true);
  assert.equal(data.marginAlerts, true);
  assert.equal(new CryptoExchangeProStepWizard().getFormData().defaultLeverage, null);
  assert.throws(() => new CryptoExchangeProStepWizard().setField('seedPhrase', 'x'), RangeError);
});

test('review summary uses option labels and units', () => {
  const groups = wizardWith().getSummary();
  assert.deepEqual(groups.map((g) => g.title), ['Wallet', 'Margin', 'Risk controls', 'Alerts']);
  const values = Object.fromEntries(groups.flatMap((g) => g.items.map((item) => [item.name, item.value])));
  assert.equal(values.network, 'Arbitrum One');
  assert.equal(values.experience, '1 to 3 years');
  assert.equal(values.defaultLeverage, '10x');
  assert.equal(values.stopLossPct, '4.5%');
  assert.equal(values.takeProfitPct, 'Not set');
  assert.equal(values.dailyLossLimit, '500 USD');
  assert.equal(values.riskAck, 'Yes');
  assert.equal(values.sessionDays, '7 days');
});

test('submit re-checks everything, lands on the first broken step and builds settings when clean', () => {
  const wizard = wizardWith();
  walkTo(wizard, 4);
  wizard.setField('walletAddress', 'not an address');
  const failed = wizard.submit();
  assert.equal(failed.ok, false);
  assert.equal(failed.stepIndex, 0);
  assert.equal(wizard.currentIndex, 0);

  wizard.setField('walletAddress', WALLET);
  const done = wizard.submit();
  assert.equal(done.ok, true);
  assert.deepEqual(done.settings, {
    account: { label: 'Main perps', wallet: WALLET, network: 'arbitrum' },
    margin: { settlementAsset: 'USDC', mode: 'isolated', defaultLeverage: 10, leverageCap: 25 },
    risk: { stopLossPct: 4.5, takeProfitPct: null, liquidationDistancePct: 9.5, dailyLossLimitUsd: 500 },
    alerts: { sessionKeyDays: 7, marginAlerts: false, email: null }
  });
  assert.equal(wizard.getStepStates()[4], 'complete');

  wizard.reset();
  assert.equal(wizard.currentIndex, 0);
  assert.equal(wizard.getFormData().walletAddress, '');
});
