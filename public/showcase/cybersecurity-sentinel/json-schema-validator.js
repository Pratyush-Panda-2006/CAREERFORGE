/* json-schema-validator.js */
class CybersecuritySentinelSchemaValidator {
  constructor() {
    // Define sample schemas (in a real app these would be fetched)
    this.schemas = {
      'cybersecurity-schema.json': {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          riskLevel: { type: 'string', enum: ['low', 'medium', 'high'] },
          mitreTechniques: { type: 'array', items: { type: 'string' } },
          isActive: { type: 'boolean' }
        },
        required: ['id', 'name', 'riskLevel', 'mitreTechniques', 'isActive']
      },
      'network-security.json': {
        type: 'object',
        properties: {
          ipAddress: { type: 'string', format: 'ipv4' },
          port: { type: 'integer', minimum: 1, maximum: 65535 },
          protocol: { type: 'string', enum: ['tcp', 'udp', 'icmp'] },
          status: { type: 'string', enum: ['open', 'closed', 'filtered'] },
          timestamp: { type: 'string', format: 'date-time' }
        },
        required: ['ipAddress', 'port', 'protocol', 'status', 'timestamp']
      },
      'user-auth.json': {
        type: 'object',
        properties: {
          username: { type: 'string', minLength: 3 },
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8 },
          roles: { type: 'array', items: { type: 'string' } },
          locked: { type: 'boolean' }
        },
        required: ['username', 'email', 'password', 'roles', 'locked']
      }
    };
  }

  // Check if a value matches the expected type descriptor
  checkTypes(expected, actual) {
    if (expected === 'string') {
      return typeof actual === 'string';
    } else if (expected === 'integer') {
      return typeof actual === 'number' && Number.isInteger(actual);
    } else if (expected === 'number') {
      return typeof actual === 'number';
    } else if (expected === 'boolean') {
      return typeof actual === 'boolean';
    } else if (expected === 'array') {
      return Array.isArray(actual);
    } else if (expected === 'object') {
      return actual !== null && typeof actual === 'object' && !Array.isArray(actual);
    } else {
      return false; // unknown type
    }
  }

  // Validate a payload against a schema
  validate(schema, payload) {
    const errors = [];

    // Ensure payload is an object
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      errors.push('Payload must be a JSON object.');
      return errors;
    }

    // Iterate over required fields
    for (const field of schema.required) {
      if (!(field in payload)) {
        errors.push(`Missing required field: ${field}`);
        continue; // skip further checks for this field
      }

      const expectedType = this._getExpectedType(schema, field);
      const actualValue = payload[field];
      const actualType = typeof actualValue;

      // Type check
      if (!this.checkTypes(expectedType, actualValue)) {
        errors.push(`Field '${field}' should be ${expectedType} but got ${actualType}.`);
        continue;
      }

      // Enum check (if defined)
      if (schema.properties[field] && schema.properties[field].enum) {
        const allowed = schema.properties[field].enum;
        if (!allowed.includes(actualValue)) {
          errors.push(`Field '${field}' must be one of ${allowed.join(', ')} but got ${actualValue}.`);
        }
      }

      // Recursively validate nested objects
      if (expectedType === 'object' && schema.properties[field]) {
        const nestedSchema = schema.properties[field];
        const nestedErrors = this.validate(nestedSchema, actualValue);
        errors.push(...nestedErrors);
      }
    }

    return errors;
  }

  // Helper to get the expected type descriptor for a field
  _getExpectedType(schema, field) {
    const prop = schema.properties[field];
    if (!prop) return 'any'; // fallback

    if (prop.type) return prop.type;

    // fallback for objects with additional type hints (e.g., enum)
    if (prop.enum) return 'string';
    if (prop.items && prop.items.type) return prop.items.type;

    return 'any';
  }

  // Format validation errors into a readable string
  formatValidationErrors(errors) {
    if (errors.length === 0) return '';
    return errors.join('\n');
  }
}

// UI event handling
document.addEventListener('DOMContentLoaded', () => {
  const validateBtn = document.getElementById('validate-btn');
  const jsonPayload = document.getElementById('json-payload');
  const validationBadge = document.getElementById('validation-badge');
  const schemaSelect = document.getElementById('schema-select');

  const validator = new CybersecuritySentinelSchemaValidator();

  // Sample payloads for demonstration (in a real app these would be user-provided)
  const samplePayloads = {
    'cybersecurity-schema.json': {
      id: "C001",
      name: "Ransomware Campaign",
      riskLevel: "high",
      mitreTechniques: ["T1486", "T1078"],
      isActive: true
    },
    'network-security.json': {
      ipAddress: "192.168.1.100",
      port: 443,
      protocol: "tcp",
      status: "open",
      timestamp: "2026-01-01T12:00:00Z"
    },
    'user-auth.json': {
      username: "alice",
      email: "alice@example.com",
      password: "securePass123!",
      roles: ["admin", "user"],
      locked: false
    }
  };

  validateBtn.addEventListener('click', () => {
    const selectedSchemaKey = schemaSelect.value;
    const schema = this.schemas[selectedSchemaKey];
    if (!schema) {
      validationBadge.textContent = 'Schema not found';
      validationBadge.classList.remove('pass', 'fail');
      return;
    }

    let payload;
    try {
      payload = JSON.parse(jsonPayload.value);
    } catch (e) {
      validationBadge.textContent = 'Invalid JSON';
      validationBadge.classList.remove('pass', 'fail');
      return;
    }

    const errors = validator.validate(schema, payload);
    const errorString = validator.formatValidationErrors(errors);

    if (errors.length === 0) {
      validationBadge.textContent = 'Valid';
      validationBadge.classList.remove('fail');
      validationBadge.classList.add('pass');
    } else {
      validationBadge.textContent = 'Invalid';
      validationBadge.classList.remove('pass');
      validationBadge.classList.add('fail');
      // Optionally, you could display errors somewhere; for now just badge.
    }
  });
});