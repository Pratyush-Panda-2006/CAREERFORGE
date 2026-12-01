export class RoboticsAutomataStepWizard {
  constructor(steps = null) {
    this.steps = steps || [
      {
        id: 'step-identity',
        title: 'Identity & Profile',
        fields: {
          name: { label: 'Full Name', required: true, value: '' },
          email: { label: 'Email Address', required: true, value: '', validator: v => /^\S+@\S+\.\S+$/.test(v) }
        }
      },
      {
        id: 'step-configuration',
        title: 'Module Configuration',
        fields: {
          nodeTier: { label: 'Operational Tier', required: true, value: 'standard' },
          concurrency: { label: 'Worker Concurrency', required: true, value: '4' }
        }
      },
      {
        id: 'step-preferences',
        title: 'Telemetry & Notifications',
        fields: {
          telemetry: { label: 'Enable Metrics Telemetry', required: false, value: 'true' },
          alertsChannel: { label: 'Alert Dispatch Route', required: true, value: 'webhook' }
        }
      },
      {
        id: 'step-review',
        title: 'Review & Deployment',
        fields: {}
      }
    ];
    this.currentStep = 0;
    this.formData = {};
  }

  setFieldValue(field, value) {
    const step = this.steps[this.currentStep];
    if (step && step.fields[field]) {
      step.fields[field].value = value;
      this.formData[field] = value;
      return true;
    }
    this.formData[field] = value;
    return false;
  }

  validateCurrentStep() {
    const step = this.steps[this.currentStep];
    if (!step) return { valid: false, errors: ['Invalid step'] };

    const errors = [];
    for (const [key, field] of Object.entries(step.fields)) {
      const val = String(field.value || '').trim();
      if (field.required && !val) {
        errors.push(`${field.label || key} is required`);
      } else if (field.validator && !field.validator(val)) {
        errors.push(`${field.label || key} format is invalid`);
      }
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  nextStep() {
    const validation = this.validateCurrentStep();
    if (!validation.valid) {
      return { success: false, currentStep: this.currentStep, errors: validation.errors };
    }
    if (this.currentStep < this.steps.length - 1) {
      this.currentStep++;
      return { success: true, currentStep: this.currentStep, errors: [] };
    }
    return { success: true, currentStep: this.currentStep, completed: true, errors: [] };
  }

  previousStep() {
    if (this.currentStep > 0) {
      this.currentStep--;
      return { success: true, currentStep: this.currentStep };
    }
    return { success: false, currentStep: this.currentStep };
  }

  setStep(index) {
    if (index >= 0 && index < this.steps.length) {
      this.currentStep = index;
      return true;
    }
    return false;
  }

  getFormData() {
    const data = { ...this.formData };
    for (const step of this.steps) {
      for (const [key, field] of Object.entries(step.fields)) {
        if (field.value !== undefined) {
          data[key] = field.value;
        }
      }
    }
    return data;
  }

  getProgress() {
    return {
      current: this.currentStep + 1,
      total: this.steps.length,
      percentage: Math.round(((this.currentStep + 1) / this.steps.length) * 100)
    };
  }

  isComplete() {
    return this.currentStep === this.steps.length - 1;
  }
}

function mount() {
  const root = document.querySelector('[data-stepper-wizard]');
  if (!root) return;

  const wizard = new RoboticsAutomataStepWizard();
  const stepIndicators = root.querySelectorAll('.step-pill');
  const stepPanels = root.querySelectorAll('.step-panel');
  const prevBtn = root.querySelector('#btn-prev');
  const nextBtn = root.querySelector('#btn-next');
  const errorBox = root.querySelector('#step-error');
  const progressBar = root.querySelector('#stepper-progress-fill');
  const summaryBox = root.querySelector('#review-summary');

  function render() {
    const progress = wizard.getProgress();
    if (progressBar) progressBar.style.width = `${progress.percentage}%`;

    stepIndicators.forEach((pill, idx) => {
      pill.classList.remove('active', 'completed');
      if (idx === wizard.currentStep) pill.classList.add('active');
      else if (idx < wizard.currentStep) pill.classList.add('completed');
    });

    stepPanels.forEach((panel, idx) => {
      panel.classList.toggle('hidden', idx !== wizard.currentStep);
    });

    if (prevBtn) prevBtn.disabled = wizard.currentStep === 0;
    if (nextBtn) {
      nextBtn.textContent = wizard.isComplete() ? 'Submit & Deploy' : 'Next Step →';
    }

    if (errorBox) {
      errorBox.textContent = '';
      errorBox.classList.add('hidden');
    }

    if (wizard.isComplete() && summaryBox) {
      const data = wizard.getFormData();
      summaryBox.innerHTML = Object.entries(data)
        .map(([k, v]) => `<div class="summary-row"><strong>${k}:</strong> <span>${v}</span></div>`)
        .join('');
    }
  }

  root.addEventListener('input', (e) => {
    if (e.target && e.target.dataset.field) {
      wizard.setFieldValue(e.target.dataset.field, e.target.value);
    }
  });

  if (nextBtn) {
    nextBtn.addEventListener('click', () => {
      const res = wizard.nextStep();
      if (!res.success && errorBox) {
        errorBox.textContent = res.errors.join('; ');
        errorBox.classList.remove('hidden');
      } else {
        render();
      }
    });
  }

  if (prevBtn) {
    prevBtn.addEventListener('click', () => {
      wizard.previousStep();
      render();
    });
  }

  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
}
