const SCHEMA_TEMPLATES = {
  stageSchedule: {
    label: 'Stage Performance Slot',
    schema: {
      type: 'object',
      required: ['artist', 'stage', 'setLengthMin', 'headliner'],
      properties: {
        artist: { type: 'string' },
        stage: { type: 'string' },
        setLengthMin: { type: 'integer', minimum: 15, maximum: 180 },
        headliner: { type: 'boolean' },
        genres: {
          type: 'array',
          items: { type: 'string' }
        }
      }
    },
    samplePayload: {
      artist: 'Neon Pulse',
      stage: 'Main Horizon',
      setLengthMin: 75,
      headliner: true,
      genres: ['Synthwave', 'Indie Electronic']
    }
  },
  ticketPass: {
    label: 'Festival Wristband Pass',
    schema: {
      type: 'object',
      required: ['passId', 'tier', 'priceUsd', 'vipAccess'],
      properties: {
        passId: { type: 'string' },
        tier: { type: 'string' },
        priceUsd: { type: 'number', minimum: 0 },
        vipAccess: { type: 'boolean' },
        allowedDays: {
          type: 'array',
          items: { type: 'integer', minimum: 1, maximum: 3 }
        }
      }
    },
    samplePayload: {
      passId: 'FEST-2026-8841',
      tier: 'Weekend VIP',
      priceUsd: 249.5,
      vipAccess: true,
      allowedDays: [1, 2, 3]
    }
  },
  vendorBooth: {
    label: 'Food & Merch Vendor',
    schema: {
      type: 'object',
      required: ['vendorName', 'boothNumber', 'powerDrawKw', 'certified'],
      properties: {
        vendorName: { type: 'string' },
        boothNumber: { type: 'string' },
        powerDrawKw: { type: 'number', minimum: 0, maximum: 50 },
        certified: { type: 'boolean' }
      }
    },
    samplePayload: {
      vendorName: 'Sunset Tacos',
      boothNumber: 'B-14',
      powerDrawKw: 4.5,
      certified: true
    }
  }
};

export class FestivalHubSchemaValidator {
  constructor() {
    this.errors = [];
  }

  getActualType(value) {
    if (value === null) return 'null';
    if (Array.isArray(value)) return 'array';
    if (typeof value === 'number') {
      return Number.isInteger(value) ? 'integer' : 'number';
    }
    return typeof value;
  }

  checkTypes(expected, actual) {
    const actualType = this.getActualType(actual);
    if (Array.isArray(expected)) {
      return expected.some((type) => this.checkTypes(type, actual));
    }
    if (expected === 'number') {
      return actualType === 'number' || actualType === 'integer';
    }
    return actualType === expected;
  }

  validateNode(schema, value, path) {
    if (!schema || typeof schema !== 'object') {
      return;
    }

    if (schema.type && !this.checkTypes(schema.type, value)) {
      const actualType = this.getActualType(value);
      this.errors.push({
        path,
        message: `Expected type "${schema.type}", received "${actualType}".`
      });
      return;
    }

    if (typeof value === 'number') {
      if (typeof schema.minimum === 'number' && value < schema.minimum) {
        this.errors.push({
          path,
          message: `Value ${value} is below minimum ${schema.minimum}.`
        });
      }
      if (typeof schema.maximum === 'number' && value > schema.maximum) {
        this.errors.push({
          path,
          message: `Value ${value} exceeds maximum ${schema.maximum}.`
        });
      }
    }

    if (schema.type === 'object' && value && typeof value === 'object' && !Array.isArray(value)) {
      if (Array.isArray(schema.required)) {
        schema.required.forEach((key) => {
          if (!Object.prototype.hasOwnProperty.call(value, key)) {
            this.errors.push({
              path: `${path}.${key}`,
              message: `Missing required property "${key}".`
            });
          }
        });
      }

      if (schema.properties && typeof schema.properties === 'object') {
        Object.entries(schema.properties).forEach(([key, subSchema]) => {
          if (Object.prototype.hasOwnProperty.call(value, key)) {
            this.validateNode(subSchema, value[key], `${path}.${key}`);
          }
        });
      }
    }

    if (schema.type === 'array' && Array.isArray(value) && schema.items) {
      value.forEach((item, index) => {
        this.validateNode(schema.items, item, `${path}[${index}]`);
      });
    }
  }

  validate(schema, payload) {
    this.errors = [];
    this.validateNode(schema, payload, '$');
    return {
      valid: this.errors.length === 0,
      errors: [...this.errors]
    };
  }

  formatValidationErrors() {
    if (!this.errors.length) {
      return [];
    }
    return this.errors.map((err) => `${err.path}: ${err.message}`);
  }
}

if (typeof document !== 'undefined') {
  const validator = new FestivalHubSchemaValidator();

  const templateSelect = document.getElementById('schema-template-select');
  const schemaPreview = document.getElementById('schema-preview');
  const payloadInput = document.getElementById('payload-input');
  const reportBadge = document.getElementById('validation-badge');
  const errorList = document.getElementById('error-list');
  const errorSummary = document.getElementById('error-summary');
  const formatBtn = document.getElementById('format-json-btn');
  const breakBtn = document.getElementById('break-sample-btn');
  const validateBtn = document.getElementById('validate-btn');

  Object.entries(SCHEMA_TEMPLATES).forEach(([key, tpl]) => {
    const option = document.createElement('option');
    option.value = key;
    option.textContent = tpl.label;
    templateSelect.appendChild(option);
  });

  const getActiveTemplate = () => SCHEMA_TEMPLATES[templateSelect.value] || SCHEMA_TEMPLATES.stageSchedule;

  const findLineForPath = (rawText, path) => {
    const match = path.match(/\.([A-Za-z0-9_]+)$/);
    if (!match) return null;
    const keyToken = `"${match[1]}"`;
    const lines = rawText.split('\n');
    const idx = lines.findIndex((line) => line.includes(keyToken));
    return idx >= 0 ? idx + 1 : null;
  };

  const renderCallouts = (formattedErrors, rawText, isSyntaxError = false) => {
    errorList.innerHTML = '';

    if (!formattedErrors.length) {
      errorSummary.textContent = 'Payload matches every required field, type, and constraint.';
      const okItem = document.createElement('li');
      okItem.className = 'callout-item is-pass';
      okItem.textContent = 'No schema violations detected.';
      errorList.appendChild(okItem);
      return;
    }

    errorSummary.textContent = `${formattedErrors.length} validation issue(s) detected.`;

    formattedErrors.forEach((msg, index) => {
      const li = document.createElement('li');
      li.className = 'callout-item is-fail';

      if (!isSyntaxError && validator.errors[index]) {
        const line = findLineForPath(rawText, validator.errors[index].path);
        if (line !== null) {
          const lineTag = document.createElement('span');
          lineTag.className = 'error-line-tag';
          lineTag.textContent = `Line ${line}`;
          li.appendChild(lineTag);
        }
      }

      const text = document.createElement('span');
      text.textContent = msg;
      li.appendChild(text);
      errorList.appendChild(li);
    });
  };

  const runValidation = () => {
    const tpl = getActiveTemplate();
    const rawText = payloadInput.value;

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (err) {
      reportBadge.textContent = 'INVALID JSON';
      reportBadge.className = 'validation-badge is-fail';
      renderCallouts([`Syntax error: ${err.message}`], rawText, true);
      return;
    }

    const result = validator.validate(tpl.schema, parsed);
    if (result.valid) {
      reportBadge.textContent = 'VALID';
      reportBadge.className = 'validation-badge is-pass';
      renderCallouts([], rawText);
    } else {
      reportBadge.textContent = `FAIL (${result.errors.length})`;
      reportBadge.className = 'validation-badge is-fail';
      renderCallouts(validator.formatValidationErrors(), rawText);
    }
  };

  const loadTemplate = () => {
    const tpl = getActiveTemplate();
    schemaPreview.textContent = JSON.stringify(tpl.schema, null, 2);
    payloadInput.value = JSON.stringify(tpl.samplePayload, null, 2);
    runValidation();
  };

  templateSelect.addEventListener('change', loadTemplate);
  payloadInput.addEventListener('input', runValidation);
  validateBtn.addEventListener('click', runValidation);

  formatBtn.addEventListener('click', () => {
    try {
      const parsed = JSON.parse(payloadInput.value);
      payloadInput.value = JSON.stringify(parsed, null, 2);
      runValidation();
    } catch {
      runValidation();
    }
  });

  breakBtn.addEventListener('click', () => {
    const tpl = getActiveTemplate();
    const broken = { ...tpl.samplePayload };
    if (templateSelect.value === 'stageSchedule') {
      broken.setLengthMin = '75';
      delete broken.stage;
    } else if (templateSelect.value === 'ticketPass') {
      broken.priceUsd = -10;
      broken.vipAccess = 'yes';
    } else {
      broken.powerDrawKw = '4.5';
      delete broken.boothNumber;
    }
    payloadInput.value = JSON.stringify(broken, null, 2);
    runValidation();
  });

  loadTemplate();
}