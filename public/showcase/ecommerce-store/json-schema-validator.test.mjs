import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EcommerceStoreSchemaValidator } from './json-schema-validator.js';

const schema = {
  type: 'object',
  required: ['sku', 'stock'],
  additionalProperties: false,
  properties: { sku: { type: 'string' }, stock: { type: 'array', items: { type: 'integer' } } },
};

test('tells JSON types apart', () => {
  const validator = new EcommerceStoreSchemaValidator();
  assert.equal(validator.checkTypes('array', []), true);
  assert.equal(validator.checkTypes('object', []), false);
  assert.equal(validator.checkTypes('object', null), false);
  assert.equal(validator.checkTypes('integer', 1.5), false);
  assert.equal(validator.checkTypes(['string', 'null'], null), true);
});

test('accepts a matching payload', () => {
  const result = new EcommerceStoreSchemaValidator().validate(schema, { sku: 'NX-100', stock: [4] });
  assert.deepEqual(result, { valid: true, errors: [] });
});

test('reports every problem with its path', () => {
  const validator = new EcommerceStoreSchemaValidator();
  assert.equal(validator.validate(schema, { stock: [4, 'none'], extra: 1 }).valid, false);
  assert.deepEqual(validator.formatValidationErrors(), [
    '$: missing required property "sku"',
    '$.stock[1]: expected integer, got string',
    '$: unexpected property "extra"',
  ]);
});

test('built-in object names are not treated as known or present properties', () => {
  const validator = new EcommerceStoreSchemaValidator();
  assert.equal(validator.validate({ required: ['toString'] }, {}).valid, false);
  assert.equal(validator.validate({ additionalProperties: false, properties: {} }, { constructor: 1 }).valid, false);
});

test('enum compares objects by content', () => {
  const validator = new EcommerceStoreSchemaValidator();
  const rule = { enum: [{ a: 1, b: [2] }] };
  assert.equal(validator.validate(rule, { b: [2], a: 1 }).valid, true);
  assert.equal(validator.validate(rule, { a: 1 }).valid, false);
});

test('rejects a schema that is not an object', () => {
  const result = new EcommerceStoreSchemaValidator().validate(null, {});
  assert.equal(result.errors[0].message, 'schema must be an object');
});

test('parses JSON and names the input that is broken', () => {
  const validator = new EcommerceStoreSchemaValidator();
  assert.deepEqual(validator.parseJson('[1]'), { value: [1] });
  assert.match(validator.parseJson('{\n"a": 1,\n}', 'Payload').error, /^Payload syntax error( on line 3)?:/);
});

test('ecommerce-store cart & SKU payload schema validation (#3531)', () => {
  const validator = new EcommerceStoreSchemaValidator();
  const validOrder = { sku: 'SKU-4092', stock: [10, 25, 0] };
  const validRes = validator.validate(schema, validOrder);
  assert.equal(validRes.valid, true);

  const invalidOrder = { sku: 4092, stock: ['invalid'] };
  const invalidRes = validator.validate(schema, invalidOrder);
  assert.equal(invalidRes.valid, false);
  assert.ok(invalidRes.errors.length >= 2);
});
