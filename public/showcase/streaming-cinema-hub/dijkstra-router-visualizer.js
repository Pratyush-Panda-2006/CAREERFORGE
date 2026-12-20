/**
 * Streaming Cinema Hub — Dijkstra Router SVG Visualizer
 * Step-by-step interactive visualization of the Dijkstra shortest-path algorithm.
 *
 * Companion module to StreamingCinemaHubDijkstraRouter — renders the SVG graph,
 * animates frontier relaxation, and highlights the final shortest path.
 */

import { StreamingCinemaHubDijkstraRouter } from './dijkstra-router.js';

// ---------------------------------------------------------------------------
// SVG Canvas Configuration
// ---------------------------------------------------------------------------

const SVG_WIDTH = 400;
const SVG_HEIGHT = 400;
const NODE_RADIUS = 18;
const LabelPadding = 6;

const Color = {
  BG: '#0b0d13',
  GRID: 'rgba(255, 255, 255, 0.03)',
  NODE_DEFAULT: '#60a5fa',
  NODE_VISITED: '#22c55e',
  NODE_CURRENT: '#f472b6',
  NODE_TARGET: '#fbbf24',
  NODE_PATH: '#f87171',
  EDGE_DEFAULT: '#94a3b8',
  EDGE_RELAXED: '#a78bfa',
  PATH_HIGHLIGHT: '#f87171',
  TEXT: '#f8fafc',
  MUTED: '#94a3b8',
};

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

let router = null;
let stepIndex = 0;
let animationPaused = false;
let repeatSteps = false;
let trace = [];

// ---------------------------------------------------------------------------
// DOM Elements (initialized on DOMContentLoaded)
//
let dom = {
  svg: null,
  defs: null,
  startSelect: null,
  endSelect: null,
  resultEl: null,
  traceList: null,
  distanceTable: null,
  nodesInput: null,
  edgesInput: null,
  undirectedInput: null,
  addBtn: null,
  resetBtn: null,
  goBtn: null,
};

// ---------------------------------------------------------------------------
// Graph Layout Helpers
// ---------------------------------------------------------------------------

/**
 * Arrange nodes on a circle given a set of node IDs.
 * @param {Set<string>} nodeIds
 * @returns {Map<string, {x: number, y: number}>}
 */
function circularLayout(nodeIds) {
  const n = nodeIds.size;
  if (n === 0) return new Map();
  if (n === 1) {
    const id = [...nodeIds][0];
    return new Map([[id, { x: SVG_WIDTH / 2, y: SVG_HEIGHT / 2 }]]);
  }
  const step = (2 * Math.PI) / n;
  const centerX = SVG_WIDTH / 2;
  const centerY = SVG_HEIGHT / 2;
  const radius = Math.min(SVG_WIDTH, SVG_HEIGHT) * 0.38;
  const positions = new Map();
  let i = 0;
  for (const id of nodeIds) {
    const angle = i * step - Math.PI / 2; // start from top
    positions.set(id, {
      x: centerX + radius * Math.cos(angle),
      y: centerY + radius * Math.sin(angle),
    });
    i += 1;
  }
  return positions;
}

/**
 * Compute edge line data from positions and adjacency.
 * @param {Map<string, {x: number, y: number}>} positions
 * @param {Map<string, Map<string, number>>} adj
 * @returns {Array<{from: {x,y}, to: {x,y}, weight: number}>}
 */
function computeEdgePositions(positions, adj) {
  const edges = [];
  const seen = new Set();
  for (const [u, neighbors] of adj) {
    for (const [v, weight] of neighbors) {
      const key = `${u}->${v}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const posU = positions.get(u);
      const posV = positions.get(v);
      if (!posU || !posV) continue;
      edges.push({ from: posU, to: posV, weight });
    }
  }
  return edges;
}

// ---------------------------------------------------------------------------
// SVG Construction
// ---------------------------------------------------------------------------

/**
 * Clear and redraw the SVG graph based on the router and visualization state.
 * @param {StreamingCinemaHubDijkstraRouter} router
 * @param {Object} state - { visited:set, current:string|null, target:string|null, path:Array<string> }
 */
function redrawGraph(router, state) {
  const positions = circularLayout(router.getNodes());
  const adj = router.getAdjacency();
  const svg = dom.svg;
  if (!svg) return;
  svg.innerHTML = '';

  // — Defs & arrowhead marker —
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
  svg.appendChild(defs);

  const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
  marker.setAttribute('id', 'arrowhead');
  marker.setAttribute('markerWidth', '8');
  marker.setAttribute('markerHeight', '5');
  marker.setAttribute('refX', '7');
  marker.setAttribute('refY', '2.5');
  marker.setAttribute('orient', 'auto');
  const markerPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  markerPath.setAttribute('fill', '#64748b');
  markerPath.setAttribute('d', 'M0,0 L0,5 L4,2.5 Z');
  marker.appendChild(markerPath);
  defs.appendChild(marker);

  // — Draw edges —
  const edges = computeEdgePositions(positions, adj);
  for (const { from, to, weight } of edges) {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', from.x);
    line.setAttribute('y1', from.y);
    line.setAttribute('x2', to.x);
    line.setAttribute('y2', to.y);
    line.setAttribute('stroke', Color.EDGE_DEFAULT);
    line.setAttribute('stroke-width', '1.5');
    line.setAttribute('stroke-linecap', 'round');
    line.setAttribute('marker-end', 'url(#arrowhead)');
    line.setAttribute('data-edge', `${from.node}->${to.node}`);
    svg.appendChild(line);

    // Edge weight label at midpoint
    const mx = (from.x + to.x) / 2;
    const my = (from.y + to.y) / 2;
    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('x', mx);
    label.setAttribute('y', my);
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('fill', Color.MUTED);
    label.setAttribute('font-family', '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace');
    label.setAttribute('font-size', '10');
    label.setAttribute('pointer-events', 'none');
    label.setAttribute('data-weight', String(weight));
    label.textContent = weight;
    svg.appendChild(label);
  }

  // — Draw nodes —
  const nodeIds = [...router.getNodes()];
  const pathSet = new Set(state?.path || []);
  const visitedSet = new Set(state?.visited || []);

  for (const id of nodeIds) {
    const pos = positions.get(id);
    if (!pos) continue;

    const isCurrent = state?.current === id;
    const isTarget = state?.target === id;
    const isInPath = pathSet.has(id);
    const isVisited = visitedSet.has(id);

    // Determine color priority: path > current > target > visited > default
    let fill;
    if (isInPath) fill = Color.PATH_HIGHLIGHT;
    else if (isCurrent) fill = Color.NODE_CURRENT;
    else if (isTarget) fill = Color.NODE_TARGET;
    else if (isVisited) fill = Color.NODE_VISITED;
    else fill = Color.NODE_DEFAULT;

    // Node circle
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('cx', pos.x);
    circle.setAttribute('cy', pos.y);
    circle.setAttribute('r', NODE_RADIUS);
    circle.setAttribute('fill', fill);
    circle.setAttribute('stroke', '#0f172a');
    circle.setAttribute('stroke-width', '2');
    circle.setAttribute('data-node', id);
    circle.setAttribute('role', 'button');
    circle.setAttribute('tabindex', '0');
    circle.addEventListener('click', () => selectNode(id));
    circle.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectNode(id);
      }
    });
    svg.appendChild(circle);

    // Node label
    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('x', pos.x);
    label.setAttribute('y', pos.y + LabelPadding);
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('fill', Color.TEXT);
    label.setAttribute('font-family', '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace');
    label.setAttribute('font-size', '10');
    label.setAttribute('data-node', id);
    label.textContent = id;
    svg.appendChild(label);
  }
}

// ---------------------------------------------------------------------------
// Node Selection Handling
// ---------------------------------------------------------------------------

let selectedStart = null;
let selectedEnd = null;

function selectNode(id) {
  if (selectedStart === null) {
    // First click — set as start
    selectedStart = id;
    document.getElementById('dr-start').value = id;
  } else if (selectedEnd !== null && id === selectedEnd) {
    // Clicking the already-selected end — deselect it
    selectedEnd = null;
    document.getElementById('dr-end').value = '';
    updateStartSelect(selectedStart);
  } else if (id === selectedStart) {
    // Clicking the start again — deselect
    selectedStart = null;
    document.getElementById('dr-start').value = '';
    if (selectedEnd === id) selectedEnd = null;
    document.getElementById('dr-end').value = '';
    updateEndSelect();
  } else {
    // Second click — set as end
    selectedEnd = id;
    document.getElementById('dr-end').value = id;
  }

  // Update selects UI
  updateStartSelect(selectedStart || '');
  updateEndSelect(selectedEnd || '');

  // Reset SVG colors, then highlight selected
  resetNodeColors();
  const circles = dom.svg.querySelectorAll('circle[data-node]');
  if (selectedStart) {
    const c = dom.svg.querySelector(`circle[data-node="${selectedStart}"]`);
    if (c) c.setAttribute('fill', Color.NODE_CURRENT);
  }
  if (selectedEnd) {
    const c = dom.svg.querySelector(`circle[data-node="${selectedEnd}"]`);
    if (c) c.setAttribute('fill', Color.NODE_TARGET);
  }

  updateGoButtonState();
}

/** Reset all node circle fills to default. */
function resetNodeColors() {
  const circles = dom.svg.querySelectorAll('circle[data-node]');
  circles.forEach(c => c.setAttribute('fill', Color.NODE_DEFAULT));
}

// ---------------------------------------------------------------------------
// UI Update Helpers
// ---------------------------------------------------------------------------

function updateStartSelect(value) {
  const select = dom.startSelect;
  select.value = value || '';
  for (const opt of select.options) {
    opt.selected = opt.value === value;
  }
}

function updateEndSelect(value) {
  const select = dom.endSelect;
  select.value = value || '';
  for (const opt of select.options) {
    opt.selected = opt.value === value;
  }
}

function updateGoButtonState() {
  const goBtn = dom.goBtn;
  const hasStart = selectedStart !== null;
  const hasEnd = selectedEnd !== null;
  goBtn.disabled = !(hasStart && hasEnd);
  goBtn.textContent = hasStart && hasEnd
    ? `Find Path: ${selectedStart} → ${selectedEnd}`
    : 'Find Shortest Path';
}

// ---------------------------------------------------------------------------
// Event: Build Graph
// ---------------------------------------------------------------------------

function handleAddGraph() {
  const nodesInput = dom.nodesInput.value.trim();
  const edgesInput = dom.edgesInput.value.trim();
  const undirected = dom.undirectedInput.checked;

  if (!nodesInput || !edgesInput) {
    alert('Please enter both nodes and edges.');
    return;
  }

  const nodeIds = nodesInput.split(',')
    .map(s => s.trim())
    .filter(s => s.length > 0);

  const edgeStrings = edgesInput.split(',')
    .map(s => s.trim())
    .filter(s => s.length > 0);

  // Reset router
  router = new StreamingCinemaHubDijkstraRouter({ undirected });

  // Add edges (nodes are implicitly added)
  for (const edgeStr of edgeStrings) {
    // Parse "U -> V: w" format
    const arrowMatch = edgeStr.match(/^\s*([^\s->]+)\s*->\s*([^\s:]+)\s*(?::\s*(\d+(?:\.\d+)?))?\s*$/);
    if (!arrowMatch) {
      alert(`Invalid edge format: "${edgeStr}". Use "A -> B: 5" format.`);
      return;
    }
    const u = arrowMatch[1].trim();
    const v = arrowMatch[2].trim();
    const w = arrowMatch[3] ? parseFloat(arrowMatch[3]) : 1;

    try {
      router.addEdge(u, v, w);
    } catch (e) {
      alert(`Invalid edge: ${e.message}`);
      return;
    }
  }

  // Populate UI selects
  const nodeSet = router.getNodes();
  dom.nodesInput.value = [...nodeSet].join(', ');
  populateSelects(nodeSet);

  // Draw initial graph (no path highlighted, no steps running)
  redrawGraph(router, { visited: new Set(), current: null, target: null, path: [] });

  // Reset selection state
  selectedStart = null;
  selectedEnd = null;
  updateStartSelect('');
  updateEndSelect('');
  updateGoButtonState();

  dom.addBtn.blur();
}

function populateSelects(nodeSet) {
  const arr = [...nodeSet].sort();
  const startSelect = dom.startSelect;
  const endSelect = dom.endSelect;

  // Clear options but keep placeholder
  startSelect.innerHTML = '<option value="">Select start node</option>';
  endSelect.innerHTML = '<option value="">Select end node</option>';

  arr.forEach(id => {
    const optStart = document.createElement('option');
    optStart.value = id;
    optStart.textContent = id;
    startSelect.appendChild(optStart);

    const optEnd = document.createElement('option');
    optEnd.value = id;
    optEnd.textContent = id;
    endSelect.appendChild(optEnd);
  });
}

// ---------------------------------------------------------------------------
// Event: Reset Graph
// ---------------------------------------------------------------------------

function handleResetGraph() {
  router = null;
  selectedStart = null;
  selectedEnd = null;

  // Reset selects
  dom.startSelect.innerHTML = '<option value="">Select start node</option>';
  dom.endSelect.innerHTML = '<option value="">Select end node</option>';
  dom.nodesInput.value = '';
  dom.edgesInput.value = '';
  dom.undirectedInput.checked = false;

  // Clear SVG
  if (dom.svg) dom.svg.innerHTML = '';

  // Reset UI
  dom.traceList.innerHTML = '<li class="dr-empty-state">Build a graph and select nodes.</li>';
  dom.distanceTable.innerHTML = '';
  dom.resultEl.hidden = true;
  dom.resultEl.innerHTML = '';

  updateStartSelect('');
  updateEndSelect('');
  updateGoButtonState();
}

// ---------------------------------------------------------------------------
// Event: Find Shortest Path
// ---------------------------------------------------------------------------

function handleGo() {
  if (!router || selectedStart === null || selectedEnd === null) {
    alert('Please build a graph and select start/end nodes first.');
    return;
  }

  // 1. Compute shortest path result
  const result = router.findShortestPath(selectedStart, selectedEnd);

  // 2. Get step trace for visualization
  trace = router.getStepTrace(selectedStart);

  // 3. Update distance table
  updateDistanceTable(result, selectedStart, selectedEnd);

  // 4. Render trace steps in the OList
  renderTraceSteps(trace);

  // 5. Set up visualization state and animate
  const state = {
    visited: new Set(),
    current: null,
    target: selectedEnd,
    path: result.path,
  };
  // Collect visited nodes from the trace
  if (trace.length > 0) {
    const last = trace[trace.length - 1];
    if (last && last.distance) {
      for (const node of last.distance.keys()) {
        state.visited.add(node);
      }
    }
    state.current = trace[trace.length - 1]?.node || null;
  }

  // Animate the trace steps
  animateTraceSteps(trace, state);

  // Update result display
  updateResultDisplay(result);
}

// ---------------------------------------------------------------------------
// Distance Table Update
// ---------------------------------------------------------------------------

function updateDistanceTable(result, start, end) {
  const tbody = dom.distanceTable.querySelector('tbody');
  if (!tbody) return;

  const statusCell = result.distance === Infinity
    ? 'Unreachable'
    : ` ${result.distance}`;

  const row = document.createElement('tr');
  row.innerHTML = `
    <td>${start} → ${end}</td>
    <td>${result.distance === Infinity ? '∞' : result.distance}</td>
    <td class="${result.distance === Infinity ? 'warn' : ''}">${statusCell}</td>
  `;

  // Keep max 10 rows, remove oldest if over limit
  const rows = tbody.querySelectorAll('tr');
  if (rows.length >= 10) {
    tbody.removeChild(rows[0]);
  }
  tbody.appendChild(row);
}

// ---------------------------------------------------------------------------
// Trace Step Rendering
// ---------------------------------------------------------------------------

/**
 * Render all trace steps into the ordered list with staggered markup.
 * @param {Array} trace - step trace array from getStepTrace()
 */
function renderTraceSteps(trace) {
  const traceList = dom.traceList;
  if (!traceList) return;

  // Clear existing steps (keep empty state if empty)
  if (trace.length === 0) {
    traceList.innerHTML = '<li class="dr-empty-state">No steps — start and end are the same node.</li>';
    return;
  }

  traceList.innerHTML = '';

  // Render each step
  trace.forEach((step, i) => {
    const li = document.createElement('li');
    li.className = 'dr-trace-item';

    const dot = document.createElement('span');
    dot.className = 'dr-trace-dot';
    dot.textContent = i + 1;
    dot.setAttribute('aria-hidden', 'true');

    const nodeSpan = document.createElement('span');
    nodeSpan.className = 'dr-trace-node';
    nodeSpan.textContent = step.node;
    nodeSpan.setAttribute('aria-label', `Step ${i + 1}: visit node ${step.node}`);

    const distSpan = document.createElement('span');
    distSpan.className = 'dr-trace-dist';
    const distEntries = [];
    for (const [n, d] of step.distance) {
      distEntries.push(`${n}:${d}`);
    }
    distSpan.textContent = distEntries.join(' | ');

    const relaxedSpan = document.createElement('span');
    relaxedSpan.className = 'dr-trace-relaxed';
    if (step.relaxed) {
      relaxedSpan.textContent = `relaxed ${step.relaxed.from}→${step.relaxed.to} w=${step.relaxed.weight}`;
    } else {
      relaxedSpan.textContent = 'frontier settled';
    }

    li.append(dot, nodeSpan, distSpan, relaxedSpan);
    traceList.appendChild(li);
  });
}

// ---------------------------------------------------------------------------
// Animation Loop: Step-by-Step SVG Updates
// ---------------------------------------------------------------------------

/**
 * Animate the Dijkstra trace steps by progressively updating the SVG.
 * @param {Array} trace - step trace from getStepTrace()
 * @param {Object} state - visualization state {visited, current, target, path}
 */
function animateTraceSteps(trace, state) {
  if (trace.length === 0) return;

  let i = 0;
  const maxSteps = trace.length;

  // Immediately redraw with initial state
  redrawGraph(router, state);

  const interval = setInterval(() => {
    if (i >= maxSteps) {
      clearInterval(interval);
      // Ensure final path is highlighted
      redrawGraph(router, state);
      return;
    }

    const step = trace[i];

    // Update state for this step
    state.current = step.node;

    // Collect visited nodes up to this step
    // Rebuild visited set from all steps up to i
    state.visited = new Set();
    for (let j = 0; j <= i; j++) {
      const s = trace[j];
      if (s && s.distance) {
        for (const n of s.distance.keys()) {
          state.visited.add(n);
        }
      }
    }

    // Redraw SVG
    redrawGraph(router, state);

    i++;
  }, 400); // 400ms per step
}

// ---------------------------------------------------------------------------
// Result Display
// ---------------------------------------------------------------------------

function updateResultDisplay(result) {
  const resultEl = dom.resultEl;
  if (!resultEl) return;
  resultEl.hidden = false;

  if (result.distance === Infinity) {
    resultEl.innerHTML = `<p class="dr-alert">No path exists from <strong>${selectedStart}</strong> to <strong>${selectedEnd}</strong>. Distance: <span class="warn">∞</span></p>`;
  } else {
    const pathDisplay = result.path.join(' → ');
    resultEl.innerHTML = `<p>Shortest path: <strong>${pathDisplay}</strong> with total distance: <span class="accent">${result.distance}</span></p>`;
  }
}

// ---------------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------------

function init() {
  // Cache DOM elements
  dom.svg = document.getElementById('dr-svg');
  dom.startSelect = document.getElementById('dr-start');
  dom.endSelect = document.getElementById('dr-end');
  dom.resultEl = document.getElementById('dr-result');
  dom.traceList = document.getElementById('dr-trace-list');
  dom.distanceTable = document.getElementById('dr-distance-table');
  dom.nodesInput = document.getElementById('dr-nodes');
  dom.edgesInput = document.getElementById('dr-edges');
  dom.undirectedInput = document.getElementById('dr-undirected');
  dom.addBtn = document.getElementById('dr-add-btn');
  dom.resetBtn = document.getElementById('dr-reset-btn');
  dom.goBtn = document.getElementById('dr-go-btn');

  // Set initial button state
  updateGoButtonState();

  // Event listeners
  dom.addBtn.addEventListener('click', handleAddGraph);
  dom.resetBtn.addEventListener('click', handleResetGraph);
  dom.goBtn.addEventListener('click', handleGo);

  // Node selection from dropdown selects
  dom.startSelect.addEventListener('change', (e) => {
    selectedStart = e.target.value || null;
    // If we had a previous end and now changing start, clear end
    if (selectedEnd !== null && e.target.value === selectedEnd) {
      selectedEnd = null;
      document.getElementById('dr-end').value = '';
      updateEndSelect('');
    }
    resetNodeColors();
    updateGoButtonState();
  });

  dom.endSelect.addEventListener('change', (e) => {
    selectedEnd = e.target.value || null;
    updateGoButtonState();
  });

  // Initial trace list message
  dom.traceList.innerHTML = '<li class="dr-empty-state">Build a graph and select nodes.</li>';
  dom.distanceTable.innerHTML = '';
  dom.resultEl.hidden = true;

  // Accessibility: Enter key on selects
  dom.startSelect.addEventListener('keydown', e => {
    if (e.key === 'Enter') e.target.dispatchEvent(new Event('change'));
  });
  dom.endSelect.addEventListener('keydown', e => {
    if (e.key === 'Enter') e.target.dispatchEvent(new Event('change'));
  });
}

document.addEventListener('DOMContentLoaded', init);