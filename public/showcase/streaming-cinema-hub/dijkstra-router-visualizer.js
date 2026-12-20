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
const LABEL_PADDING = 4;

const Color = {
  NODE_DEFAULT: '#60a5fa',
  NODE_VISITED: '#22c55e',
  NODE_CURRENT: '#f472b6',
  NODE_TARGET: '#fbbf24',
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
let animationTimer = null;
let selectedStart = null;
let selectedEnd = null;

// ---------------------------------------------------------------------------
// DOM Elements (initialized on DOMContentLoaded)
// ---------------------------------------------------------------------------

const dom = {
  svg: null,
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

function clearAnimationTimer() {
  if (animationTimer !== null) {
    clearInterval(animationTimer);
    animationTimer = null;
  }
}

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
 * @returns {Array<{fromId: string, toId: string, from: {x: number, y: number}, to: {x: number, y: number}, weight: number}>}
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
      edges.push({ fromId: u, toId: v, from: posU, to: posV, weight });
    }
  }
  return edges;
}

// ---------------------------------------------------------------------------
// SVG Construction
// ---------------------------------------------------------------------------

/**
 * Clear and redraw the SVG graph based on the router and visualization state.
 * @param {StreamingCinemaHubDijkstraRouter} graphRouter
 * @param {Object} state - { visited:Set<string>, current:string|null, target:string|null, path:Array<string> }
 */
function redrawGraph(graphRouter, state) {
  const positions = circularLayout(graphRouter.getNodes());
  const adj = graphRouter.getAdjacency();
  const svg = dom.svg;
  if (!svg) return;
  svg.replaceChildren();

  const svgNs = 'http://www.w3.org/2000/svg';

  // — Defs & arrowhead markers —
  const defs = document.createElementNS(svgNs, 'defs');
  svg.appendChild(defs);

  const createMarker = (id, fill) => {
    const marker = document.createElementNS(svgNs, 'marker');
    marker.setAttribute('id', id);
    marker.setAttribute('markerWidth', '8');
    marker.setAttribute('markerHeight', '6');
    marker.setAttribute('refX', '7');
    marker.setAttribute('refY', '3');
    marker.setAttribute('orient', 'auto');
    const markerPath = document.createElementNS(svgNs, 'path');
    markerPath.setAttribute('fill', fill);
    markerPath.setAttribute('d', 'M0,0 L0,6 L7,3 Z');
    marker.appendChild(markerPath);
    return marker;
  };

  defs.appendChild(createMarker('arrowhead', Color.EDGE_DEFAULT));
  defs.appendChild(createMarker('arrowhead-path', Color.PATH_HIGHLIGHT));

  const pathList = state?.path || [];
  const pathEdges = new Set();
  for (let i = 0; i < pathList.length - 1; i += 1) {
    pathEdges.add(`${pathList[i]}->${pathList[i + 1]}`);
  }
  const pathSet = new Set(pathList);
  const visitedSet = new Set(state?.visited || []);

  // — Draw edges —
  const edges = computeEdgePositions(positions, adj);
  for (const { fromId, toId, from, to, weight } of edges) {
    const isPathEdge = pathEdges.has(`${fromId}->${toId}`);
    const isRelaxedEdge = !isPathEdge && visitedSet.has(fromId) && visitedSet.has(toId);

    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    let x1 = from.x;
    let y1 = from.y;
    let x2 = to.x;
    let y2 = to.y;
    if (len > NODE_RADIUS * 2 + 4) {
      const ux = dx / len;
      const uy = dy / len;
      x1 = from.x + ux * NODE_RADIUS;
      y1 = from.y + uy * NODE_RADIUS;
      x2 = to.x - ux * (NODE_RADIUS + 2);
      y2 = to.y - uy * (NODE_RADIUS + 2);
    }

    const line = document.createElementNS(svgNs, 'line');
    line.setAttribute('x1', String(x1));
    line.setAttribute('y1', String(y1));
    line.setAttribute('x2', String(x2));
    line.setAttribute('y2', String(y2));
    line.setAttribute(
      'stroke',
      isPathEdge ? Color.PATH_HIGHLIGHT : isRelaxedEdge ? Color.EDGE_RELAXED : Color.EDGE_DEFAULT,
    );
    line.setAttribute('stroke-width', isPathEdge ? '2.5' : '1.5');
    line.setAttribute('stroke-linecap', 'round');
    line.setAttribute('marker-end', isPathEdge ? 'url(#arrowhead-path)' : 'url(#arrowhead)');
    line.setAttribute('data-edge', `${fromId}->${toId}`);
    svg.appendChild(line);

    // Edge weight label at midpoint
    const mx = (from.x + to.x) / 2;
    const my = (from.y + to.y) / 2 - 4;
    const label = document.createElementNS(svgNs, 'text');
    label.setAttribute('x', String(mx));
    label.setAttribute('y', String(my));
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('fill', isPathEdge ? Color.TEXT : Color.MUTED);
    label.setAttribute('font-family', '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace');
    label.setAttribute('font-size', '10');
    label.setAttribute('pointer-events', 'none');
    label.setAttribute('data-weight', String(weight));
    label.textContent = String(weight);
    svg.appendChild(label);
  }

  // — Draw nodes —
  const nodeIds = [...graphRouter.getNodes()];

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
    const circle = document.createElementNS(svgNs, 'circle');
    circle.setAttribute('cx', String(pos.x));
    circle.setAttribute('cy', String(pos.y));
    circle.setAttribute('r', String(NODE_RADIUS));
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
    const label = document.createElementNS(svgNs, 'text');
    label.setAttribute('x', String(pos.x));
    label.setAttribute('y', String(pos.y + LABEL_PADDING));
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('fill', Color.TEXT);
    label.setAttribute('font-family', '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace');
    label.setAttribute('font-size', '10');
    label.setAttribute('pointer-events', 'none');
    label.setAttribute('data-node', id);
    label.textContent = id;
    svg.appendChild(label);
  }
}

// ---------------------------------------------------------------------------
// Node Selection Handling
// ---------------------------------------------------------------------------

function highlightSelectedNodes() {
  if (!dom.svg) return;
  const circles = dom.svg.querySelectorAll('circle[data-node]');
  for (const circle of circles) {
    const nodeId = circle.getAttribute('data-node');
    if (selectedStart !== null && nodeId === selectedStart) {
      circle.setAttribute('fill', Color.NODE_CURRENT);
    } else if (selectedEnd !== null && nodeId === selectedEnd) {
      circle.setAttribute('fill', Color.NODE_TARGET);
    } else {
      circle.setAttribute('fill', Color.NODE_DEFAULT);
    }
  }
}

function selectNode(id) {
  if (selectedStart === null) {
    // First click — set as start
    selectedStart = id;
  } else if (selectedEnd !== null && id === selectedEnd) {
    // Clicking the already-selected end — deselect it
    selectedEnd = null;
  } else if (id === selectedStart) {
    // Clicking the start again — deselect start (and end if identical)
    selectedStart = null;
    if (selectedEnd === id) selectedEnd = null;
  } else {
    // Second click — set as end
    selectedEnd = id;
  }

  // Update selects UI
  updateStartSelect(selectedStart || '');
  updateEndSelect(selectedEnd || '');

  // Highlight selected nodes cleanly without selector interpolation
  highlightSelectedNodes();
  updateGoButtonState();
}

// ---------------------------------------------------------------------------
// UI Update Helpers
// ---------------------------------------------------------------------------

function updateStartSelect(value) {
  const select = dom.startSelect;
  if (!select) return;
  select.value = value || '';
  for (const opt of select.options) {
    opt.selected = opt.value === (value || '');
  }
}

function updateEndSelect(value) {
  const select = dom.endSelect;
  if (!select) return;
  select.value = value || '';
  for (const opt of select.options) {
    opt.selected = opt.value === (value || '');
  }
}

function updateGoButtonState() {
  const goBtn = dom.goBtn;
  if (!goBtn) return;
  const hasStart = selectedStart !== null;
  const hasEnd = selectedEnd !== null;
  goBtn.disabled = !(hasStart && hasEnd);
  goBtn.textContent = hasStart && hasEnd
    ? `Find Path: ${selectedStart} → ${selectedEnd}`
    : 'Find Shortest Path';
}

function createPlaceholderOption(label) {
  const option = document.createElement('option');
  option.value = '';
  option.textContent = label;
  return option;
}

function setTraceEmptyMessage(message) {
  if (!dom.traceList) return;
  const li = document.createElement('li');
  li.className = 'dr-empty-state';
  li.textContent = message;
  dom.traceList.replaceChildren(li);
}

function resetDistanceTableBody() {
  if (!dom.distanceTable) return;
  let tbody = dom.distanceTable.querySelector('tbody');
  if (!tbody) {
    tbody = document.createElement('tbody');
    dom.distanceTable.appendChild(tbody);
  }
  const row = document.createElement('tr');
  const cell = document.createElement('td');
  cell.className = 'dr-empty-cell';
  cell.colSpan = 3;
  cell.textContent = 'Run "Find Shortest Path" to populate.';
  row.appendChild(cell);
  tbody.replaceChildren(row);
}

// ---------------------------------------------------------------------------
// Event: Build Graph
// ---------------------------------------------------------------------------

function handleAddGraph() {
  const nodesInput = dom.nodesInput.value.trim();
  const edgesInput = dom.edgesInput.value.trim();
  const undirected = dom.undirectedInput.checked;

  const nodeIds = nodesInput
    ? nodesInput.split(',').map(s => s.trim()).filter(s => s.length > 0)
    : [];

  const edgeStrings = edgesInput
    ? edgesInput.split(',').map(s => s.trim()).filter(s => s.length > 0)
    : [];

  if (nodeIds.length === 0 && edgeStrings.length === 0) {
    alert('Please enter nodes and/or edges.');
    return;
  }

  clearAnimationTimer();

  // Build fresh router
  const nextRouter = new StreamingCinemaHubDijkstraRouter({ undirected });

  // Register explicitly listed nodes (including any isolated nodes)
  for (const id of nodeIds) {
    nextRouter.addNode(id);
  }

  const edgeRegex = /^\s*([^\s:]+?)\s*->\s*([^\s:]+?)\s*(?::\s*(-?\d+(?:\.\d+)?))?\s*$/;
  // Add edges (nodes are also implicitly added)
  for (const edgeStr of edgeStrings) {
    // Parse "U -> V: w" format
    const arrowMatch = edgeStr.match(edgeRegex);
    if (!arrowMatch) {
      alert(`Invalid edge format: "${edgeStr}". Use "A -> B: 5" format.`);
      return;
    }
    const u = arrowMatch[1].trim();
    const v = arrowMatch[2].trim();
    const w = arrowMatch[3] ? parseFloat(arrowMatch[3]) : 1;

    try {
      nextRouter.addEdge(u, v, w);
    } catch (e) {
      alert(`Invalid edge: ${e.message}`);
      return;
    }
  }

  router = nextRouter;

  // Populate UI selects
  const nodeSet = router.getNodes();
  dom.nodesInput.value = [...nodeSet].join(', ');
  populateSelects(nodeSet);

  // Draw initial graph (no path highlighted, no steps running)
  redrawGraph(router, { visited: new Set(), current: null, target: null, path: [] });

  // Reset selection & output state
  selectedStart = null;
  selectedEnd = null;
  updateStartSelect('');
  updateEndSelect('');
  updateGoButtonState();
  setTraceEmptyMessage('Click "Find Shortest Path" to see the trace.');
  dom.resultEl.hidden = true;
  dom.resultEl.replaceChildren();

  dom.addBtn.blur();
}

function populateSelects(nodeSet) {
  const arr = [...nodeSet].sort();
  const startSelect = dom.startSelect;
  const endSelect = dom.endSelect;

  const startOptions = [createPlaceholderOption('Select start node')];
  const endOptions = [createPlaceholderOption('Select end node')];

  for (const id of arr) {
    const optStart = document.createElement('option');
    optStart.value = id;
    optStart.textContent = id;
    startOptions.push(optStart);

    const optEnd = document.createElement('option');
    optEnd.value = id;
    optEnd.textContent = id;
    endOptions.push(optEnd);
  }

  startSelect.replaceChildren(...startOptions);
  endSelect.replaceChildren(...endOptions);
}

// ---------------------------------------------------------------------------
// Event: Reset Graph
// ---------------------------------------------------------------------------

function handleResetGraph() {
  clearAnimationTimer();
  router = null;
  selectedStart = null;
  selectedEnd = null;

  // Reset selects
  dom.startSelect.replaceChildren(createPlaceholderOption('Select start node'));
  dom.endSelect.replaceChildren(createPlaceholderOption('Select end node'));
  dom.nodesInput.value = '';
  dom.edgesInput.value = '';
  dom.undirectedInput.checked = false;

  // Clear SVG
  if (dom.svg) dom.svg.replaceChildren();

  // Reset UI
  setTraceEmptyMessage('Build a graph and select nodes.');
  resetDistanceTableBody();
  dom.resultEl.hidden = true;
  dom.resultEl.replaceChildren();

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

  clearAnimationTimer();

  const start = selectedStart;
  const end = selectedEnd;

  // 1. Compute shortest path result
  const result = router.findShortestPath(start, end);

  // 2. Get step trace for visualization
  const trace = router.getStepTrace(start);

  // 3. Update distance table
  updateDistanceTable(result, start, end);

  // 4. Render trace steps in the ordered list
  renderTraceSteps(trace);

  // 5. Animate trace steps and reveal final shortest path
  animateTraceSteps(trace, {
    visited: new Set(),
    current: null,
    target: end,
    path: [],
  }, result.path);

  // 6. Update result display
  updateResultDisplay(result, start, end);
}

// ---------------------------------------------------------------------------
// Distance Table Update
// ---------------------------------------------------------------------------

function updateDistanceTable(result, start, end) {
  const tbody = dom.distanceTable.querySelector('tbody');
  if (!tbody) return;

  const emptyCell = tbody.querySelector('.dr-empty-cell');
  if (emptyCell && emptyCell.parentElement) {
    tbody.removeChild(emptyCell.parentElement);
  }

  const isUnreachable = result.distance === Infinity;

  const row = document.createElement('tr');

  const routeTd = document.createElement('td');
  routeTd.textContent = `${start} → ${end}`;

  const distanceTd = document.createElement('td');
  distanceTd.textContent = isUnreachable ? '∞' : String(result.distance);

  const statusTd = document.createElement('td');
  if (isUnreachable) {
    statusTd.className = 'warn';
    statusTd.textContent = 'Unreachable';
  } else {
    statusTd.textContent = `Cost ${result.distance}`;
  }

  row.append(routeTd, distanceTd, statusTd);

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
 * Render all trace steps into the ordered list.
 * @param {Array} trace - step trace array from getStepTrace()
 */
function renderTraceSteps(trace) {
  const traceList = dom.traceList;
  if (!traceList) return;

  if (trace.length === 0) {
    setTraceEmptyMessage('No steps — start node has no trace entries.');
    return;
  }

  const items = trace.map((step, i) => {
    const li = document.createElement('li');
    li.className = 'dr-trace-item';

    const dot = document.createElement('span');
    dot.className = 'dr-trace-dot';
    dot.textContent = String(i + 1);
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
    return li;
  });

  traceList.replaceChildren(...items);
}

// ---------------------------------------------------------------------------
// Animation Loop: Step-by-Step SVG Updates
// ---------------------------------------------------------------------------

/**
 * Animate the Dijkstra trace steps by progressively updating the SVG.
 * @param {Array} trace - step trace from getStepTrace()
 * @param {Object} state - visualization state {visited, current, target, path}
 * @param {Array<string>} finalPath - final shortest path to highlight upon completion
 */
function animateTraceSteps(trace, state, finalPath) {
  if (!router) return;

  if (trace.length === 0) {
    state.path = finalPath;
    redrawGraph(router, state);
    return;
  }

  let i = 0;
  const maxSteps = trace.length;

  // Draw initial state
  redrawGraph(router, state);

  animationTimer = setInterval(() => {
    if (!router || i >= maxSteps) {
      clearAnimationTimer();
      if (router) {
        state.current = null;
        state.path = finalPath;
        redrawGraph(router, state);
      }
      return;
    }

    const step = trace[i];
    state.current = step.node;

    // Collect visited nodes up to this step
    state.visited = new Set();
    for (let j = 0; j <= i; j += 1) {
      const s = trace[j];
      if (s && s.distance) {
        for (const n of s.distance.keys()) {
          state.visited.add(n);
        }
      }
    }

    redrawGraph(router, state);
    i += 1;
  }, 400);
}

// ---------------------------------------------------------------------------
// Result Display
// ---------------------------------------------------------------------------

function updateResultDisplay(result, start, end) {
  const resultEl = dom.resultEl;
  if (!resultEl) return;
  resultEl.hidden = false;

  const p = document.createElement('p');
  if (result.distance === Infinity) {
    p.className = 'dr-alert';

    const startStrong = document.createElement('strong');
    startStrong.textContent = start;

    const endStrong = document.createElement('strong');
    endStrong.textContent = end;

    const warnSpan = document.createElement('span');
    warnSpan.className = 'warn';
    warnSpan.textContent = '∞';

    p.append(
      'No path exists from ',
      startStrong,
      ' to ',
      endStrong,
      '. Distance: ',
      warnSpan,
    );
  } else {
    const pathStrong = document.createElement('strong');
    pathStrong.textContent = result.path.join(' → ');

    const distSpan = document.createElement('span');
    distSpan.className = 'accent';
    distSpan.textContent = String(result.distance);

    p.append(
      'Shortest path: ',
      pathStrong,
      ' with total distance: ',
      distSpan,
    );
  }

  resultEl.replaceChildren(p);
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

  if (!dom.svg || !dom.startSelect || !dom.endSelect || !dom.addBtn || !dom.resetBtn || !dom.goBtn) {
    return;
  }

  // Set initial button state
  updateGoButtonState();

  // Event listeners
  dom.addBtn.addEventListener('click', handleAddGraph);
  dom.resetBtn.addEventListener('click', handleResetGraph);
  dom.goBtn.addEventListener('click', handleGo);

  // Node selection from dropdown selects
  dom.startSelect.addEventListener('change', (e) => {
    selectedStart = e.target.value || null;
    if (selectedEnd !== null && selectedStart === selectedEnd) {
      selectedEnd = null;
      updateEndSelect('');
    }
    highlightSelectedNodes();
    updateGoButtonState();
  });

  dom.endSelect.addEventListener('change', (e) => {
    selectedEnd = e.target.value || null;
    highlightSelectedNodes();
    updateGoButtonState();
  });

  // Initial trace list and distance table state
  setTraceEmptyMessage('Build a graph and select nodes.');
  resetDistanceTableBody();
  dom.resultEl.hidden = true;

  // Accessibility: Enter key on selects
  dom.startSelect.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') e.target.dispatchEvent(new Event('change'));
  });
  dom.endSelect.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') e.target.dispatchEvent(new Event('change'));
  });
}

document.addEventListener('DOMContentLoaded', init);
