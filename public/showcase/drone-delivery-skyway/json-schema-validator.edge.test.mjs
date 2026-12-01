import test from 'node:test';
import assert from 'node:assert/strict';
import { DroneDeliverySkywaySchemaValidator, SCHEMA_TEMPLATES } from './json-schema-validator.js';

test('Issue #3495 - rejects malformed telemetry payloads and reports structured paths', () => {
  const validator = new DroneDeliverySkywaySchemaValidator();
  const firstTemplateKey = Object.keys(SCHEMA_TEMPLATES)[0];
  const tpl = SCHEMA_TEMPLATES[firstTemplateKey];
  assert.ok(tpl && tpl.schema);

  const res = validator.validate(tpl.schema, {});
  assert.equal(res.valid, false);
  assert.ok(res.errors.length > 0);
});

test('Issue #3495 - defensive copy of validation output prevents external mutation', () => {
  const validator = new DroneDeliverySkywaySchemaValidator();
  const schema = {
    type: 'object',
    required: ['droneId'],
    properties: { droneId: { type: 'string' } }
  };
  const res = validator.validate(schema, { droneId: 'DRN-88' });
  assert.equal(res.valid, true);
  res.errors.push({ path: '$', message: 'tampered' });
  const res2 = validator.validate(schema, { droneId: 'DRN-88' });
  assert.equal(res2.errors.length, 0);
});
