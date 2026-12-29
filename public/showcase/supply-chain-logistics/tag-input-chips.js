const DEFAULT_SUGGESTIONS = [
    'cold-chain',
    'hazmat',
    'priority-air',
    'customs-cleared',
    'bonded-warehouse',
    'last-mile',
    'cross-dock',
    'reefer-container',
    'fragile-cargo',
    'port-inspection',
    'insured-freight',
    'temperature-monitored'
];

export class SupplyChainLogisticsTagInput {
    constructor(options = {}) {
        this.maxTags = Number.isInteger(options.maxTags) ? options.maxTags : 8;
        this.suggestions = Array.isArray(options.suggestions)
            ? [...options.suggestions]
            : [...DEFAULT_SUGGESTIONS];
        this.tags = [];

        if (Array.isArray(options.initialTags)) {
            options.initialTags.forEach((tag) => this.addTag(tag));
        }
    }

    addTag(label) {
        if (typeof label !== 'string') {
            return { added: false, reason: 'Tag label must be a string.' };
        }
        const clean = label.trim().replace(/\s+/g, ' ');
        if (!clean) {
            return { added: false, reason: 'Tag label cannot be empty.' };
        }
        if (this.tags.length >= this.maxTags) {
            return { added: false, reason: `Maximum of ${this.maxTags} tags reached.` };
        }
        const exists = this.tags.some((t) => t.toLowerCase() === clean.toLowerCase());
        if (exists) {
            return { added: false, reason: `Tag "${clean}" is already added.` };
        }

        this.tags.push(clean);
        return { added: true, tag: clean, count: this.tags.length };
    }

    removeTag(index) {
        if (!Number.isInteger(index) || index < 0 || index >= this.tags.length) {
            return null;
        }
        const [removed] = this.tags.splice(index, 1);
        return removed;
    }

    filterSuggestions(query = '') {
        const normalized = String(query).trim().toLowerCase();
        const used = new Set(this.tags.map((t) => t.toLowerCase()));
        return this.suggestions.filter((item) => {
            const lower = item.toLowerCase();
            if (used.has(lower)) return false;
            if (!normalized) return true;
            return lower.includes(normalized);
        });
    }

    getTags() {
        return [...this.tags];
    }
}

if (typeof document !== 'undefined') {
    const manager = new SupplyChainLogisticsTagInput({
        maxTags: 8,
        suggestions: DEFAULT_SUGGESTIONS,
        initialTags: ['cold-chain', 'priority-air']
    });

    const chipContainer = document.getElementById('chip-container');
    const textInput = document.getElementById('tag-text-input');
    const dropdown = document.getElementById('autocomplete-dropdown');
    const counterBadge = document.getElementById('tag-counter-badge');
    const feedbackEl = document.getElementById('tag-feedback');
    const serializedEl = document.getElementById('tags-serialized');
    const clearAllBtn = document.getElementById('clear-tags-btn');

    let activeIndex = -1;
    let currentMatches = [];

    const setFeedback = (msg = '', isError = false) => {
        feedbackEl.textContent = msg;
        feedbackEl.className = `feedback-line ${isError ? 'is-error' : ''}`;
    };

    const renderDropdown = () => {
        currentMatches = manager.filterSuggestions(textInput.value);
        dropdown.innerHTML = '';

        if (!currentMatches.length || manager.getTags().length >= manager.maxTags) {
            dropdown.hidden = true;
            activeIndex = -1;
            return;
        }

        if (activeIndex >= currentMatches.length) {
            activeIndex = 0;
        }

        currentMatches.forEach((suggestion, idx) => {
            const li = document.createElement('li');
            li.className = `dropdown-item ${idx === activeIndex ? 'is-active' : ''}`;
            li.setAttribute('role', 'option');
            li.setAttribute('aria-selected', String(idx === activeIndex));
            li.textContent = suggestion;

            li.addEventListener('mousedown', (event) => {
                event.preventDefault();
                commitTag(suggestion);
            });

            li.addEventListener('mouseenter', () => {
                activeIndex = idx;
                dropdown.querySelectorAll('.dropdown-item').forEach((el, i) => {
                    el.classList.toggle('is-active', i === activeIndex);
                    el.setAttribute('aria-selected', String(i === activeIndex));
                });
            });

            dropdown.appendChild(li);
        });

        dropdown.hidden = false;
    };

    const renderChips = () => {
        chipContainer.querySelectorAll('.tag-pill').forEach((el) => el.remove());

        const tags = manager.getTags();
        tags.forEach((tag, idx) => {
            const pill = document.createElement('span');
            pill.className = 'tag-pill';

            const label = document.createElement('span');
            label.textContent = tag;

            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.className = 'tag-remove-btn';
            removeBtn.setAttribute('aria-label', `Remove ${tag}`);
            removeBtn.textContent = '×';
            removeBtn.addEventListener('click', () => {
                manager.removeTag(idx);
                setFeedback('');
                renderChips();
                renderDropdown();
                textInput.focus();
            });

            pill.append(label, removeBtn);
            chipContainer.insertBefore(pill, textInput);
        });

        const atLimit = tags.length >= manager.maxTags;
        counterBadge.textContent = `${tags.length} / ${manager.maxTags} tags`;
        counterBadge.className = `counter-badge ${atLimit ? 'is-full' : ''}`;
        textInput.disabled = atLimit;
        textInput.placeholder = atLimit ? 'Tag limit reached' : 'Add shipment tag...';
        serializedEl.textContent = JSON.stringify(tags, null, 2);
    };

    const commitTag = (value) => {
        const res = manager.addTag(value);
        if (!res.added) {
            setFeedback(res.reason, true);
            return;
        }
        textInput.value = '';
        activeIndex = -1;
        setFeedback('');
        renderChips();
        renderDropdown();
    };

    chipContainer.addEventListener('click', (event) => {
        if (event.target === chipContainer && !textInput.disabled) {
            textInput.focus();
        }
    });

    textInput.addEventListener('focus', () => {
        activeIndex = -1;
        renderDropdown();
    });

    textInput.addEventListener('blur', () => {
        setTimeout(() => {
            dropdown.hidden = true;
        }, 120);
    });

    textInput.addEventListener('input', () => {
        activeIndex = -1;
        setFeedback('');
        renderDropdown();
    });

    textInput.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown' && currentMatches.length) {
            event.preventDefault();
            activeIndex = (activeIndex + 1) % currentMatches.length;
            renderDropdown();
            return;
        }

        if (event.key === 'ArrowUp' && currentMatches.length) {
            event.preventDefault();
            activeIndex = activeIndex <= 0 ? currentMatches.length - 1 : activeIndex - 1;
            renderDropdown();
            return;
        }

        if (event.key === 'Enter' || event.key === ',') {
            event.preventDefault();
            if (activeIndex >= 0 && currentMatches[activeIndex]) {
                commitTag(currentMatches[activeIndex]);
            } else if (textInput.value.trim()) {
                commitTag(textInput.value);
            }
            return;
        }

        if (event.key === 'Backspace' && !textInput.value && manager.getTags().length) {
            manager.removeTag(manager.getTags().length - 1);
            setFeedback('');
            renderChips();
            renderDropdown();
            return;
        }

        if (event.key === 'Escape') {
            dropdown.hidden = true;
            activeIndex = -1;
        }
    });

    clearAllBtn.addEventListener('click', () => {
        while (manager.getTags().length > 0) {
            manager.removeTag(0);
        }
        setFeedback('');
        renderChips();
        renderDropdown();
        if (!textInput.disabled) textInput.focus();
    });

    renderChips();
}