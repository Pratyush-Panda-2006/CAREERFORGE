import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EdtechAcademySchemaValidator } from './json-schema-validator.js';

const schema = {
  type: 'object',
  required: ['course', 'scores'],
  additionalProperties: false,
  properties: { course: { type: 'string' }, scores: { type: 'array', items: { type: 'integer' } } },
};

test('tells JSON types apart', () => {
  const validator = new EdtechAcademySchemaValidator();
  assert.equal(validator.checkTypes('array', []), true);
  assert.equal(validator.checkTypes('object', []), false);
  assert.equal(validator.checkTypes('object', null), false);
  assert.equal(validator.checkTypes('integer', 1.5), false);
  assert.equal(validator.checkTypes(['string', 'null'], null), true);
});

test('accepts a matching payload', () => {
  const result = new EdtechAcademySchemaValidator().validate(schema, { course: 'JS-101', scores: [90] });
  assert.deepEqual(result, { valid: true, errors: [] });
});

test('reports every problem with its path', () => {
  const validator = new EdtechAcademySchemaValidator();
  assert.equal(validator.validate(schema, { scores: [90, 'A'], extra: 1 }).valid, false);
  assert.deepEqual(validator.formatValidationErrors(), [
    '$: missing required property "course"',
    '$.scores[1]: expected integer, got string',
    '$: unexpected property "extra"',
  ]);
});

test('built-in object names are not treated as known or present properties', () => {
  const validator = new EdtechAcademySchemaValidator();
  assert.equal(validator.validate({ required: ['toString'] }, {}).valid, false);
  assert.equal(validator.validate({ additionalProperties: false, properties: {} }, { constructor: 1 }).valid, false);
});

test('enum compares objects by content', () => {
  const validator = new EdtechAcademySchemaValidator();
  const rule = { enum: [{ a: 1, b: [2] }] };
  assert.equal(validator.validate(rule, { b: [2], a: 1 }).valid, true);
  assert.equal(validator.validate(rule, { a: 1 }).valid, false);
});

test('rejects a schema that is not an object', () => {
  const result = new EdtechAcademySchemaValidator().validate(null, {});
  assert.equal(result.errors[0].message, 'schema must be an object');
});

test('parses JSON and names the input that is broken', () => {
  const validator = new EdtechAcademySchemaValidator();
  assert.deepEqual(validator.parseJson('[1]'), { value: [1] });
  assert.match(validator.parseJson('{\n"a": 1,\n}', 'Payload').error, /^Payload syntax error( on line 3)?:/);
});

test('validates numeric bounds, string length constraints, and formats JSON', () => {
  const validator = new EdtechAcademySchemaValidator();
  const bounded = {
    type: 'object',
    properties: {
      code: { type: 'string', minLength: 3, maxLength: 6 },
      score: { type: 'number', minimum: 0, maximum: 100 },
    },
  };
  assert.equal(validator.validate(bounded, { code: 'MOD', score: 95 }).valid, true);
  assert.equal(validator.validate(bounded, { code: 'X', score: 150 }).valid, false);
  assert.equal(validator.formatValidationErrors().length, 2);
  assert.equal(validator.formatJson('{"a":1}'), '{\n  "a": 1\n}');
  assert.equal(validator.formatJson('{bad'), null);
});
