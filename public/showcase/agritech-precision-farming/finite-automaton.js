function escapeHtml(value) {
    return String(value)
        .replaceAll('&', '&')
        .replaceAll('<', '<')
        .replaceAll('>', '>')
        .replaceAll('"', '"')
        .replaceAll("'", ''');
}

function insertConcatOperators(pattern) {
    let out = '';
    const ops = new Set(['|', '*', '+', '?', ')']);
    for (let i = 0; i < pattern.length; i++) {
        const c1 = pattern[i];
        out += c1;
        if (i + 1 < pattern.length) {
            const c2 = pattern[i + 1];
            if (c1 !== '(' && c1 !== '|' && !ops.has(c2)) {
                out += '\u00b7';
            }
        }
    }
    return out;
}

function toPostfix(pattern) {
    const prec = { '|': 1, '\u00b7': 2, '?': 3, '*': 3, '+': 3 };
    const withConcat = insertConcatOperators(pattern);
    const output = [];
    const stack = [];

    for (const ch of withConcat) {
        if (ch === '(') {
            stack.push(ch);
        } else if (ch === ')') {
            while (stack.length && stack[stack.length - 1] !== '(') {
                output.push(stack.pop());
            }
            if (stack.pop() !== '(') throw new Error('Unmatched closing parenthesis.');
        } else if (prec[ch]) {
            while (stack.length && prec[stack[stack.length - 1]] >= prec[ch]) {
                output.push(stack.pop());
            }
            stack.push(ch);
        } else {
            output.push(ch);
        }
    }

    while (stack.length) {
        const top = stack.pop();
        if (top === '(') throw new Error('Unmatched opening parenthesis.');
        output.push(top);
    }
    return output.join('');
}

export class AgritechPrecisionFarmingAutomatonEngine {
    constructor() {
        this.states = [];
        this.startState = 0;
        this.acceptState = 0;
        this.currentStates = new Set();
        this.pattern = '';
    }

    createState() {
        const id = this.states.length;
        this.states.push({ id, transitions: [], epsilons: [] });
        return id;
    }

    compileRegex(pattern = '') {
        const clean = String(pattern).trim();
        if (!clean) throw new Error('Regex pattern cannot be empty.');

        this.pattern = clean;
        this.states = [];
        const postfix = toPostfix(clean);
        const fragStack = [];

        for (const token of postfix) {
            if (token === '\u00b7') {
                const b = fragStack.pop();
                const a = fragStack.pop();
                if (!a || !b) throw new Error('Invalid concatenation in regex.');
                this.states[a.accept].epsilons.push(b.start);
                fragStack.push({ start: a.start, accept: b.accept });
            } else if (token === '|') {
                const b = fragStack.pop();
                const a = fragStack.pop();
                if (!a || !b) throw new Error('Invalid alternation in regex.');
                const start = this.createState();
                const accept = this.createState();
                this.states[start].epsilons.push(a.start, b.start);
                this.states[a.accept].epsilons.push(accept);
                this.states[b.accept].epsilons.push(accept);
                fragStack.push({ start, accept });
            } else if (token === '*') {
                const a = fragStack.pop();
                if (!a) throw new Error('Invalid Kleene star in regex.');
                const start = this.createState();
                const accept = this.createState();
                this.states[start].epsilons.push(a.start, accept);
                this.states[a.accept].epsilons.push(a.start, accept);
                fragStack.push({ start, accept });
            } else if (token === '+') {
                const a = fragStack.pop();
                if (!a) throw new Error('Invalid + quantifier in regex.');
                const start = this.createState();
                const accept = this.createState();
                this.states[start].epsilons.push(a.start);
                this.states[a.accept].epsilons.push(a.start, accept);
                fragStack.push({ start, accept });
            } else if (token === '?') {
                const a = fragStack.pop();
                if (!a) throw new Error('Invalid ? quantifier in regex.');
                const start = this.createState();
                const accept = this.createState();
                this.states[start].epsilons.push(a.start, accept);
                this.states[a.accept].epsilons.push(accept);
                fragStack.push({ start, accept });
            } else {
                const start = this.createState();
                const accept = this.createState();
                this.states[start].transitions.push({ symbol: token, to: accept });
                fragStack.push({ start, accept });
            }
        }

        if (fragStack.length !== 1) throw new Error('Malformed regular expression.');
        const root = fragStack.pop();
        this.startState = root.start;
        this.acceptState = root.accept;
        this.reset();
        return this.getTransitionTable();
    }

    epsilonClosure(stateIds) {
        const closure = new Set(stateIds);
        const stack = Array.from(stateIds);
        while (stack.length > 0) {
            const id = stack.pop();
            for (const nextId of this.states[id]?.epsilons || []) {
                if (!closure.has(nextId)) {
                    closure.add(nextId);
                    stack.push(nextId);
                }
            }
        }
        return closure;
    }

    reset() {
        this.currentStates = this.epsilonClosure([this.startState]);
        return Array.from(this.currentStates);
    }

    stepChar(char) {
        const next = new Set();
        for (const stateId of this.currentStates) {
            for (const edge of this.states[stateId]?.transitions || []) {
                if (edge.symbol === '.' || edge.symbol === char) {
                    next.add(edge.to);
                }
            }
        }
        this.currentStates = this.epsilonClosure(next);
        return {
            char,
            activeStates: Array.from(this.currentStates).sort((a, b) => a - b),
            accepted: this.currentStates.has(this.acceptState),
            dead: this.currentStates.size === 0,
        };
    }

    simulate(inputString = '') {
        this.reset();
        const trace = [{ step: 0, char: null, activeStates: Array.from(this.currentStates).sort((a, b) => a - b) }];
        for (let i = 0; i < inputString.length; i++) {
            const stepRes = this.stepChar(inputString[i]);
            trace.push({ step: i + 1, char: inputString[i], activeStates: stepRes.activeStates });
        }
        return {
            accepted: this.currentStates.has(this.acceptState),
            finalStates: Array.from(this.currentStates).sort((a, b) => a - b),
            trace,
        };
    }

    getTransitionTable() {
        return this.states.map((st) => ({
            stateId: st.id,
            isStart: st.id === this.startState,
            isAccept: st.id === this.acceptState,
            transitions: [
                ...st.transitions.map((t) => ({ symbol: t.symbol, to: t.to })),
                ...st.epsilons.map((to) => ({ symbol: '\u03b5', to })),
            ],
        }));
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const regexIn = document.getElementById('regex-input');
        const testIn = document.getElementById('test-string');
        const stepBtn = document.getElementById('step-btn');
        const resetBtn = document.getElementById('reset-btn');
        const runBtn = document.getElementById('run-all-btn');
        const diagramEl = document.getElementById('automaton-diagram');
        const bannerEl = document.getElementById('outcome-banner');
        const tableBodyEl = document.getElementById('transition-table-body');
        const stepReadoutEl = document.getElementById('step-readout');

        if (!regexIn || !diagramEl) return;

        const engine = new AgritechPrecisionFarmingAutomatonEngine();
        let cursor = 0;

        function render(outcome = null) {
            const table = engine.getTransitionTable();
            const activeSet = engine.currentStates;

            diagramEl.innerHTML = table
                .map((row) => {
                    const isActive = activeSet.has(row.stateId);
                    const edges = row.transitions
                        .map((e) => `<span class="edge-pill">${escapeHtml(e.symbol)} → q${e.to}</span>`)
                        .join('');
                    return `
            <div class="state-wrapper">
              <div class="state-node ${row.isStart ? 'is-start' : ''} ${row.isAccept ? 'is-accept' : ''} ${isActive ? 'is-active' : ''}">
                q${row.stateId}
              </div>
              <div class="state-edges">${edges || '<span class="edge-none">end</span>'}</div>
            </div>`;
                })
                .join('');

            if (tableBodyEl) {
                tableBodyEl.innerHTML = table
                    .map(
                        (row) => `
            <tr class="${activeSet.has(row.stateId) ? 'is-active-row' : ''}">
              <td>q${row.stateId} ${row.isStart ? '(Start)' : ''} ${row.isAccept ? '(Accept)' : ''}</td>
              <td>${row.transitions.map((t) => `${escapeHtml(t.symbol)} → q${t.to}`).join(', ') || '—'}</td>
            </tr>`
                    )
                    .join('');
            }

            if (stepReadoutEl) {
                stepReadoutEl.textContent = `Cursor: ${cursor} / ${testIn.value.length}`;
            }

            if (bannerEl) {
                if (outcome === null) {
                    bannerEl.className = 'outcome-banner is-idle';
                    bannerEl.textContent = 'Ready — click Step Character or Run Full Match.';
                } else {
                    bannerEl.className = `outcome-banner ${outcome ? 'is-accepted' : 'is-rejected'}`;
                    bannerEl.textContent = outcome ? 'ACCEPTED: Input matches automaton' : 'REJECTED: Input does not match';
                }
            }
        }

        function compileAndReset() {
            try {
                engine.compileRegex(regexIn.value);
                cursor = 0;
                render(null);
            } catch (err) {
                if (bannerEl) {
                    bannerEl.className = 'outcome-banner is-rejected';
                    bannerEl.textContent = `Syntax Error: ${err.message}`;
                }
            }
        }

        regexIn.addEventListener('input', compileAndReset);
        testIn?.addEventListener('input', () => {
            engine.reset();
            cursor = 0;
            render(null);
        });

        stepBtn?.addEventListener('click', () => {
            const str = testIn.value;
            if (cursor >= str.length) {
                render(engine.currentStates.has(engine.acceptState));
                return;
            }
            engine.stepChar(str[cursor]);
            cursor += 1;
            render(cursor >= str.length ? engine.currentStates.has(engine.acceptState) : null);
        });

        resetBtn?.addEventListener('click', () => {
            engine.reset();
            cursor = 0;
            render(null);
        });

        runBtn?.addEventListener('click', () => {
            const res = engine.simulate(testIn.value);
            cursor = testIn.value.length;
            render(res.accepted);
        });

        compileAndReset();
    });
}