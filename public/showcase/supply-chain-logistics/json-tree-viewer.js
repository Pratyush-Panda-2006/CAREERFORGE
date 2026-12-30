const DEFAULT_PAYLOAD = {
    shipmentId: 'SHP-2026-90412',
    carrier: 'Meridian Freight Lines',
    priority: true,
    customsHold: null,
    totalWeightKg: 1428.5,
    route: {
        origin: 'Mumbai Port (INBOM)',
        destination: 'Rotterdam (NLRTM)',
        etaDays: 14,
        checkpoints: [
            { hub: 'Suez Transit', status: 'scheduled', tempC: 24.2 },
            { hub: 'Gibraltar Gate', status: 'pending', tempC: 19.6 }
        ]
    },
    containers: ['MSCU-442910', 'MSCU-881203']
};

export class SupplyChainLogisticsJsonTree {
    constructor(container = null) {
        this.container = container;
        this.data = null;
        this.collapsedPaths = new Set();
        this.searchQuery = '';
    }

    getJsonPath(node) {
        if (typeof node === 'string') {
            return node;
        }
        if (!node || typeof node !== 'object') {
            return '$';
        }
        if (typeof node.dataset?.path === 'string') {
            return node.dataset.path;
        }
        if (typeof node.path === 'string') {
            return node.path;
        }
        const segments = [];
        let current = node;
        while (current && current.key !== undefined) {
            segments.unshift(current.key);
            current = current.parent;
        }
        if (!segments.length) {
            return '$';
        }
        return segments.reduce((acc, seg) => (
            typeof seg === 'number' ? `${acc}[${seg}]` : `${acc}.${seg}`
        ), '$');
    }

    toggleNode(path) {
        const key = this.getJsonPath(path);
        if (this.collapsedPaths.has(key)) {
            this.collapsedPaths.delete(key);
        } else {
            this.collapsedPaths.add(key);
        }
        if (this.container && this.data !== null) {
            this.renderTree();
        }
        return !this.collapsedPaths.has(key);
    }

    expandAll() {
        this.collapsedPaths.clear();
        if (this.container && this.data !== null) {
            this.renderTree();
        }
    }

    collapseAll(value = this.data, path = '$') {
        if (value !== null && typeof value === 'object') {
            if (path !== '$') {
                this.collapsedPaths.add(path);
            }
            if (Array.isArray(value)) {
                value.forEach((item, idx) => this.collapseAll(item, `${path}[${idx}]`));
            } else {
                Object.entries(value).forEach(([k, v]) => this.collapseAll(v, `${path}.${k}`));
            }
        }
        if (path === '$' && this.container && this.data !== null) {
            this.renderTree();
        }
    }

    matchesFilter(keyLabel, value, query) {
        if (!query) {
            return true;
        }
        const lowerKey = String(keyLabel).toLowerCase();
        if (lowerKey.includes(query)) {
            return true;
        }
        if (value === null) {
            return 'null'.includes(query);
        }
        if (typeof value !== 'object') {
            return String(value).toLowerCase().includes(query);
        }
        if (Array.isArray(value)) {
            return value.some((item, idx) => this.matchesFilter(`[${idx}]`, item, query));
        }
        return Object.entries(value).some(([k, v]) => this.matchesFilter(k, v, query));
    }

    filterKeys(query = '') {
        this.searchQuery = String(query).trim().toLowerCase();
        if (this.container && this.data !== null) {
            this.renderTree();
        }

        if (this.data === null || typeof this.data !== 'object') {
            return [];
        }

        const matchedPaths = [];
        const walk = (value, keyLabel, path) => {
            if (keyLabel !== null && String(keyLabel).toLowerCase().includes(this.searchQuery)) {
                matchedPaths.push(path);
            }
            if (value && typeof value === 'object') {
                if (Array.isArray(value)) {
                    value.forEach((item, idx) => walk(item, `[${idx}]`, `${path}[${idx}]`));
                } else {
                    Object.entries(value).forEach(([k, v]) => walk(v, k, `${path}.${k}`));
                }
            }
        };

        if (this.searchQuery) {
            walk(this.data, null, '$');
        }
        return matchedPaths;
    }

    parseAndRender(jsonStr) {
        const parsed = JSON.parse(jsonStr);
        this.data = parsed;
        if (this.container) {
            this.renderTree();
        }
        return parsed;
    }

    createPathPill(path) {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'copy-path-pill';
        pill.dataset.path = path;
        pill.textContent = path;
        pill.title = `Copy path ${path}`;
        pill.addEventListener('click', async (event) => {
            event.stopPropagation();
            try {
                await navigator.clipboard.writeText(path);
                pill.textContent = 'Copied!';
                setTimeout(() => { pill.textContent = path; }, 1100);
            } catch {
                pill.textContent = path;
            }
        });
        return pill;
    }

    buildPrimitiveElement(value) {
        const span = document.createElement('span');
        if (value === null) {
            span.className = 'val-null';
            span.textContent = 'null';
        } else if (typeof value === 'string') {
            span.className = 'val-string';
            span.textContent = `"${value}"`;
        } else if (typeof value === 'number') {
            span.className = 'val-number';
            span.textContent = String(value);
        } else if (typeof value === 'boolean') {
            span.className = 'val-boolean';
            span.textContent = String(value);
        } else {
            span.textContent = String(value);
        }
        return span;
    }

    buildNode(keyLabel, value, path, isRoot = false) {
        const isObject = value !== null && typeof value === 'object';
        const isArray = Array.isArray(value);
        const li = document.createElement('li');
        li.className = 'tree-item';
        li.dataset.path = path;

        if (!isObject) {
            const row = document.createElement('div');
            row.className = 'tree-row is-leaf';

            if (keyLabel !== null) {
                const keyEl = document.createElement('span');
                keyEl.className = 'tree-key';
                keyEl.textContent = `"${keyLabel}":`;
                row.appendChild(keyEl);
            }

            row.appendChild(this.buildPrimitiveElement(value));
            row.appendChild(this.createPathPill(path));
            li.appendChild(row);
            return li;
        }

        const entries = isArray
            ? value.map((item, idx) => [idx, item, `${path}[${idx}]`])
            : Object.entries(value).map(([k, v]) => [k, v, `${path}.${k}`]);

        const visibleEntries = entries.filter(([k, v]) => this.matchesFilter(k, v, this.searchQuery));
        const isCollapsed = !this.searchQuery && this.collapsedPaths.has(path);

        const row = document.createElement('div');
        row.className = 'tree-row is-branch';

        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'toggle-btn';
        toggleBtn.setAttribute('aria-expanded', String(!isCollapsed));
        toggleBtn.textContent = isCollapsed ? '▸' : '▾';
        toggleBtn.addEventListener('click', () => this.toggleNode(path));
        row.appendChild(toggleBtn);

        if (!isRoot && keyLabel !== null) {
            const keyEl = document.createElement('span');
            keyEl.className = 'tree-key';
            keyEl.textContent = `"${keyLabel}":`;
            row.appendChild(keyEl);
        }

        const meta = document.createElement('span');
        meta.className = 'branch-meta';
        meta.textContent = isArray ? `Array[${entries.length}]` : `Object{${entries.length}}`;
        row.appendChild(meta);

        row.appendChild(this.createPathPill(path));
        li.appendChild(row);

        if (!isCollapsed && visibleEntries.length) {
            const childrenUl = document.createElement('ul');
            childrenUl.className = 'tree-children';
            visibleEntries.forEach(([k, v, childPath]) => {
                childrenUl.appendChild(this.buildNode(isArray ? k : k, v, childPath));
            });
            li.appendChild(childrenUl);
        }

        return li;
    }

    renderTree() {
        if (!this.container) return;
        this.container.innerHTML = '';

        const rootUl = document.createElement('ul');
        rootUl.className = 'tree-root';

        if (this.searchQuery && !this.matchesFilter('$', this.data, this.searchQuery)) {
            const empty = document.createElement('li');
            empty.className = 'tree-empty';
            empty.textContent = `No keys or values matched "${this.searchQuery}".`;
            rootUl.appendChild(empty);
        } else {
            rootUl.appendChild(this.buildNode(null, this.data, '$', true));
        }

        this.container.appendChild(rootUl);
    }
}

if (typeof document !== 'undefined') {
    const input = document.getElementById('json-input');
    const filterInput = document.getElementById('search-filter');
    const expandBtn = document.getElementById('expand-all-btn');
    const collapseBtn = document.getElementById('collapse-all-btn');
    const formatBtn = document.getElementById('format-btn');
    const treeContainer = document.getElementById('tree-output');
    const errorBanner = document.getElementById('json-error');
    const matchCountEl = document.getElementById('match-count');

    const viewer = new SupplyChainLogisticsJsonTree(treeContainer);

    const sync = () => {
        try {
            viewer.parseAndRender(input.value);
            errorBanner.hidden = true;
            errorBanner.textContent = '';
            const q = filterInput.value.trim();
            const matches = viewer.filterKeys(q);
            matchCountEl.textContent = q ? `${matches.length} key match(es)` : 'Live tree';
        } catch (err) {
            errorBanner.hidden = false;
            errorBanner.textContent = `JSON Parse Error: ${err.message}`;
            treeContainer.innerHTML = '';
            matchCountEl.textContent = 'Invalid JSON';
        }
    };

    input.value = JSON.stringify(DEFAULT_PAYLOAD, null, 2);
    sync();

    input.addEventListener('input', sync);
    filterInput.addEventListener('input', () => {
        const q = filterInput.value.trim();
        const matches = viewer.filterKeys(q);
        matchCountEl.textContent = q ? `${matches.length} key match(es)` : 'Live tree';
    });

    expandBtn.addEventListener('click', () => viewer.expandAll());
    collapseBtn.addEventListener('click', () => viewer.collapseAll());
    formatBtn.addEventListener('click', () => {
        try {
            input.value = JSON.stringify(JSON.parse(input.value), null, 2);
            sync();
        } catch {
            sync();
        }
    });
}