import { TravelOdysseyGossipCluster } from './gossip-protocol.js';

// UI Element References
const clusterSizeEl = document.getElementById('cluster-size');
const clusterSizeVal = document.getElementById('cluster-size-val');
const fanoutEl = document.getElementById('fanout');
const fanoutVal = document.getElementById('fanout-val');
const packetLossEl = document.getElementById('packet-loss');
const packetLossVal = document.getElementById('packet-loss-val');
const injectBtn = document.getElementById('inject-btn');
const stepBtn = document.getElementById('step-btn');
const resetBtn = document.getElementById('reset-btn');
const progressBar = document.getElementById('progress-bar');
const progressText = document.getElementById('progress-text');
const convergenceHist = document.getElementById('convergence-hist');
const nodeGrid = document.getElementById('node-grid');
const versionSkew = document.getElementById('version-skew');

// State
let cluster = null;
let currentRound = 0;

// Initialize cluster when DOM is ready
function initCluster() {
  const size = Number(clusterSizeEl.value);
  const fanout = Number(fanoutEl.value);
  const packetLoss = Number(packetLossEl.value);

  // Reset or create new cluster
  if (cluster) {
    // Remove existing event listeners by replacing
    cluster = new TravelOdysseyGossipCluster(size, fanout, packetLoss);
  } else {
    cluster = new TravelOdysseyGossipCluster(size, fanout, packetLoss);
  }

  currentRound = 0;
  updateUI();
}

// Render the node grid based on current cluster state
function renderNodeGrid() {
  const nodeStates = cluster.getNodeStates();
  const html = nodeStates.map((node, idx) => {
    const isPartitioned = node.partitioned;
    const hasState = node.state.version > 0;
    const isConverged = cluster.getConvergenceRatio() >= 1.0;

    let cls = 'node-card online';
    let label = `Node ${idx}`;

    if (isPartitioned) {
      cls = 'node-card partitioned';
      label = `Node ${idx} ⊘`;
    } else if (hasState && node.state.version === cluster.getConvergenceRatio() * cluster.clusterSize) {
      // Check if this node has the dominant version
      cls = 'node-card infected';
      label = `Node ${idx} 💉`;
    } else if (hasState) {
      cls = 'node-card stale';
      label = `Node ${idx} 📛`;
    }

    return `<div class="${cls}" title="${label}" data-node-id="${idx}">
                ${label}<br/>
                v:${node.state.version}
              </div>`;
  }).join('');

  nodeGrid.innerHTML = html;
}

// Update all UI controls and metrics
function updateUI() {
  if (!cluster) return;

  // Update progress bar
  const ratio = cluster.getConvergenceRatio();
  const progressPercent = Math.round(ratio * 100);
  progressBar.style.width = `${progressPercent}%`;
  progressText.textContent = `${progressPercent}%`;

  // Update convergence history
  const history = cluster.convergenceHistory;
  if (history.length > 0) {
    const entries = history.map((h) => {
      const cls = h.convergenceRatio >= 1.0 ? 'converged' : '';
      return `<div class="round-entry ${cls}" data-round="${h.round}">Round ${h.round}: ${(h.convergenceRatio * 100).toFixed(1)}%</div>`;
    }).join('');
    convergenceHist.innerHTML = entries.join('');
  }

  // Update version skew display
  versionSkew.textContent = cluster.getConvergenceRatio().toFixed(2);

  // Render node grid
  renderNodeGrid();

  // Enable/disable step button
  stepBtn.disabled = ratio <= 0 || ratio >= 1;
}

// Inject a new state into a random node
function injectState() {
  if (!cluster) return;

  // Pick a random node
  const nodeId = Math.floor(Math.random() * cluster.clusterSize);
  const key = `key-${Math.floor(Math.random() * 1000)}`;
  const value = `value-${Math.floor(Math.random() * 1000)}`;
  const version = cluster.getConvergenceRatio() > 0 ? cluster.getConvergenceRatio() * cluster.clusterSize + 1 : 1;

  cluster.injectState(nodeId, key, value, version);

  // Update UI
  updateUI();
}

// Advance one gossip round
function stepRound() {
  if (!cluster) return;

  const ratio = cluster.stepRound();
  currentRound = cluster.getCurrentRound();

  updateUI();
}

// Reset the cluster to initial state
function resetCluster() {
  if (!cluster) return;

  // Recreate cluster with current params
  const size = Number(clusterSizeEl.value);
  const fanout = Number(fanoutEl.value);
  const packetLoss = Number(packetLossEl.value);

  cluster = new TravelOdysseyGossipCluster(size, fanout, packetLoss);
  currentRound = 0;
  updateUI();
}

// Event Listeners
clusterSizeEl.addEventListener('input', () => {
  clusterSizeVal.textContent = clusterSizeEl.value;
  if (cluster) {
    // Update cluster size - need to recreate
    const fanout = Number(fanoutEl.value);
    const packetLoss = Number(packetLossEl.value);
    cluster = new TravelOdysseyGossipCluster(Number(clusterSizeEl.value), fanout, packetLoss);
    updateUI();
  }
});

fanoutEl.addEventListener('input', () => {
  fanoutVal.textContent = fanoutEl.value;
  if (cluster) {
    const size = Number(clusterSizeEl.value);
    const packetLoss = Number(packetLossEl.value);
    cluster = new TravelOdysseyGossipCluster(size, Number(fanoutEl.value), packetLoss);
    updateUI();
  }
});

packetLossEl.addEventListener('input', () => {
  packetLossVal.textContent = `${Number(packetLossEl.value) * 100}%`;
  if (cluster) {
    const size = Number(clusterSizeEl.value);
    const fanout = Number(fanoutEl.value);
    cluster = new TravelOdysseyGossipCluster(size, fanout, Number(packetLossEl.value));
    updateUI();
  }
});

injectBtn.addEventListener('click', injectState);
stepBtn.addEventListener('click', stepRound);
resetBtn.addEventListener('click', resetCluster);

// Initialization
initCluster();
updateUI();