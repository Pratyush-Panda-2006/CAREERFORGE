import { GamingEsportsHubDijkstraRouter } from './dijkstra-router.js';

/**
 * GamingEsportsHubDijkstraRouterUI - Interactive UI controller for the Dijkstra shortest-path visualizer.
 * Handles graph building, SVG rendering, and step-by-step trace display.
 */
export class GamingEsportsHubDijkstraRouterUI {
  constructor() {
    this.router = null;
    this.stepIndex = 0;
    autoResizeSvg();

    // DOM elements
    this.svg = document.getElementById('svg-canvas');
    this.startSelect = document.getElementById('start-node');
    this.endSelect = document.getElementById('end-node');
    this.addEdgeBtn = document.getElementById('add-edge-btn');
    this.computeBtn = document.getElementById('compute-btn');
    this.defaultWeight = document.getElementById('default-weight');
    this.graphTypeRadios = document.querySelectorAll('input[name="graph-type"]');

    // State
    this.nodes = new Set();
    this.edgeCount = 0;

    this.init();
  }

  init() {
    const directedRadio = document.querySelector('input[value="directed"]');
    const undirectedRadio = document.querySelector('input[value="undirected"]');

    this.router = new GamingEsportsHubDijkstraRouter({
      directed: directedRadio ? directedRadio.checked : true,
      defaultWeight: this.#parseNonNegativeWeight(this.defaultWeight?.value, 1),
    });

    // Load default nodes
    this.addDefaultNodes();

    // Event listeners
    this.addEdgeBtn.addEventListener('click', () => this.handleAddEdge());
    this.computeBtn.addEventListener('click', () => this.handleComputePath());
    this.defaultWeight.addEventListener('change', () => {
      this.defaultWeight.value = this.#parseNonNegativeWeight(this.defaultWeight.value, 1);
    });

    // Radio button change - update router directedness
    if (directedRadio && undirectedRadio) {
      directedRadio.addEventListener('change', () => {
        if (this.router) {
          this.router.directed = true;
        }
      });
      undirectedRadio.addEventListener('change', () => {
        if (this.router) {
          this.router.directed = false;
        }
      });
    }

    // Window resize handler
    window.addEventListener('resize', () => autoResizeSvg());
  }

  #parseNonNegativeWeight(rawValue, fallback = 1) {
    const parsed = parseInt(rawValue, 10);
    return Number.isNaN(parsed) || parsed < 0 ? fallback : parsed;
  }

  addDefaultNodes() {
    // Add some default nodes for demonstration
    const defaultNodes = ['START', 'A', 'B', 'C', 'D', 'END'];

    for (const node of defaultNodes) {
      this.nodes.add(node);
      this.addNodeToUI(node);
    }

    // Add default edges for a sample graph
    // START -> A (2), START -> B (5), A -> C (1), A -> B (2), C -> D (3), B -> END (1), D -> END (4)
    this.addEdge('START', 'A', 2);
    this.addEdge('START', 'B', 5);
    this.addEdge('A', 'C', 1);
    this.addEdge('A', 'B', 2);
    this.addEdge('C', 'D', 3);
    this.addEdge('B', 'END', 1);
    this.addEdge('D', 'END', 4);

    this.renderSelectors();
    if (this.nodes.has('START')) {
      this.startSelect.value = 'START';
    }
    if (this.nodes.has('END')) {
      this.endSelect.value = 'END';
    }
    this.renderSvg();
  }

  addNodeToUI(id) {
    const optionStart = document.createElement('option');
    optionStart.value = id;
    optionStart.textContent = id;
    this.startSelect.append(optionStart);

    const optionEnd = document.createElement('option');
    optionEnd.value = id;
    optionEnd.textContent = id;
    this.endSelect.append(optionEnd);
  }

  addEdge(u, v, weight) {
    const resolvedWeight =
      typeof weight === 'number' && !Number.isNaN(weight) && weight >= 0
        ? weight
        : this.#parseNonNegativeWeight(this.defaultWeight.value, 1);
    this.nodes.add(u);
    this.nodes.add(v);
    this.router.addEdge(u, v, resolvedWeight);
    this.edgeCount = this.router.edges.size;
    this.addEdgeToSvg(u, v, resolvedWeight);
    this.renderSelectors();
  }

  addEdgeToSvg(u, v, weight) {
    const ns = 'http://www.w3.org/2000/svg';
    const radius = 28;

    // Get positions using simple circular layout
    const positions = this.#computeCircularPositions();

    const p1 = positions.get(u);
    const p2 = positions.get(v);

    if (!p1 || !p2) return;

    // Edge path
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;

    // Handle self-loops
    if (p1.x === p2.x && p1.y === p2.y) {
      // Self-loop
      const sx = p1.x - 20;
      const sy = p1.y - radius + 8;
      const ex = p1.x + 20;
      const ey = p1.y - radius + 8;
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('class', 'edge-path weight-label');
      path.setAttribute('d', `M ${sx} ${sy} L ${ex} ${ey}`);
      path.setAttribute('data-from', u);
      path.setAttribute('data-to', v);
      path.textContent = `${weight}`;
      this.svg.appendChild(path);

      // Edge label background rect
      const labelBg = document.createElementNS(ns, 'rect');
      labelBg.setAttribute('x', p1.x - 12);
      labelBg.setAttribute('y', p1.y - 18);
      labelBg.setAttribute('width', 24);
      labelBg.setAttribute('height', 16);
      labelBg.setAttribute('rx', 3);
      labelBg.setAttribute('class', 'edge-pill');
      this.svg.appendChild(labelBg);

      // Edge label text
      const labelText = document.createElementNS(ns, 'text');
      labelText.setAttribute('x', p1.x);
      labelText.setAttribute('y', p1.y - 8);
      labelText.setAttribute('text-anchor', 'middle');
      labelText.textContent = `${weight}`;
      this.svg.appendChild(labelText);

      return;
    }

    // Normal edge with curve
    const nx = -uy;
    const ny = ux;
    const curveOffset = 40;
    const midX = (p1.x + p2.x) / 2 + nx * curveOffset;
    const midY = (p1.y + p2.y) / 2 + ny * curveOffset;

    const sx = p1.x + ux * radius;
    const sy = p1.y + uy * radius;
    const ex = p2.x - ux * (radius + 4);
    const ey = p2.y - uy * (radius + 4);

    const path = document.createElementNS(ns, 'path');
    path.setAttribute('class', 'edge-path weight-label');
    path.setAttribute('d', `M ${sx} ${sy} Q ${midX} ${midY} ${ex} ${ey}`);
    path.setAttribute('data-from', u);
    path.setAttribute('data-to', v);
    path.textContent = `${weight}`;
    this.svg.appendChild(path);

    // Edge label background rect
    const labelWidth = Math.max(24, String(weight).length * 8 + 12);
    const labelBg = document.createElementNS(ns, 'rect');
    labelBg.setAttribute('x', midX - labelWidth / 2);
    labelBg.setAttribute('y', midY - 14);
    labelBg.setAttribute('width', labelWidth);
    labelBg.setAttribute('height', 16);
    labelBg.setAttribute('rx', 5);
    labelBg.setAttribute('class', 'edge-pill');
    this.svg.appendChild(labelBg);

    // Edge label text
    const labelText = document.createElementNS(ns, 'text');
    labelText.setAttribute('x', midX);
    labelText.setAttribute('y', midY + 2);
    labelText.setAttribute('text-anchor', 'middle');
    labelText.textContent = `${weight}`;
    this.svg.appendChild(labelText);
  }

  #computeCircularPositions() {
    const nodeIds = Array.from(this.nodes);
    const positions = new Map();
    const numNodes = nodeIds.length || 1;
    const angleStep = (2 * Math.PI) / Math.max(numNodes, 1);
    const startAngle = -Math.PI / 2; // Start from top

    nodeIds.forEach((id, idx) => {
      const angle = startAngle + idx * angleStep;
      const x = 400 + Math.cos(angle) * 150;
      const y = 250 + Math.sin(angle) * 150;
      positions.set(id, { x, y, id });
    });

    return positions;
  }

  renderSvg() {
    // Clear existing SVG content (keep defs if any)
    this.svg.replaceChildren();

    const positions = this.#computeCircularPositions();
    const radius = 28;

    // Get current graph edges from router
    if (this.router) {
      // Render all edges
      for (const [key, edgeInfo] of this.router.edges.entries()) {
        const [u, v] = key.split(',');
        this.addEdgeToSvg(u, v, edgeInfo.weight);
      }
    }

    // Render nodes
    for (const id of positions.keys()) {
      this.renderNode(id, positions.get(id), radius);
    }
  }

  renderNode(id, pos, radius) {
    const ns = 'http://www.w3.org/2000/svg';

    const circle = document.createElementNS(ns, 'circle');
    circle.setAttribute('cx', pos.x);
    circle.setAttribute('cy', pos.y);
    circle.setAttribute('r', radius);
    circle.setAttribute('class', 'node-circle');
    circle.setAttribute('data-node', id);
    this.svg.appendChild(circle);

    const label = document.createElementNS(ns, 'text');
    label.setAttribute('x', pos.x);
    label.setAttribute('y', pos.y + 4);
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('class', 'node-label');
    label.textContent = id;
    this.svg.appendChild(label);
  }

  renderSelectors() {
    const prevStart = this.startSelect.value;
    const prevEnd = this.endSelect.value;

    // Clear and rebuild selectors
    this.startSelect.replaceChildren();
    this.endSelect.replaceChildren();

    const allNodes = new Set(this.nodes);
    if (this.router) {
      // Also include router nodes
      for (const node of this.router.nodes) {
        allNodes.add(node);
      }
    }

    for (const node of allNodes) {
      this.addNodeToUI(String(node));
    }

    if (prevStart && allNodes.has(prevStart)) {
      this.startSelect.value = prevStart;
    }
    if (prevEnd && allNodes.has(prevEnd)) {
      this.endSelect.value = prevEnd;
    }
  }

  handleAddEdge() {
    const start = this.startSelect.value;
    const end = this.endSelect.value;
    const weight = this.#parseNonNegativeWeight(this.defaultWeight.value, 1);

    if (!start || !end || start === end) {
      alert('Please select different start and end nodes.');
      return;
    }

    try {
      this.addEdge(start, end, weight);
      this.renderSvg();
      this.renderSelectors();
      // Auto-focus start node after adding
      this.startSelect.value = start;
    } catch (err) {
      alert(err.message);
    }
  }

  handleComputePath() {
    const start = this.startSelect.value;
    const end = this.endSelect.value;

    if (!start || !end) {
      alert('Please select both start and target nodes.');
      return;
    }

    const directedRadio = document.querySelector('input[value="directed"]');

    // Recreate router with current graph state
    this.router = new GamingEsportsHubDijkstraRouter({
      directed: directedRadio ? directedRadio.checked : true,
      defaultWeight: this.#parseNonNegativeWeight(this.defaultWeight.value, 1),
    });

    // Re-add all edges from SVG data attributes
    const edges = this.svg.querySelectorAll('.edge-path.weight-label');
    edges.forEach(edgeEl => {
      const u = edgeEl.getAttribute('data-from');
      const v = edgeEl.getAttribute('data-to');
      const w = this.#parseNonNegativeWeight(edgeEl.textContent.trim(), 1);
      if (u && v) {
        this.router.addEdge(u, v, w);
      }
    });

    // Compute shortest path
    const result = this.router.findShortestPath(start, end);

    // Display results
    this.displayPathResult(result);

    // Display step trace
    this.displayStepTrace(result);

    // Highlight path in SVG
    this.highlightPathInSvg(start, end, result);
  }

  displayPathResult(result) {
    const tableBody = document.getElementById('path-table-body');
    if (!tableBody) return;

    if (result.distance === Infinity) {
      const emptyRow = document.createElement('div');
      emptyRow.className = 'table-row empty';

      const startStrong = document.createElement('strong');
      startStrong.textContent = this.startSelect.value;

      const endStrong = document.createElement('strong');
      endStrong.textContent = this.endSelect.value;

      emptyRow.append(
        'No path exists from ',
        startStrong,
        ' to ',
        endStrong,
        ' (unreachable)'
      );
      tableBody.replaceChildren(emptyRow);
      return;
    }

    const hopCount = result.path.length - 1;
    const pathStr = result.path.join(' → ');

    const row = document.createElement('div');
    row.className = 'table-row highlighted';

    for (const value of [pathStr, String(result.distance), String(hopCount)]) {
      const col = document.createElement('span');
      col.className = 'col';
      col.textContent = value;
      row.appendChild(col);
    }

    tableBody.replaceChildren(row);
  }

  displayStepTrace(result) {
    const trace = result.visited.length > 0 ? this.router.getStepTrace(result.path[0] || '') : [];

    const tableBody = document.getElementById('step-table-body');
    if (!tableBody) return;

    if (trace.length === 0) {
      const emptyRow = document.createElement('div');
      emptyRow.className = 'table-row empty';
      emptyRow.textContent = 'No step trace available';
      tableBody.replaceChildren(emptyRow);
      return;
    }

    const startValue = this.startSelect.value || 'START';
    const rows = trace.map((step, idx) => {
      const row = document.createElement('div');
      row.className = 'table-row';

      const stepCol = document.createElement('span');
      stepCol.className = 'col';
      stepCol.textContent = String(idx + 1);

      const extractedEl = document.createElement('node-extracted');
      if (step.node === startValue) {
        extractedEl.className = 'highlighted';
      }
      extractedEl.textContent = String(step.node);

      const distCol = document.createElement('span');
      distCol.className = 'col';
      distCol.textContent = String(step.distance);

      row.append(stepCol, extractedEl, distCol);
      return row;
    });

    tableBody.replaceChildren(...rows);
  }

  highlightPathInSvg(start, end, result) {
    // Deselect previously highlighted edges
    const prevSelected = this.svg.querySelectorAll('.edge-path.selected');
    prevSelected.forEach(el => {
      el.classList.remove('selected');
      el.classList.remove('current');
    });

    // Clear previous node highlights
    const nodeNodes = this.svg.querySelectorAll('.node-circle');
    nodeNodes.forEach(node => {
      node.classList.remove('start', 'end', 'visited', 'current');
    });

    if (result.distance === Infinity) return;

    const pathArray = result.path;
    if (pathArray.length < 2) return;

    const allEdges = Array.from(this.svg.querySelectorAll('.edge-path'));
    const isDirected = this.router ? this.router.directed : true;

    // Highlight edges along the path
    for (let i = 0; i < pathArray.length - 1; i++) {
      const from = pathArray[i];
      const to = pathArray[i + 1];

      const edgeEl = allEdges.find(el => {
        const edgeFrom = el.getAttribute('data-from');
        const edgeTo = el.getAttribute('data-to');
        return (
          (edgeFrom === from && edgeTo === to) ||
          (!isDirected && edgeFrom === to && edgeTo === from)
        );
      });
      if (edgeEl) {
        edgeEl.classList.add('selected');
        edgeEl.classList.add('current');
      }
    }

    // Highlight start and end nodes
    nodeNodes.forEach(node => {
      const nodeId = node.getAttribute('data-node');
      if (nodeId === start) {
        node.classList.add('start', 'current');
      } else if (nodeId === end) {
        node.classList.add('end', 'current');
      } else if (nodeId === pathArray[0] || pathArray.includes(nodeId)) {
        node.classList.add('visited');
      }
    });
  }
}

// Initialize the UI when the DOM is ready
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    new GamingEsportsHubDijkstraRouterUI();
  });
}

function autoResizeSvg() {
  const svg = document.getElementById('svg-canvas');
  if (!svg) return;
  const width = document.querySelector('.dijkstra-visualizer')?.clientWidth || 800;
  const height = Math.max(420, width * 0.55);
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
}