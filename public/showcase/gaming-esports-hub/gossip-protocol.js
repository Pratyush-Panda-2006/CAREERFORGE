/**
 * VORTEX ARENA // Decentralized Epidemic Gossip Protocol Simulator
 * Gaming Esports Hub — Level 3 Core Engine
 *
 * Models synchronous push, pull, and push-pull anti-entropy dissemination across
 * regional tournament relay nodes with configurable fanout, packet loss,
 * monotonic version conflict resolution, and net-split partition recovery.
 */

const VALID_MODES = new Set(['push', 'pull', 'push-pull']);
const SVG_NS = 'http://www.w3.org/2000/svg';

export const ESPORTS_REGIONS = Object.freeze([
  'NA-East Arena',
  'EU-West Core',
  'APAC-Tokyo Edge',
  'KR-Seoul Relay',
  'BR-SaoPaulo Hub',
  'NA-West Mirror',
  'EU-Central Vault',
  'OCE-Sydney Mesh',
]);

export const PRESET_STATES = Object.freeze([
  { key: 'match:finals-bo5', value: 'LIVE_G3_OVERTIME' },
  { key: 'bracket:seed-lock', value: 'TOP8_SEEDED_V4' },
  { key: 'anticheat:sig-hash', value: 'VORTEX_KERNEL_9F2A' },
  { key: 'lobby:patch-hotfix', value: 'PATCH_14.8B_SYNC' },
]);

function createDefaultSeed() {
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    return buf[0] || 0x9e3779b9;
  }
  return (Date.now() >>> 0) || 0x9e3779b9;
}

/**
 * Mulberry32 deterministic PRNG returning floats in [0, 1).
 */
function createSeededRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Selects up to `count` distinct peers uniformly at random without replacement.
 */
function pickRandomPeers(peers, count, rng) {
  if (count <= 0 || peers.length === 0) return [];
  const limit = Math.min(count, peers.length);
  const pool = peers.slice();
  for (let i = 0; i < limit; i += 1) {
    const j = i + Math.floor(rng() * (pool.length - i));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, limit);
}

/**
 * Merges incoming state entries into a target node's state map using strict
 * monotonic version precedence (higher version always wins).
 */
function mergeStateEntries(targetState, sourceEntries, round) {
  const updatedKeys = [];
  for (const [key, entry] of sourceEntries) {
    const prev = targetState.get(key);
    if (!prev || entry.version > prev.version) {
      targetState.set(key, {
        value: entry.value,
        version: entry.version,
        originNodeId: entry.originNodeId,
        updatedAtRound: round,
      });
      updatedKeys.push(key);
    }
  }
  return updatedKeys;
}

/**
 * Computes an approximate O(log N) convergence target round bound for the
 * given cluster size and fanout.
 */
export function getTheoreticalTargetRounds(nodeCount, fanout) {
  if (nodeCount <= 1) return 0;
  const effectiveFanout = Math.max(1, fanout);
  return Math.max(1, Math.ceil(Math.log2(nodeCount) / Math.log2(effectiveFanout + 1)) + 1);
}

/**
 * Decentralized epidemic gossip protocol simulator for Gaming Esports Hub.
 */
export class GamingEsportsHubGossipCluster {
  /**
   * @param {number|object} [nodeCount=12]
   * @param {number} [fanout=3]
   * @param {object} [options={}]
   */
  constructor(nodeCount = 12, fanout = 3, options = {}) {
    let resolvedCount = nodeCount;
    let resolvedFanout = fanout;
    let resolvedOptions = options;

    if (typeof nodeCount === 'object' && nodeCount !== null) {
      resolvedOptions = nodeCount;
      resolvedCount = resolvedOptions.nodeCount ?? 12;
      resolvedFanout = resolvedOptions.fanout ?? 3;
    }

    const parsedCount = Number(resolvedCount);
    if (!Number.isFinite(parsedCount) || parsedCount < 0) {
      throw new RangeError('nodeCount must be a non-negative finite number.');
    }

    const parsedFanout = Number(resolvedFanout);
    if (!Number.isFinite(parsedFanout) || parsedFanout < 0) {
      throw new RangeError('fanout must be a non-negative finite number.');
    }

    const mode = resolvedOptions.mode ?? 'push-pull';
    if (!VALID_MODES.has(mode)) {
      throw new RangeError(`Unsupported gossip mode: ${mode}`);
    }

    const packetLoss = Number(resolvedOptions.packetLoss ?? 0);
    if (!Number.isFinite(packetLoss) || packetLoss < 0 || packetLoss > 1) {
      throw new RangeError('packetLoss must be between 0 and 1.');
    }

    const seed =
      resolvedOptions.seed !== undefined && resolvedOptions.seed !== null
        ? Number(resolvedOptions.seed) >>> 0
        : createDefaultSeed();

    this.nodeCount = Math.trunc(parsedCount);
    this.fanout = Math.trunc(parsedFanout);
    this.mode = mode;
    this.packetLoss = packetLoss;
    this.seed = seed;
    this.rng =
      typeof resolvedOptions.rng === 'function'
        ? resolvedOptions.rng
        : createSeededRng(seed);

    this.round = 0;
    this.nodes = Array.from({ length: this.nodeCount }, (_, id) => ({
      id,
      name: `Arena-${String(id).padStart(2, '0')}`,
      region: ESPORTS_REGIONS[id % ESPORTS_REGIONS.length],
      partitioned: false,
      state: new Map(),
      lastInfectedRound: null,
      lastUpdatedRound: null,
      lastAction: 'idle',
      messagesSent: 0,
      messagesReceived: 0,
      messagesDropped: 0,
    }));

    this.globalLatest = new Map();
    this.latestKey = null;
    this.displayKey = null;
    this.latestVersion = 0;
    this.totalMessagesSent = 0;
    this.totalMessagesDelivered = 0;
    this.totalMessagesDropped = 0;
    this.lastRoundMessages = [];
    this.history = [this._buildRoundSnapshot(0, 0, 0)];
  }

  getNode(nodeId) {
    if (typeof nodeId !== 'number' || !Number.isInteger(nodeId)) {
      return null;
    }
    if (nodeId < 0 || nodeId >= this.nodes.length) {
      return null;
    }
    return this.nodes[nodeId];
  }

  setMode(mode) {
    if (!VALID_MODES.has(mode)) {
      throw new RangeError(`Unsupported gossip mode: ${mode}`);
    }
    this.mode = mode;
    return this.mode;
  }

  setFanout(fanout) {
    const parsed = Number(fanout);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new RangeError('fanout must be a non-negative finite number.');
    }
    this.fanout = Math.trunc(parsed);
    return this.fanout;
  }

  setPacketLoss(rate) {
    const parsed = Number(rate);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
      throw new RangeError('packetLoss must be between 0 and 1.');
    }
    this.packetLoss = parsed;
    return this.packetLoss;
  }

  /**
   * Injects a versioned key/value state entry into `nodeId`.
   * Rejects stale or equal versions locally to guarantee monotonic progression.
   *
   * @param {number} nodeId
   * @param {string} key
   * @param {*} value
   * @param {number} [version]
   * @returns {boolean}
   */
  injectState(nodeId, key, value, version) {
    const node = this.getNode(nodeId);
    if (!node) return false;

    const normalizedKey = String(key ?? '').trim();
    if (!normalizedKey) return false;

    const prevNodeEntry = node.state.get(normalizedKey);
    const prevGlobalEntry = this.globalLatest.get(normalizedKey);
    const resolvedVersion =
      version === undefined || version === null
        ? Math.max(prevGlobalEntry?.version ?? 0, prevNodeEntry?.version ?? 0) + 1
        : Number(version);

    if (!Number.isFinite(resolvedVersion)) return false;
    if (prevNodeEntry && resolvedVersion <= prevNodeEntry.version) {
      return false;
    }

    node.state.set(normalizedKey, {
      value,
      version: resolvedVersion,
      originNodeId: node.id,
      updatedAtRound: this.round,
    });
    node.lastUpdatedRound = this.round;
    node.lastAction = 'seed';

    if (!prevGlobalEntry || resolvedVersion > prevGlobalEntry.version) {
      this.globalLatest.set(normalizedKey, {
        value,
        version: resolvedVersion,
        originNodeId: node.id,
        injectedAtRound: this.round,
      });
    }

    this.displayKey = normalizedKey;
    if (resolvedVersion >= this.latestVersion || this.latestKey === null) {
      this.latestKey = normalizedKey;
      this.latestVersion = this.globalLatest.get(normalizedKey).version;
    }

    if (this._isNodeConverged(node)) {
      node.lastInfectedRound = this.round;
    }

    if (this.round === 0 && this.history.length > 0) {
      this.history[0] = this._buildRoundSnapshot(0, 0, 0);
    }

    return true;
  }

  /**
   * Toggles network partition isolation for `nodeId`.
   * Partitioned nodes neither send nor receive gossip packets until healed.
   *
   * @param {number} nodeId
   * @returns {boolean} Current partitioned state (`false` if `nodeId` is invalid).
   */
  toggleNodePartition(nodeId) {
    const node = this.getNode(nodeId);
    if (!node) return false;
    node.partitioned = !node.partitioned;
    node.lastAction = node.partitioned ? 'partitioned' : 'recovered';
    return node.partitioned;
  }

  healAllPartitions() {
    let healed = 0;
    for (const node of this.nodes) {
      if (node.partitioned) {
        node.partitioned = false;
        node.lastAction = 'recovered';
        healed += 1;
      }
    }
    return healed;
  }

  _isNodeConverged(node, targetKey = null) {
    if (targetKey !== null && targetKey !== undefined) {
      const normalized = String(targetKey);
      const meta = this.globalLatest.get(normalized);
      if (!meta) return false;
      const entry = node.state.get(normalized);
      return Boolean(entry && entry.version === meta.version);
    }

    if (this.globalLatest.size === 0) return false;
    for (const [k, meta] of this.globalLatest.entries()) {
      const entry = node.state.get(k);
      if (!entry || entry.version !== meta.version) {
        return false;
      }
    }
    return true;
  }

  getInfectedCount(key = null) {
    if (this.nodeCount === 0 || this.globalLatest.size === 0) return 0;
    let count = 0;
    for (const node of this.nodes) {
      if (this._isNodeConverged(node, key)) {
        count += 1;
      }
    }
    return count;
  }

  /**
   * Returns fraction [0, 1] of nodes holding the latest state version(s).
   *
   * @param {string|null} [key=null]
   * @returns {number}
   */
  getConvergenceRatio(key = null) {
    if (this.nodeCount === 0) return 0;
    if (key !== null && key !== undefined) {
      if (!this.globalLatest.has(String(key))) return 0;
      return this.getInfectedCount(key) / this.nodeCount;
    }
    if (this.globalLatest.size === 0) return 0;
    return this.getInfectedCount() / this.nodeCount;
  }

  isConverged() {
    return this.globalLatest.size > 0 && this.getConvergenceRatio() === 1;
  }

  getNodeStatus(nodeId) {
    const node = this.getNode(nodeId);
    if (!node) return null;
    if (node.partitioned) return 'partitioned';
    if (this.globalLatest.size === 0) return 'idle';
    return this._isNodeConverged(node) ? 'infected' : 'stale';
  }

  _buildRoundSnapshot(roundSent, roundDelivered, roundDropped) {
    const activeCount = this.nodes.filter((n) => !n.partitioned).length;
    return {
      round: this.round,
      ratio: this.getConvergenceRatio(),
      infectedCount: this.getInfectedCount(),
      activeCount,
      partitionedCount: this.nodeCount - activeCount,
      roundMessagesSent: roundSent,
      roundMessagesDelivered: roundDelivered,
      roundMessagesDropped: roundDropped,
      totalMessagesSent: this.totalMessagesSent,
      totalMessagesDelivered: this.totalMessagesDelivered,
      totalMessagesDropped: this.totalMessagesDropped,
      mode: this.mode,
      fanout: this.fanout,
      packetLoss: this.packetLoss,
    };
  }

  _deliverTransfer(type, fromNode, toNode, sourceEntries, nextState, counters) {
    counters.sent += 1;
    fromNode.messagesSent += 1;
    const dropped = this.packetLoss > 0 && this.rng() < this.packetLoss;

    if (dropped) {
      counters.dropped += 1;
      toNode.messagesDropped += 1;
      return {
        id: `${this.round}-${type}-${fromNode.id}-${toNode.id}-${this.lastRoundMessages.length}`,
        round: this.round,
        type,
        from: fromNode.id,
        to: toNode.id,
        delivered: false,
        dropped: true,
        updatedKeys: [],
      };
    }

    counters.delivered += 1;
    toNode.messagesReceived += 1;
    const updatedKeys = mergeStateEntries(nextState, sourceEntries, this.round);
    if (updatedKeys.length > 0) {
      toNode.lastAction = `${type}-rx`;
      toNode.lastUpdatedRound = this.round;
    }

    return {
      id: `${this.round}-${type}-${fromNode.id}-${toNode.id}-${this.lastRoundMessages.length}`,
      round: this.round,
      type,
      from: fromNode.id,
      to: toNode.id,
      delivered: true,
      dropped: false,
      updatedKeys,
    };
  }

  /**
   * Advances the simulation by one synchronous epidemic gossip round.
   *
   * @returns {number} Convergence ratio [0, 1] after this round.
   */
  stepRound() {
    this.round += 1;
    this.lastRoundMessages = [];

    const snapshots = this.nodes.map((node) => Array.from(node.state.entries()));
    const nextStates = this.nodes.map((node) => {
      const cloned = new Map();
      for (const [k, entry] of node.state.entries()) {
        cloned.set(k, { ...entry });
      }
      return cloned;
    });

    for (const node of this.nodes) {
      node.lastAction = node.partitioned ? 'partitioned' : 'idle';
    }

    const activeNodes = this.nodes.filter((node) => !node.partitioned);
    const counters = { sent: 0, delivered: 0, dropped: 0 };

    if (activeNodes.length > 1 && this.fanout > 0) {
      for (const src of activeNodes) {
        const peers = activeNodes.filter((candidate) => candidate.id !== src.id);
        const targets = pickRandomPeers(peers, this.fanout, this.rng);
        const srcSnapshot = snapshots[src.id];

        for (const target of targets) {
          if ((this.mode === 'push' || this.mode === 'push-pull') && srcSnapshot.length > 0) {
            const msg = this._deliverTransfer(
              'push',
              src,
              target,
              srcSnapshot,
              nextStates[target.id],
              counters
            );
            this.lastRoundMessages.push(msg);
          }

          if (this.mode === 'pull' || this.mode === 'push-pull') {
            const targetSnapshot = snapshots[target.id];
            if (targetSnapshot.length > 0) {
              const msg = this._deliverTransfer(
                'pull',
                target,
                src,
                targetSnapshot,
                nextStates[src.id],
                counters
              );
              this.lastRoundMessages.push(msg);
            }
          }
        }
      }
    }

    for (let id = 0; id < this.nodeCount; id += 1) {
      const node = this.nodes[id];
      const wasConverged = this._isNodeConverged(node);
      node.state = nextStates[id];
      if (!wasConverged && this._isNodeConverged(node)) {
        node.lastInfectedRound = this.round;
      }
    }

    this.totalMessagesSent += counters.sent;
    this.totalMessagesDelivered += counters.delivered;
    this.totalMessagesDropped += counters.dropped;

    const snapshot = this._buildRoundSnapshot(
      counters.sent,
      counters.delivered,
      counters.dropped
    );
    this.history.push(snapshot);
    return snapshot.ratio;
  }

  /**
   * Executes gossip rounds until full cluster convergence or `maxRounds`.
   */
  runUntilConverged(maxRounds = 100) {
    const startRound = this.round;
    let steps = 0;
    while (!this.isConverged() && steps < maxRounds) {
      this.stepRound();
      steps += 1;
    }
    return {
      converged: this.isConverged(),
      roundsElapsed: steps,
      totalRounds: this.round,
      startRound,
      ratio: this.getConvergenceRatio(),
    };
  }

  getTelemetry() {
    const activeCount = this.nodes.filter((n) => !n.partitioned).length;
    return {
      round: this.round,
      nodeCount: this.nodeCount,
      fanout: this.fanout,
      mode: this.mode,
      packetLoss: this.packetLoss,
      convergenceRatio: this.getConvergenceRatio(),
      infectedCount: this.getInfectedCount(),
      activeCount,
      totalMessagesSent: this.totalMessagesSent,
      totalMessagesDelivered: this.totalMessagesDelivered,
      totalMessagesDropped: this.totalMessagesDropped,
      history: this.history.map((entry) => ({ ...entry })),
      lastRoundMessages: this.lastRoundMessages.map((msg) => ({
        ...msg,
        updatedKeys: msg.updatedKeys.slice(),
      })),
    };
  }
}

function createEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function buildNodeCard(node, status, telemetry, cluster, messageByTarget, messageBySource) {
  const activeKey = cluster.displayKey || cluster.latestKey;
  const totalKeys = cluster.globalLatest.size;
  const card = createEl('article', `node-card node-card--${status}`);
  card.dataset.nodeId = String(node.id);

  const rxMsgs = messageByTarget.get(node.id) || [];
  const txMsgs = messageBySource.get(node.id) || [];
  const hadUpdatedRx = rxMsgs.some((m) => m.delivered && m.updatedKeys.length > 0);
  const hadDroppedRx = rxMsgs.some((m) => m.dropped);
  const hadTx = txMsgs.length > 0;

  if (hadUpdatedRx) card.classList.add('is-pulsing-rx');
  else if (hadDroppedRx) card.classList.add('is-pulsing-drop');
  else if (hadTx) card.classList.add('is-pulsing-tx');

  const header = createEl('div', 'node-card__header');
  const titleWrap = createEl('div', 'node-card__title-wrap');
  const pulseIndicator = createEl('span', 'pulse-dot');
  pulseIndicator.setAttribute('aria-hidden', 'true');
  const title = createEl('strong', 'node-card__title', node.name);
  titleWrap.append(pulseIndicator, title);

  const statusLabel =
    status === 'partitioned'
      ? 'NET-SPLIT'
      : status === 'infected'
        ? 'INFECTED'
        : status === 'stale'
          ? 'STALE'
          : 'IDLE';
  const badge = createEl('span', 'node-card__badge', statusLabel);
  header.append(titleWrap, badge);

  const regionLine = createEl('div', 'node-card__region', node.region);

  const stateBox = createEl('div', 'node-card__state');
  const nodeEntry = activeKey ? node.state.get(activeKey) : null;
  const targetVersion = activeKey ? cluster.globalLatest.get(activeKey)?.version ?? 0 : 0;

  const versionRow = createEl('div', 'node-card__version-row');
  const versionText = nodeEntry
    ? `v${nodeEntry.version}${targetVersion > nodeEntry.version ? ` / v${targetVersion}` : ''}`
    : targetVersion > 0
      ? `v0 / v${targetVersion}`
      : 'v0';
  versionRow.append(
    createEl('span', 'node-card__key', activeKey || 'awaiting seed'),
    createEl('code', 'node-card__ver', versionText)
  );

  let syncedKeyCount = 0;
  for (const [k, meta] of cluster.globalLatest.entries()) {
    if (node.state.get(k)?.version === meta.version) syncedKeyCount += 1;
  }

  const valText = nodeEntry ? String(nodeEntry.value) : 'No state synced';
  const valLine = createEl(
    'div',
    'node-card__val',
    totalKeys > 1 ? `${valText} (${syncedKeyCount}/${totalKeys} keys)` : valText
  );
  stateBox.append(versionRow, valLine);

  const metaRow = createEl('div', 'node-card__telemetry');
  let pulseTagText = `TX ${node.messagesSent} · RX ${node.messagesReceived}`;
  if (hadUpdatedRx) {
    const rxType = rxMsgs.find((m) => m.delivered && m.updatedKeys.length > 0)?.type || 'push';
    pulseTagText = `${rxType.toUpperCase()} SYNC @ R${telemetry.round}`;
  } else if (hadDroppedRx) {
    pulseTagText = `PACKET LOST @ R${telemetry.round}`;
  } else if (node.lastAction === 'seed') {
    pulseTagText = 'SEED ORIGIN';
  }
  metaRow.textContent = pulseTagText;

  const actions = createEl('div', 'node-card__actions');
  const partBtn = createEl(
    'button',
    `btn-node ${node.partitioned ? 'btn-node--heal' : 'btn-node--split'}`,
    node.partitioned ? 'Heal Link' : 'Partition'
  );
  partBtn.type = 'button';
  partBtn.dataset.action = 'toggle-partition';
  partBtn.dataset.nodeId = String(node.id);

  const seedHereBtn = createEl('button', 'btn-node btn-node--inject', 'Inject');
  seedHereBtn.type = 'button';
  seedHereBtn.dataset.action = 'inject-node';
  seedHereBtn.dataset.nodeId = String(node.id);

  actions.append(partBtn, seedHereBtn);
  card.append(header, regionLine, stateBox, metaRow, actions);
  return card;
}

function renderConvergenceSvg(chartSvg, chartSummary, telemetry) {
  chartSvg.replaceChildren();
  const width = 640;
  const height = 240;
  const pad = { top: 20, right: 24, bottom: 34, left: 46 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const defs = createSvgEl('defs');
  const grad = createSvgEl('linearGradient', {
    id: 'gossip-area-grad',
    x1: '0',
    y1: '0',
    x2: '0',
    y2: '1',
  });
  grad.append(
    createSvgEl('stop', { offset: '0%', 'stop-color': '#34d399', 'stop-opacity': '0.38' }),
    createSvgEl('stop', { offset: '100%', 'stop-color': '#06b6d4', 'stop-opacity': '0.02' })
  );
  defs.appendChild(grad);
  chartSvg.appendChild(defs);

  const history = telemetry.history;
  const maxRound = Math.max(4, history[history.length - 1]?.round ?? 0);
  const maxRoundMsgs = Math.max(1, ...history.map((h) => h.roundMessagesSent || 0));

  const xFor = (r) => pad.left + (r / maxRound) * plotW;
  const yFor = (ratio) => pad.top + (1 - ratio) * plotH;

  for (const tick of [0, 0.25, 0.5, 0.75, 1]) {
    const y = yFor(tick);
    chartSvg.appendChild(
      createSvgEl('line', {
        x1: pad.left,
        y1: y,
        x2: width - pad.right,
        y2: y,
        class: 'chart-gridline',
      })
    );
    const label = createSvgEl('text', {
      x: pad.left - 8,
      y: y + 4,
      'text-anchor': 'end',
      class: 'chart-axis-text',
    });
    label.textContent = `${Math.round(tick * 100)}%`;
    chartSvg.appendChild(label);
  }

  const targetRound = getTheoreticalTargetRounds(telemetry.nodeCount, telemetry.fanout);
  if (targetRound > 0 && targetRound <= maxRound) {
    const tx = xFor(targetRound);
    chartSvg.appendChild(
      createSvgEl('line', {
        x1: tx,
        y1: pad.top,
        x2: tx,
        y2: pad.top + plotH,
        class: 'chart-ologn-line',
      })
    );
    const tLabel = createSvgEl('text', {
      x: Math.min(tx + 4, width - pad.right - 88),
      y: pad.top - 6,
      class: 'chart-ologn-label',
    });
    tLabel.textContent = `O(log N) ≈ R${targetRound}`;
    chartSvg.appendChild(tLabel);
  }

  const barWidth = Math.max(4, Math.min(18, (plotW / (maxRound + 1)) * 0.45));
  for (const point of history) {
    if (!point.roundMessagesSent) continue;
    const barH = (point.roundMessagesSent / maxRoundMsgs) * (plotH * 0.24);
    const bx = xFor(point.round) - barWidth / 2;
    const by = pad.top + plotH - barH;
    chartSvg.appendChild(
      createSvgEl('rect', {
        x: bx.toFixed(1),
        y: by.toFixed(1),
        width: barWidth.toFixed(1),
        height: barH.toFixed(1),
        rx: '2',
        class: 'chart-traffic-bar',
      })
    );
  }

  if (history.length > 0) {
    const linePoints = history.map((pt) => `${xFor(pt.round).toFixed(1)},${yFor(pt.ratio).toFixed(1)}`);
    const firstX = xFor(history[0].round).toFixed(1);
    const lastX = xFor(history[history.length - 1].round).toFixed(1);
    const baseY = (pad.top + plotH).toFixed(1);

    chartSvg.appendChild(
      createSvgEl('polygon', {
        points: `${firstX},${baseY} ${linePoints.join(' ')} ${lastX},${baseY}`,
        fill: 'url(#gossip-area-grad)',
      })
    );

    chartSvg.appendChild(
      createSvgEl('polyline', {
        points: linePoints.join(' '),
        class: 'chart-line',
      })
    );

    for (const pt of history) {
      const dot = createSvgEl('circle', {
        cx: xFor(pt.round).toFixed(1),
        cy: yFor(pt.ratio).toFixed(1),
        r: pt.ratio === 1 ? '4.5' : '3.5',
        class: pt.ratio === 1 ? 'chart-dot is-converged' : 'chart-dot',
      });
      const tip = createSvgEl('title');
      tip.textContent = `Round ${pt.round}: ${(pt.ratio * 100).toFixed(1)}% converged (${pt.roundMessagesDelivered} ok, ${pt.roundMessagesDropped} dropped)`;
      dot.appendChild(tip);
      chartSvg.appendChild(dot);
    }
  }

  const xTickStep = Math.max(1, Math.ceil(maxRound / 8));
  for (let r = 0; r <= maxRound; r += xTickStep) {
    const xLabel = createSvgEl('text', {
      x: xFor(r).toFixed(1),
      y: height - 10,
      'text-anchor': 'middle',
      class: 'chart-axis-text',
    });
    xLabel.textContent = `R${r}`;
    chartSvg.appendChild(xLabel);
  }

  if (chartSummary) {
    const last = history[history.length - 1];
    chartSummary.textContent =
      last && last.round > 0
        ? `R${last.round} · ${(last.ratio * 100).toFixed(1)}% converged`
        : 'Awaiting gossip rounds';
  }
}

function initGossipSimulatorUI() {
  const clusterSizeSlider = document.getElementById('cluster-size-slider');
  const clusterSizeValue = document.getElementById('cluster-size-value');
  const fanoutSlider = document.getElementById('fanout-slider');
  const fanoutValue = document.getElementById('fanout-value');
  const packetLossSlider = document.getElementById('packet-loss-slider');
  const packetLossValue = document.getElementById('packet-loss-value');
  const modeButtons = Array.from(document.querySelectorAll('[data-gossip-mode]'));
  const seedNodeSelect = document.getElementById('seed-node-select');
  const stateKeyInput = document.getElementById('state-key-input');
  const stateValueInput = document.getElementById('state-value-input');
  const presetButtons = Array.from(document.querySelectorAll('[data-preset-idx]'));

  const injectBtn = document.getElementById('inject-btn');
  const stepBtn = document.getElementById('step-btn');
  const autoBtn = document.getElementById('auto-btn');
  const convergeBtn = document.getElementById('converge-btn');
  const healBtn = document.getElementById('heal-btn');
  const resetBtn = document.getElementById('reset-btn');

  const roundStatEl = document.getElementById('stat-round');
  const convergenceStatEl = document.getElementById('stat-convergence');
  const logBoundStatEl = document.getElementById('stat-log-bound');
  const trafficStatEl = document.getElementById('stat-traffic');

  const infectionMeterTrack = document.getElementById('infection-meter-track');
  const infectionMeterFill = document.getElementById('infection-meter-fill');
  const infectionMeterLabel = document.getElementById('infection-meter-label');
  const infectionStatePill = document.getElementById('infection-state-pill');
  const deliveryMeterTrack = document.getElementById('delivery-meter-track');
  const deliveryMeterFill = document.getElementById('delivery-meter-fill');
  const deliveryMeterLabel = document.getElementById('delivery-meter-label');
  const activeKeyReadout = document.getElementById('active-key-readout');

  const topologyStage = document.getElementById('topology-stage');
  const pulseOverlay = document.getElementById('pulse-overlay');
  const nodeGrid = document.getElementById('node-grid');
  const chartSvg = document.getElementById('convergence-chart');
  const chartSummary = document.getElementById('chart-summary');
  const roundLogBody = document.getElementById('round-log-body');

  if (!nodeGrid || !chartSvg) return;

  let currentMode = 'push-pull';
  let autoTimer = null;
  let pulseClearTimer = null;
  let cluster = null;

  const stopAutoRun = () => {
    if (autoTimer !== null) {
      window.clearInterval(autoTimer);
      autoTimer = null;
    }
    if (autoBtn) {
      autoBtn.textContent = 'Auto-Gossip';
      autoBtn.classList.remove('is-running');
    }
  };

  const clearPulses = () => {
    if (pulseClearTimer !== null) {
      window.clearTimeout(pulseClearTimer);
      pulseClearTimer = null;
    }
    if (pulseOverlay) {
      pulseOverlay.replaceChildren();
    }
  };

  const syncSeedSelect = () => {
    if (!seedNodeSelect || !cluster) return;
    const prevValue = seedNodeSelect.value;
    seedNodeSelect.replaceChildren();
    for (const node of cluster.nodes) {
      const opt = createEl('option', '', `${node.name} (${node.region})`);
      opt.value = String(node.id);
      seedNodeSelect.appendChild(opt);
    }
    const parsedPrev = prevValue !== '' ? Number(prevValue) : NaN;
    if (Number.isInteger(parsedPrev) && parsedPrev >= 0 && parsedPrev < cluster.nodeCount) {
      seedNodeSelect.value = String(parsedPrev);
    } else if (cluster.nodeCount > 0) {
      seedNodeSelect.value = '0';
    }
  };

  const updateControlReadouts = () => {
    if (clusterSizeSlider && clusterSizeValue) {
      clusterSizeValue.textContent = `${clusterSizeSlider.value} nodes`;
    }
    if (fanoutSlider && fanoutValue) {
      const f = Number(fanoutSlider.value);
      fanoutValue.textContent = `${f} ${f === 1 ? 'peer' : 'peers'}/round`;
    }
    if (packetLossSlider && packetLossValue) {
      packetLossValue.textContent = `${packetLossSlider.value}%`;
    }
    for (const btn of modeButtons) {
      const isSelected = btn.dataset.gossipMode === currentMode;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    }
  };

  const renderMetersAndStats = (telemetry) => {
    const pct = telemetry.convergenceRatio * 100;
    const targetRounds = getTheoreticalTargetRounds(telemetry.nodeCount, telemetry.fanout);

    if (roundStatEl) roundStatEl.textContent = String(telemetry.round);
    if (convergenceStatEl) convergenceStatEl.textContent = `${pct.toFixed(1)}%`;
    if (logBoundStatEl) {
      const logVal = telemetry.nodeCount > 0 ? Math.log2(telemetry.nodeCount).toFixed(1) : '0.0';
      logBoundStatEl.textContent = `~${targetRounds} rounds (log₂ ${telemetry.nodeCount} = ${logVal})`;
    }
    if (trafficStatEl) {
      trafficStatEl.textContent = `${telemetry.totalMessagesDelivered} ok / ${telemetry.totalMessagesDropped} drop`;
    }

    if (infectionMeterFill) {
      infectionMeterFill.style.width = `${pct.toFixed(1)}%`;
    }
    if (infectionMeterTrack) {
      infectionMeterTrack.setAttribute('aria-valuenow', pct.toFixed(1));
    }
    if (infectionMeterLabel) {
      infectionMeterLabel.textContent = `${telemetry.infectedCount} / ${telemetry.nodeCount} nodes synchronized (${pct.toFixed(1)}%)`;
    }
    if (infectionStatePill) {
      const partitionedCount = telemetry.nodeCount - telemetry.activeCount;
      infectionStatePill.className = 'status-pill';
      if (cluster.globalLatest.size === 0) {
        infectionStatePill.textContent = 'IDLE';
        infectionStatePill.classList.add('is-idle');
      } else if (telemetry.convergenceRatio === 1) {
        infectionStatePill.textContent = 'CONVERGED';
        infectionStatePill.classList.add('is-converged');
      } else if (partitionedCount > 0 && telemetry.infectedCount === telemetry.activeCount) {
        infectionStatePill.textContent = 'PARTITION STALLED';
        infectionStatePill.classList.add('is-partitioned');
      } else {
        infectionStatePill.textContent = 'DISSEMINATING';
        infectionStatePill.classList.add('is-disseminating');
      }
    }

    const totalSent = telemetry.totalMessagesSent;
    const deliveryRate = totalSent > 0 ? (telemetry.totalMessagesDelivered / totalSent) * 100 : 100;
    if (deliveryMeterFill) {
      deliveryMeterFill.style.width = `${deliveryRate.toFixed(1)}%`;
    }
    if (deliveryMeterTrack) {
      deliveryMeterTrack.setAttribute('aria-valuenow', deliveryRate.toFixed(1));
    }
    if (deliveryMeterLabel) {
      deliveryMeterLabel.textContent =
        totalSent > 0
          ? `${deliveryRate.toFixed(1)}% delivered (${telemetry.totalMessagesDelivered} / ${totalSent} packets, ${telemetry.totalMessagesDropped} lost)`
          : '100.0% link readiness (no packets sent yet)';
    }

    if (activeKeyReadout) {
      const focusedKey = cluster.displayKey || cluster.latestKey;
      if (focusedKey && cluster.globalLatest.has(focusedKey)) {
        const meta = cluster.globalLatest.get(focusedKey);
        const keyCount = cluster.globalLatest.size;
        const suffix = keyCount > 1 ? ` · ${keyCount} tracked keys` : '';
        activeKeyReadout.textContent = `${focusedKey} = ${String(meta.value)} (v${meta.version})${suffix}`;
      } else {
        activeKeyReadout.textContent = 'No cluster state injected yet';
      }
    }
  };

  const renderNodeGrid = (telemetry) => {
    const messageByTarget = new Map();
    const messageBySource = new Map();
    for (const msg of telemetry.lastRoundMessages) {
      if (!messageByTarget.has(msg.to)) messageByTarget.set(msg.to, []);
      messageByTarget.get(msg.to).push(msg);
      if (!messageBySource.has(msg.from)) messageBySource.set(msg.from, []);
      messageBySource.get(msg.from).push(msg);
    }

    nodeGrid.replaceChildren();
    for (const node of cluster.nodes) {
      const status = cluster.getNodeStatus(node.id);
      nodeGrid.appendChild(
        buildNodeCard(node, status, telemetry, cluster, messageByTarget, messageBySource)
      );
    }
  };

  const renderMessagePulses = (telemetry) => {
    if (!pulseOverlay || !topologyStage) return;
    clearPulses();

    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    const messages = telemetry.lastRoundMessages;
    if (!messages || messages.length === 0) return;

    const stageRect = topologyStage.getBoundingClientRect();
    if (stageRect.width === 0 || stageRect.height === 0) return;

    pulseOverlay.setAttribute('viewBox', `0 0 ${stageRect.width} ${stageRect.height}`);

    const coords = new Map();
    for (const card of nodeGrid.querySelectorAll('[data-node-id]')) {
      const rect = card.getBoundingClientRect();
      coords.set(Number(card.dataset.nodeId), {
        x: rect.left - stageRect.left + rect.width / 2,
        y: rect.top - stageRect.top + rect.height / 2,
      });
    }

    const activeSample = messages.slice(0, 36);
    for (const msg of activeSample) {
      const fromPt = coords.get(msg.from);
      const toPt = coords.get(msg.to);
      if (!fromPt || !toPt) continue;

      const kind = msg.dropped
        ? 'dropped'
        : msg.updatedKeys.length > 0
          ? `${msg.type}-infect`
          : msg.type;

      pulseOverlay.appendChild(
        createSvgEl('line', {
          x1: fromPt.x.toFixed(1),
          y1: fromPt.y.toFixed(1),
          x2: toPt.x.toFixed(1),
          y2: toPt.y.toFixed(1),
          class: `gossip-beam gossip-beam--${kind}`,
        })
      );

      const dot = createSvgEl('circle', {
        r: msg.updatedKeys.length > 0 ? '5' : '3.5',
        class: `gossip-pulse-dot gossip-pulse-dot--${kind}`,
      });
      dot.style.setProperty('--from-x', `${fromPt.x.toFixed(1)}px`);
      dot.style.setProperty('--from-y', `${fromPt.y.toFixed(1)}px`);
      dot.style.setProperty('--to-x', `${toPt.x.toFixed(1)}px`);
      dot.style.setProperty('--to-y', `${toPt.y.toFixed(1)}px`);
      pulseOverlay.appendChild(dot);
    }

    pulseClearTimer = window.setTimeout(() => {
      pulseOverlay.replaceChildren();
    }, 950);
  };

  const renderRoundLog = (telemetry) => {
    if (!roundLogBody) return;
    roundLogBody.replaceChildren();
    const recent = telemetry.history.slice(-12).reverse();
    for (const item of recent) {
      const tr = createEl('tr');
      tr.append(
        createEl('td', 'mono', `R${item.round}`),
        createEl('td', '', item.mode),
        createEl('td', 'mono', `${(item.ratio * 100).toFixed(1)}%`),
        createEl('td', 'mono', String(item.roundMessagesSent)),
        createEl('td', 'mono', String(item.roundMessagesDropped))
      );
      roundLogBody.appendChild(tr);
    }
  };

  const renderAll = (animatePulses = false) => {
    updateControlReadouts();
    const telemetry = cluster.getTelemetry();
    renderMetersAndStats(telemetry);
    renderNodeGrid(telemetry);
    renderConvergenceSvg(chartSvg, chartSummary, telemetry);
    renderRoundLog(telemetry);
    if (animatePulses) {
      renderMessagePulses(telemetry);
    } else {
      clearPulses();
    }
  };

  const createClusterFromControls = (autoSeed = true) => {
    stopAutoRun();
    const count = Number(clusterSizeSlider?.value ?? 12);
    const fanout = Number(fanoutSlider?.value ?? 3);
    const loss = Number(packetLossSlider?.value ?? 0) / 100;
    cluster = new GamingEsportsHubGossipCluster(count, fanout, {
      mode: currentMode,
      packetLoss: loss,
    });
    syncSeedSelect();
    if (autoSeed && count > 0) {
      const key = stateKeyInput?.value.trim() || PRESET_STATES[0].key;
      const val = stateValueInput?.value.trim() || PRESET_STATES[0].value;
      const seedId = Number(seedNodeSelect?.value ?? 0);
      cluster.injectState(seedId, key, val, 1);
    }
    renderAll(false);
  };

  const injectAtNode = (targetNodeId) => {
    if (!cluster || cluster.nodeCount === 0) return;
    const key = stateKeyInput?.value.trim() || PRESET_STATES[0].key;
    const val = stateValueInput?.value.trim() || PRESET_STATES[0].value;
    const currentGlobalVer = cluster.globalLatest.get(key)?.version ?? 0;
    cluster.injectState(targetNodeId, key, val, currentGlobalVer + 1);
    renderAll(false);
  };

  clusterSizeSlider?.addEventListener('input', () => {
    createClusterFromControls(true);
  });

  fanoutSlider?.addEventListener('input', () => {
    if (!cluster) return;
    cluster.setFanout(Number(fanoutSlider.value));
    renderAll(false);
  });

  packetLossSlider?.addEventListener('input', () => {
    if (!cluster) return;
    cluster.setPacketLoss(Number(packetLossSlider.value) / 100);
    renderAll(false);
  });

  for (const btn of modeButtons) {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.gossipMode;
      if (!mode || !VALID_MODES.has(mode)) return;
      currentMode = mode;
      cluster?.setMode(mode);
      renderAll(false);
    });
  }

  for (const btn of presetButtons) {
    btn.addEventListener('click', () => {
      const preset = PRESET_STATES[Number(btn.dataset.presetIdx)];
      if (!preset) return;
      if (stateKeyInput) stateKeyInput.value = preset.key;
      if (stateValueInput) stateValueInput.value = preset.value;
    });
  }

  injectBtn?.addEventListener('click', () => {
    const nodeId = Number(seedNodeSelect?.value ?? 0);
    injectAtNode(nodeId);
  });

  stepBtn?.addEventListener('click', () => {
    if (!cluster) return;
    cluster.stepRound();
    renderAll(true);
  });

  autoBtn?.addEventListener('click', () => {
    if (!cluster) return;
    if (autoTimer !== null) {
      stopAutoRun();
      return;
    }
    if (cluster.globalLatest.size === 0) {
      injectAtNode(Number(seedNodeSelect?.value ?? 0));
    }
    autoBtn.textContent = 'Pause Gossip';
    autoBtn.classList.add('is-running');
    let autoSteps = 0;
    autoTimer = window.setInterval(() => {
      autoSteps += 1;
      cluster.stepRound();
      renderAll(true);
      if (cluster.isConverged() || autoSteps >= 100) {
        stopAutoRun();
      }
    }, 650);
  });

  convergeBtn?.addEventListener('click', () => {
    if (!cluster) return;
    stopAutoRun();
    if (cluster.globalLatest.size === 0) {
      injectAtNode(Number(seedNodeSelect?.value ?? 0));
    }
    cluster.runUntilConverged(64);
    renderAll(true);
  });

  healBtn?.addEventListener('click', () => {
    if (!cluster) return;
    cluster.healAllPartitions();
    renderAll(false);
  });

  resetBtn?.addEventListener('click', () => {
    createClusterFromControls(true);
  });

  nodeGrid.addEventListener('click', (event) => {
    const actionBtn = event.target.closest('[data-action]');
    if (actionBtn) {
      const id = Number(actionBtn.dataset.nodeId);
      if (actionBtn.dataset.action === 'toggle-partition') {
        cluster.toggleNodePartition(id);
        renderAll(false);
      } else if (actionBtn.dataset.action === 'inject-node') {
        injectAtNode(id);
      }
      return;
    }

    const card = event.target.closest('[data-node-id]');
    if (card) {
      cluster.toggleNodePartition(Number(card.dataset.nodeId));
      renderAll(false);
    }
  });

  createClusterFromControls(true);
}

if (typeof document !== 'undefined') {
  initGossipSimulatorUI();
}
