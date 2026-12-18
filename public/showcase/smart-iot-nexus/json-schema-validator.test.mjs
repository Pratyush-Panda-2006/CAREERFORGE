import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SmartIotNexusSchemaValidator, iotTemplates } from './json-schema-validator.js';

const validator = new SmartIotNexusSchemaValidator();

test('checkTypes distinguishes JSON primitives, arrays, integers, and null', () => {
  assert.equal(validator.checkTypes('null', null), true);
  assert.equal(validator.checkTypes('array', [1, 2]), true);
  assert.equal(validator.checkTypes('object', [1, 2]), false);
  assert.equal(validator.checkTypes('integer', 42), true);
  assert.equal(validator.checkTypes('integer', 42.5), false);
});

test('validates sensor template payload and detects bounds/pattern/required errors', () => {
  const validPayload = {
    sensorId: 'sensor-101',
    timestamp: 1700000000,
    metric: 'temperature',
    value: 22.5,
    unit: 'C',
    batteryLevel: 88,
  };
  assert.equal(validator.validate(iotTemplates.sensor.schema, validPayload).valid, true);
  assert.match(validator.formatValidationErrors(), /Validation passed/);

  const badResult = validator.validate(iotTemplates.sensor.schema, {
    sensorId: 'bad-id',
    timestamp: 1.5,
    metric: 'unknown',
    value: 500,
    batteryLevel: 120,
  });
  assert.equal(badResult.valid, false);
  assert.ok(badResult.errors.length >= 5);
  assert.match(validator.formatValidationErrors(), /Missing required property: "unit"/);
});

test('formatJson pretty-prints valid JSON and returns null for malformed text', () => {
  assert.equal(validator.formatJson('{"a":1}'), '{\n  "a": 1\n}');
  assert.equal(validator.formatJson('{invalid'), null);
});
