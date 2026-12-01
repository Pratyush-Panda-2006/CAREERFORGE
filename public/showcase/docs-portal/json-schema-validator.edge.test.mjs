import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DocsPortalSchemaValidator } from './json-schema-validator.js';

test('Issue #3571 - validates nested documentation endpoint schema and enum content', () => {
  const validator = new DocsPortalSchemaValidator();
  const schema = {
    type: 'object',
    required: ['endpoint', 'method', 'responses'],
    additionalProperties: false,
    properties: {
      endpoint: { type: 'string' },
      method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE'] },
      responses: {
        type: 'array',
        items: {
          type: 'object',
          required: ['status', 'description'],
          properties: {
            status: { type: 'integer' },
            description: { type: 'string' }
          }
        }
      }
    }
  };

  const valid = {
    endpoint: '/api/v2/search',
    method: 'GET',
    responses: [{ status: 200, description: 'OK' }]
  };
  assert.equal(validator.validate(schema, valid).valid, true);

  const invalid = {
    endpoint: '/api/v2/search',
    method: 'PATCH',
    responses: [{ status: '200' }],
    undocumented: true
  };
  const res = validator.validate(schema, invalid);
  assert.equal(res.valid, false);
  assert.ok(validator.formatValidationErrors().length >= 3);
});
