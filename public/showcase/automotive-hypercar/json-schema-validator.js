const typeOf = (value) => {
  if (value === null) return 'null';
  return Array.isArray(value) ? 'array' : typeof value;
};

// JSON values compare by content, and object keys may be in any order.
const sameJson = (a, b) => {
  if (a === b) return true;
  if (typeOf(a) !== typeOf(b) || typeof a !== 'object' || a === null) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && sameJson(a[key], b[key]));
};

export class AutomotiveHypercarSchemaValidator {
  constructor() {
    this.errors = [];
  }

  // `expected` is a type name or a list of them.
  checkTypes(expected, actual) {
    const found = typeOf(actual);
    return [expected].flat().some((type) => (type === 'integer' ? Number.isInteger(actual) : type === found));
  }

  validate(schema, payload) {
    this.errors = [];
    this.walk(schema, payload, '$');
    return { valid: this.errors.length === 0, errors: [...this.errors] };
  }

  walk(schema, value, path) {
    const fail = (message) => this.errors.push({ path, message });
    if (typeOf(schema) !== 'object') {
      fail('schema must be an object');
      return;
    }
    if (schema.type !== undefined && !this.checkTypes(schema.type, value)) {
      fail(`expected ${[schema.type].flat().join(' or ')}, got ${typeOf(value)}`);
      return;
    }
    if (Array.isArray(schema.enum) && !schema.enum.some((option) => sameJson(option, value))) {
      fail(`must be one of ${schema.enum.map((option) => JSON.stringify(option)).join(', ')}`);
    }
    if (typeof value === 'string') {
      if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
        fail(`string length ${value.length} is below minLength ${schema.minLength}`);
      }
      if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
        fail(`string length ${value.length} exceeds maxLength ${schema.maxLength}`);
      }
    }
    if (typeof value === 'number') {
      if (typeof schema.minimum === 'number' && value < schema.minimum) {
        fail(`value ${value} is below minimum ${schema.minimum}`);
      }
      if (typeof schema.maximum === 'number' && value > schema.maximum) {
        fail(`value ${value} exceeds maximum ${schema.maximum}`);
      }
    }
    if (typeOf(value) === 'object') {
      const properties = schema.properties ?? {};
      for (const key of Array.isArray(schema.required) ? schema.required : []) {
        if (!Object.hasOwn(value, key)) fail(`missing required property "${key}"`);
      }
      for (const [key, child] of Object.entries(value)) {
        if (Object.hasOwn(properties, key)) this.walk(properties[key], child, `${path}.${key}`);
        else if (schema.additionalProperties === false) fail(`unexpected property "${key}"`);
      }
    }
    if (Array.isArray(value) && schema.items !== undefined) {
      value.forEach((item, i) => this.walk(schema.items, item, `${path}[${i}]`));
    }
  }

  formatValidationErrors() {
    return this.errors.map((error) => `${error.path}: ${error.message}`);
  }

  // Returns the parsed value, or a message that includes the line number when the browser gives one.
  parseJson(text, label = 'JSON') {
    try {
      return { value: JSON.parse(text) };
    } catch (error) {
      const line = /line (\d+)/.exec(error.message)?.[1];
      const position = /position (\d+)/.exec(error.message)?.[1];
      const found = line ?? (position === undefined ? undefined : text.slice(0, Number(position)).split('\n').length);
      return { error: `${label} syntax error${found ? ` on line ${found}` : ''}: ${error.message}` };
    }
  }

  /** Pretty-prints valid JSON strings; returns null when the input is malformed. */
  formatJson(text, spaces = 2) {
    const parsed = this.parseJson(text);
    if (parsed.error) return null;
    return JSON.stringify(parsed.value, null, spaces);
  }
}

if (typeof document !== 'undefined') {
  const TEMPLATES = {
    'Build configuration': {
      schema: { type: 'object', required: ['paint', 'wheels', 'batteryKwh'], additionalProperties: false, properties: { paint: { type: 'string', minLength: 2 }, wheels: { enum: ['aero', 'forged', 'carbon'] }, batteryKwh: { type: 'number', minimum: 60, maximum: 200 }, options: { type: 'array', items: { type: 'string' } } } },
      payload: { paint: 'Ion Silver', wheels: 'chrome', batteryKwh: 120 },
    },
    'Telemetry frame': {
      schema: { type: 'object', required: ['lap', 'cellTemps'], properties: { lap: { type: 'integer', minimum: 1 }, cellTemps: { type: 'array', items: { type: 'integer', maximum: 85 } } } },
      payload: { lap: 12, cellTemps: [38, 41, 'n/a'] },
    },
    'Active aero profile': {
      schema: { type: 'object', required: ['mode', 'wingAngleDeg'], additionalProperties: false, properties: { mode: { enum: ['track', 'cruise', 'drag-reduce'] }, wingAngleDeg: { type: 'number', minimum: 0, maximum: 24 } } },
      payload: { mode: 'track', wingAngleDeg: 18 },
    },
  };
  const $ = (id) => document.getElementById(id);
  const validator = new AutomotiveHypercarSchemaValidator();

  const check = () => {
    const schema = validator.parseJson($('schema').value, 'Schema');
    const payload = validator.parseJson($('payload').value, 'Payload');
    let problems = [schema.error, payload.error].filter(Boolean);
    if (!problems.length) {
      validator.validate(schema.value, payload.value);
      problems = validator.formatValidationErrors();
    }
    $('badge').className = problems.length ? 'fail' : 'pass';
    $('badge').textContent = problems.length ? `Fail: ${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}` : 'Pass';
    $('errors').replaceChildren(...problems.map((message) => {
      const item = document.createElement('li');
      item.textContent = message;
      return item;
    }));
  };

  const load = (name) => {
    $('schema').value = JSON.stringify(TEMPLATES[name].schema, null, 2);
    $('payload').value = JSON.stringify(TEMPLATES[name].payload, null, 2);
    check();
  };

  $('template').replaceChildren(...Object.keys(TEMPLATES).map((name) => new Option(name)));
  $('template').addEventListener('change', (event) => load(event.target.value));
  $('schema').addEventListener('input', check);
  $('payload').addEventListener('input', check);
  $('format-json')?.addEventListener('click', () => {
    const formattedSchema = validator.formatJson($('schema').value);
    const formattedPayload = validator.formatJson($('payload').value);
    if (formattedSchema !== null) $('schema').value = formattedSchema;
    if (formattedPayload !== null) $('payload').value = formattedPayload;
    check();
  });
  load($('template').value);
}
