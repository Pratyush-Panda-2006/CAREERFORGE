function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&')
    .replaceAll('<', '<')
    .replaceAll('>', '>')
    .replaceAll('"', '"')
    .replaceAll("'", ''');
}

export class VirtualMuseum3dSchemaValidator {
  constructor() {
    this.errors = [];
  }

  checkTypes(expected, actual) {
    if (expected === 'array') return Array.isArray(actual);
    if (expected === 'integer') return Number.isInteger(actual);
    if (expected === 'number') return typeof actual === 'number' && !Number.isNaN(actual);
    if (expected === 'object') return actual !== null && typeof actual === 'object' && !Array.isArray(actual);
    if (expected === 'null') return actual === null;
    return typeof actual === expected;
  }

  validateNode(schema, value, path) {
    if (!schema || typeof schema !== 'object') return;

    if (schema.type && !this.checkTypes(schema.type, value)) {
      const actualType = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
      this.errors.push({
        path,
        message: `Expected type "${schema.type}", received "${actualType}".`,
      });
      return;
    }

    if (schema.enum && !schema.enum.includes(value)) {
      this.errors.push({
        path,
        message: `Value "${value}" must be one of [${schema.enum.join(', ')}].`,
      });
    }

    if (typeof value === 'number') {
      if (schema.minimum !== undefined && value < schema.minimum) {
        this.errors.push({ path, message: `Value ${value} is below minimum ${schema.minimum}.` });
      }
      if (schema.maximum !== undefined && value > schema.maximum) {
        this.errors.push({ path, message: `Value ${value} exceeds maximum ${schema.maximum}.` });
      }
    }

    if (typeof value === 'string') {
      if (schema.minLength !== undefined && value.length < schema.minLength) {
        this.errors.push({ path, message: `String length ${value.length} is less than minLength ${schema.minLength}.` });
      }
    }

    if (schema.type === 'object' && this.checkTypes('object', value)) {
      if (Array.isArray(schema.required)) {
        for (const reqKey of schema.required) {
          if (!(reqKey in value)) {
            this.errors.push({
              path: `${path}.${reqKey}`,
              message: `Missing required property "${reqKey}".`,
            });
          }
        }
      }

      if (schema.properties) {
        for (const [key, propSchema] of Object.entries(schema.properties)) {
          if (key in value) {
            this.validateNode(propSchema, value[key], `${path}.${key}`);
          }
        }
      }
    }

    if (schema.type === 'array' && Array.isArray(value)) {
      if (schema.minItems !== undefined && value.length < schema.minItems) {
        this.errors.push({ path, message: `Array has ${value.length} items; minimum is ${schema.minItems}.` });
      }
      if (schema.items) {
        value.forEach((item, idx) => {
          this.validateNode(schema.items, item, `${path}[${idx}]`);
        });
      }
    }
  }

  validate(schema, payload) {
    this.errors = [];
    this.validateNode(schema, payload, '$');
    return {
      valid: this.errors.length === 0,
      errors: this.formatValidationErrors(),
    };
  }

  formatValidationErrors() {
    return this.errors.map((err) => ({
      path: err.path,
      message: err.message,
      formatted: `${err.path}: ${err.message}`,
    }));
  }
}

const SCHEMA_TEMPLATES = {
  artifact: {
    label: '3D Artifact Metadata',
    schema: {
      type: 'object',
      required: ['artifactId', 'title', 'wing', 'polyCount', 'interactive', 'tags'],
      properties: {
        artifactId: { type: 'string', minLength: 3 },
        title: { type: 'string', minLength: 3 },
        wing: { type: 'string', enum: ['Antiquity', 'Renaissance', 'Modern', 'Sculpture'] },
        polyCount: { type: 'integer', minimum: 1000, maximum: 5000000 },
        interactive: { type: 'boolean' },
        tags: {
          type: 'array',
          minItems: 1,
          items: { type: 'string', minLength: 2 },
        },
      },
    },
    sample: {
      artifactId: 'ART-1504-DAV',
      title: 'Marble Bust Study',
      wing: 'Renaissance',
      polyCount: 145000,
      interactive: true,
      tags: ['marble', 'photogrammetry', 'florence'],
    },
  },
  lighting: {
    label: 'Gallery Lighting Rig',
    schema: {
      type: 'object',
      required: ['rigId', 'kelvin', 'intensity', 'shadowCasting'],
      properties: {
        rigId: { type: 'string', minLength: 3 },
        kelvin: { type: 'integer', minimum: 2000, maximum: 6500 },
        intensity: { type: 'number', minimum: 0.1, maximum: 5.0 },
        shadowCasting: { type: 'boolean' },
      },
    },
    sample: {
      rigId: 'LUX-WING-02',
      kelvin: 3200,
      intensity: 1.4,
      shadowCasting: true,
    },
  },
  tour: {
    label: 'Audio Tour Stop',
    schema: {
      type: 'object',
      required: ['stopNumber', 'title', 'durationSec', 'languages'],
      properties: {
        stopNumber: { type: 'integer', minimum: 1, maximum: 50 },
        title: { type: 'string', minLength: 3 },
        durationSec: { type: 'integer', minimum: 15, maximum: 600 },
        languages: {
          type: 'array',
          minItems: 1,
          items: { type: 'string', minLength: 2 },
        },
      },
    },
    sample: {
      stopNumber: 4,
      title: 'Chiaroscuro Technique',
      durationSec: 120,
      languages: ['en', 'fr', 'it'],
    },
  },
};

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const templateSelect = document.getElementById('schema-template');
    const schemaPreview = document.getElementById('schema-preview');
    const payloadInput = document.getElementById('payload-input');
    const badgeEl = document.getElementById('validation-badge');
    const errorListEl = document.getElementById('error-list');
    const injectErrBtn = document.getElementById('inject-error-btn');

    if (!templateSelect || !schemaPreview || !payloadInput || !badgeEl || !errorListEl) return;

    const validator = new VirtualMuseum3dSchemaValidator();

    function loadTemplate() {
      const tpl = SCHEMA_TEMPLATES[templateSelect.value] || SCHEMA_TEMPLATES.artifact;
      schemaPreview.textContent = JSON.stringify(tpl.schema, null, 2);
      payloadInput.value = JSON.stringify(tpl.sample, null, 2);
      runValidation();
    }

    function runValidation() {
      const tpl = SCHEMA_TEMPLATES[templateSelect.value] || SCHEMA_TEMPLATES.artifact;
      try {
        const parsed = JSON.parse(payloadInput.value);
        const result = validator.validate(tpl.schema, parsed);

        if (result.valid) {
          badgeEl.className = 'report-badge is-pass';
          badgeEl.textContent = 'VALID PAYLOAD (0 ERRORS)';
          errorListEl.innerHTML = '<li class="callout-pass">All schema type checks, bounds, and required fields passed.</li>';
        } else {
          badgeEl.className = 'report-badge is-fail';
          badgeEl.textContent = `FAILED (${result.errors.length} ERROR${result.errors.length > 1 ? 'S' : ''})`;
          errorListEl.innerHTML = result.errors
            .map(
              (err) => `
              <li class="callout-error">
                <span class="err-path">${escapeHtml(err.path)}</span>
                <span class="err-msg">${escapeHtml(err.message)}</span>
              </li>`
            )
            .join('');
        }
      } catch (err) {
        badgeEl.className = 'report-badge is-fail';
        badgeEl.textContent = 'SYNTAX ERROR';
        errorListEl.innerHTML = `
          <li class="callout-error">
            <span class="err-path">JSON.parse</span>
            <span class="err-msg">${escapeHtml(err.message)}</span>
          </li>`;
      }
    }

    templateSelect.addEventListener('change', loadTemplate);
    payloadInput.addEventListener('input', runValidation);

    injectErrBtn?.addEventListener('click', () => {
      payloadInput.value = JSON.stringify({ artifactId: 'A1', wing: 'Space', polyCount: 'high', interactive: 'yes', tags: [] }, null, 2);
      runValidation();
    });

    loadTemplate();
  });
}