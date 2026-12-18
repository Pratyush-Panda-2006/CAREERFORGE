function escapeHtml(value) {
    return String(value)
        .replaceAll('&', '&')
        .replaceAll('<', '<')
        .replaceAll('>', '>')
        .replaceAll('"', '"')
        .replaceAll("'", ''');
}

export class FitnessCrossfitProSchemaValidator {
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
    wod: {
        label: 'WOD Session Log',
        schema: {
            type: 'object',
            required: ['workoutId', 'athlete', 'rounds', 'rx', 'movements'],
            properties: {
                workoutId: { type: 'string', minLength: 3 },
                athlete: { type: 'string', minLength: 2 },
                rounds: { type: 'integer', minimum: 1, maximum: 50 },
                rx: { type: 'boolean' },
                movements: {
                    type: 'array',
                    minItems: 1,
                    items: { type: 'string', minLength: 2 },
                },
            },
        },
        sample: {
            workoutId: 'WOD-2026-AMRAP',
            athlete: 'Maya Lin',
            rounds: 7,
            rx: true,
            movements: ['Thrusters', 'Box Jumps', 'Chest-to-Bar'],
        },
    },
    pr: {
        label: 'Athlete PR Record',
        schema: {
            type: 'object',
            required: ['lift', 'weightKg', 'unit', 'verified'],
            properties: {
                lift: { type: 'string', enum: ['Snatch', 'Clean & Jerk', 'Back Squat', 'Deadlift'] },
                weightKg: { type: 'number', minimum: 20, maximum: 400 },
                unit: { type: 'string', enum: ['kg', 'lb'] },
                verified: { type: 'boolean' },
            },
        },
        sample: {
            lift: 'Clean & Jerk',
            weightKg: 112.5,
            unit: 'kg',
            verified: true,
        },
    },
    membership: {
        label: 'Box Membership Tier',
        schema: {
            type: 'object',
            required: ['memberId', 'tier', 'monthlySessions', 'active'],
            properties: {
                memberId: { type: 'string', minLength: 4 },
                tier: { type: 'string', enum: ['Drop-In', 'Unlimited', 'Competitor'] },
                monthlySessions: { type: 'integer', minimum: 1, maximum: 60 },
                active: { type: 'boolean' },
            },
        },
        sample: {
            memberId: 'CFP-9042',
            tier: 'Competitor',
            monthlySessions: 24,
            active: true,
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

        const validator = new FitnessCrossfitProSchemaValidator();

        function loadTemplate() {
            const tpl = SCHEMA_TEMPLATES[templateSelect.value] || SCHEMA_TEMPLATES.wod;
            schemaPreview.textContent = JSON.stringify(tpl.schema, null, 2);
            payloadInput.value = JSON.stringify(tpl.sample, null, 2);
            runValidation();
        }

        function runValidation() {
            const tpl = SCHEMA_TEMPLATES[templateSelect.value] || SCHEMA_TEMPLATES.wod;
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
            payloadInput.value = JSON.stringify({ workoutId: 'W1', rounds: 'seven', rx: 'yes', movements: [] }, null, 2);
            runValidation();
        });

        loadTemplate();
    });
}