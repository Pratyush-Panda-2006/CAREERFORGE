import test from 'node:test';
import assert from 'node:assert/strict';
import { LegalSmartContractsSchemaValidator } from './json-schema-validator.js';

test('Issue #3515 - validates nested contract parties and array constraints', () => {
  const validator = new LegalSmartContractsSchemaValidator();
  const schema = {
    type: 'object',
    required: ['contractId', 'parties', 'escrow'],
    properties: {
      contractId: { type: 'string', minLength: 5 },
      parties: {
        type: 'array',
        minItems: 2,
        items: {
          type: 'object',
          required: ['address', 'role'],
          properties: {
            address: { type: 'string', minLength: 10 },
            role: { type: 'string', enum: ['buyer', 'seller', 'arbiter'] }
          }
        }
      },
      escrow: {
        type: 'object',
        required: ['amount', 'currency'],
        properties: {
          amount: { type: 'number', minimum: 0.01 },
          currency: { type: 'string', enum: ['USDC', 'ETH', 'DAI'] }
        }
      }
    }
  };

  const valid = {
    contractId: 'LSC-2026-01',
    parties: [
      { address: '0x111111111111', role: 'buyer' },
      { address: '0x222222222222', role: 'seller' }
    ],
    escrow: { amount: 2500.5, currency: 'USDC' }
  };
  assert.equal(validator.validate(schema, valid).valid, true);

  const invalid = {
    contractId: 'LSC',
    parties: [{ address: '0x11', role: 'guest' }],
    escrow: { amount: 0, currency: 'BTC' }
  };
  const res = validator.validate(schema, invalid);
  assert.equal(res.valid, false);
  assert.ok(res.errors.length >= 3);
  const formatted = validator.formatValidationErrors(res.errors);
  assert.ok(formatted.length > 0);
});
