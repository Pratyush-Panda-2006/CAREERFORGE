/** A deterministic, in-memory Raft-style cluster simulator for consensus demos. */
export class SaasLaunchpadRaftCluster {
  #nodes;

  #partitions = null;

  #messages = [];

  #messageSequence = 0;

  constructor({ nodeCount = 5, electionTimeoutMin = 250, electionTimeoutMax = 450, random = Math.random } = {}) {
    if (!Number.isInteger(nodeCount) || nodeCount < 1) throw new RangeError('nodeCount must be a positive integer.');
    if (!Number.isFinite(electionTimeoutMin) || electionTimeoutMin <= 0
      || !Number.isFinite(electionTimeoutMax) || electionTimeoutMax < electionTimeoutMin) {
      throw new RangeError('Election timeout bounds must be positive and max must be at least min.');
    }
    if (typeof random !== 'function') throw new TypeError('random must be a function.');
    this.nodeCount = nodeCount;
    this.quorumSize = Math.floor(nodeCount / 2) + 1;
    this.electionTimeoutMin = electionTimeoutMin;
    this.electionTimeoutMax = electionTimeoutMax;
    this.random = random;
    this.term = 0;
    this.commitIndex = -1;
    this.lastElection = null;
    this.#nodes = Array.from({ length: nodeCount }, (_, index) => ({
      id: `node-${index + 1}`,
      role: 'Follower',
      term: 0,
      alive: true,
      votedFor: null,
      log: [],
      commitIndex: -1,
      elapsedSinceHeartbeat: 0,
      electionTimeout: this.#randomTimeout(),
    }));
  }

  #randomTimeout() {
    return Math.floor(this.random() * (this.electionTimeoutMax - this.electionTimeoutMin + 1))
      + this.electionTimeoutMin;
  }

  get nodes() {
    return this.#nodes.map((node) => Object.freeze({
      ...node,
      log: Object.freeze(node.log.map((entry) => Object.freeze({ ...entry }))),
    }));
  }

  get messages() {
    return Object.freeze(this.#messages.map((message) => Object.freeze({ ...message })));
  }

  get leaders() {
    return this.#nodes.filter((node) => node.alive && node.role === 'Leader').map((node) => node.id);
  }

  #node(nodeId) {
    return this.#nodes.find((node) => node.id === nodeId) ?? null;
  }

  #emit(type, from, to, detail = '') {
    this.#messages.push({ id: ++this.#messageSequence, type, from, to, detail, at: Date.now() });
    if (this.#messages.length > 60) this.#messages.shift();
  }

  #samePartition(leftId, rightId) {
    if (!this.#partitions) return true;
    const leftGroup = this.#partitions.get(leftId) ?? `isolated:${leftId}`;
    const rightGroup = this.#partitions.get(rightId) ?? `isolated:${rightId}`;
    return leftGroup === rightGroup;
  }

  #reachableAlive(nodeId) {
    return this.#nodes.filter((node) => node.alive && this.#samePartition(nodeId, node.id));
  }

  #isLogAtLeastAsFresh(candidate, voter) {
    const candidateLast = candidate.log.at(-1);
    const voterLast = voter.log.at(-1);
    const candidateTerm = candidateLast?.term ?? 0;
    const voterTerm = voterLast?.term ?? 0;
    if (candidateTerm !== voterTerm) return candidateTerm > voterTerm;
    return candidate.log.length >= voter.log.length;
  }

  /** Start a new term and request votes from all live nodes in the candidate's partition. */
  startElection(nodeId) {
    const candidate = this.#node(nodeId);
    if (!candidate || !candidate.alive) return false;
    this.term = Math.max(this.term, candidate.term) + 1;
    const term = this.term;
    const reachable = this.#reachableAlive(nodeId);
    candidate.role = 'Candidate';
    candidate.term = term;
    candidate.votedFor = nodeId;
    candidate.elapsedSinceHeartbeat = 0;
    candidate.electionTimeout = this.#randomTimeout();
    let votes = 1;
    for (const peer of reachable) {
      if (peer.id === nodeId) continue;
      if (peer.term < term) {
        peer.term = term;
        peer.votedFor = null;
        if (peer.role === 'Leader') peer.role = 'Follower';
      }
      this.#emit('vote-request', nodeId, peer.id, `term ${term}`);
      const upToDate = this.#isLogAtLeastAsFresh(candidate, peer);
      const granted = peer.term === term && upToDate && (peer.votedFor === null || peer.votedFor === nodeId);
      if (granted) {
        peer.votedFor = nodeId;
        peer.role = 'Follower';
        peer.elapsedSinceHeartbeat = 0;
        peer.electionTimeout = this.#randomTimeout();
        votes += 1;
      }
      this.#emit(granted ? 'vote-granted' : 'vote-denied', peer.id, nodeId, `term ${term}`);
    }
    const won = votes >= this.quorumSize;
    this.lastElection = Object.freeze({ candidateId: nodeId, term, votes, quorum: this.quorumSize, won });
    if (won) {
      reachable.forEach((node) => {
        node.role = node.id === nodeId ? 'Leader' : 'Follower';
        node.term = term;
        node.votedFor = nodeId;
        if (node.id !== nodeId) node.elapsedSinceHeartbeat = 0;
      });
      this.#emit('leader-elected', nodeId, nodeId, `${votes}/${this.quorumSize} votes`);
    }
    return won;
  }

  /** Send heartbeat RPCs from each leader; return one summary per leader partition. */
  sendHeartbeats() {
    const summaries = [];
    for (const leaderId of this.leaders) {
      const leader = this.#node(leaderId);
      const reachable = this.#reachableAlive(leaderId);
      let acknowledgements = 1;
      for (const peer of reachable) {
        if (peer.id === leaderId) continue;
        this.#emit('heartbeat', leaderId, peer.id, `term ${leader.term}`);
        if (peer.term <= leader.term) {
          peer.term = leader.term;
          peer.role = 'Follower';
          peer.votedFor = leaderId;
          peer.elapsedSinceHeartbeat = 0;
          acknowledgements += 1;
        }
      }
      summaries.push(Object.freeze({ leaderId, acknowledgements, quorum: acknowledgements >= this.quorumSize }));
    }
    return summaries;
  }

  /** Advance simulated time and start elections for followers whose randomized timeout expires. */
  advanceTime(milliseconds) {
    if (!Number.isFinite(milliseconds) || milliseconds < 0) throw new RangeError('Elapsed time must be non-negative.');
    const elections = [];
    for (const node of this.#nodes) {
      if (!node.alive || node.role === 'Leader') continue;
      node.elapsedSinceHeartbeat += milliseconds;
      if (node.elapsedSinceHeartbeat >= node.electionTimeout) {
        node.elapsedSinceHeartbeat %= node.electionTimeout;
        const won = this.startElection(node.id);
        elections.push(Object.freeze({ nodeId: node.id, won, ...this.lastElection }));
      }
    }
    return elections;
  }

  /** Append a command and commit it only when a majority acknowledges AppendEntries. */
  replicateLog(command) {
    const leader = this.#nodes.find((node) => node.alive && node.role === 'Leader');
    if (!leader) return Object.freeze({ committed: false, index: -1, acknowledgements: 0, reason: 'no-leader' });
    const reachable = this.#reachableAlive(leader.id);
    const index = leader.log.length;
    const entry = { term: leader.term, command: String(command) };
    leader.log.push(entry);
    let acknowledgements = 1;
    for (const peer of reachable) {
      if (peer.id === leader.id) continue;
      this.#emit('append-entries', leader.id, peer.id, `index ${index}`);
        // AppendEntries repairs any divergent suffix and catches lagging followers up.
        peer.log = leader.log.map((logEntry) => ({ ...logEntry }));
      peer.term = leader.term;
      peer.role = 'Follower';
      peer.votedFor = leader.id;
      acknowledgements += 1;
    }
    const committed = acknowledgements >= this.quorumSize;
    if (committed) {
      this.commitIndex = index;
      reachable.forEach((node) => { node.commitIndex = index; });
      this.#emit('commit', leader.id, leader.id, `index ${index}`);
    }
    return Object.freeze({ committed, index, acknowledgements, reason: committed ? 'quorum' : 'no-quorum' });
  }

  /** Stop a node and attempt an election immediately if it was the current leader. */
  handleNodeFailure(nodeId) {
    const node = this.#node(nodeId);
    if (!node || !node.alive) return null;
    const wasLeader = node.role === 'Leader';
    node.alive = false;
    node.role = 'Offline';
    node.votedFor = null;
    this.#emit('node-failed', nodeId, nodeId, wasLeader ? 'leader failure' : 'node failure');
    if (!wasLeader) return null;
    const replacement = this.#reachableAlive(nodeId).find((candidate) => candidate.id !== nodeId);
    if (!replacement) return null;
    return this.startElection(replacement.id) ? replacement.id : null;
  }

  recoverNode(nodeId) {
    const node = this.#node(nodeId);
    if (!node || node.alive) return false;
    node.alive = true;
    node.role = 'Follower';
    node.term = this.term;
    node.votedFor = null;
    node.elapsedSinceHeartbeat = 0;
    node.electionTimeout = this.#randomTimeout();
    const leader = this.#nodes.find((entry) => entry.alive && entry.role === 'Leader' && this.#samePartition(entry.id, nodeId));
    if (leader) {
      node.log = leader.log.map((entry) => ({ ...entry }));
      node.commitIndex = leader.commitIndex;
      node.votedFor = leader.id;
    }
    this.#emit('node-recovered', nodeId, nodeId, `term ${node.term}`);
    return true;
  }

  setNetworkPartition(groups) {
    if (!Array.isArray(groups) || groups.some((group) => !Array.isArray(group) || group.length === 0)) {
      throw new TypeError('Network partitions must be a list of non-empty node-id groups.');
    }
    const membership = new Map();
    groups.forEach((group, groupIndex) => group.forEach((nodeId) => {
      if (!this.#node(nodeId)) throw new RangeError(`Unknown node: ${nodeId}`);
      if (membership.has(nodeId)) throw new TypeError(`Node ${nodeId} appears in more than one partition.`);
      membership.set(nodeId, `group-${groupIndex}`);
    }));
    this.#partitions = membership;
    this.#emit('network-partition', 'cluster', 'cluster', `${groups.length} partitions`);
    return true;
  }

  healNetwork() {
    this.#partitions = null;
    this.#emit('network-healed', 'cluster', 'cluster', 'all links restored');
    return true;
  }

  randomizeElectionTimeouts() {
    this.#nodes.forEach((node) => {
      node.electionTimeout = this.#randomTimeout();
      node.elapsedSinceHeartbeat = 0;
    });
    return this.nodes.map(({ id, electionTimeout }) => ({ id, electionTimeout }));
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const cluster = new SaasLaunchpadRaftCluster({ nodeCount: 5, electionTimeoutMin: 2600, electionTimeoutMax: 4400 });
  let partitioned = false;
  let lastMessageId = 0;
  const commandPalette = ['publish docs v2.4.1', 'refresh search index', 'rotate API credentials', 'rebuild SDK snippets'];
  let commandCursor = 0;

  cluster.startElection('node-1');

  const renderMessages = () => {
    const messages = cluster.messages;
    const fresh = messages.filter((message) => message.id > lastMessageId);
    if (fresh.length) lastMessageId = fresh.at(-1).id;
    if (!fresh.length) return;
    fresh.forEach((message) => {
      const item = document.createElement('article');
      item.className = `message-packet ${message.type}`;
      const type = document.createElement('span');
      type.textContent = message.type.replaceAll('-', ' ');
      const route = document.createElement('strong');
      route.textContent = `${message.from} → ${message.to}`;
      const detail = document.createElement('small');
      detail.textContent = message.detail;
      item.append(type, route, detail);
      $('message-feed').prepend(item);
    });
    while ($('message-feed').children.length > 7) $('message-feed').lastElementChild.remove();
  };

  const render = () => {
    const nodes = cluster.nodes;
    $('cluster-term').textContent = String(cluster.term).padStart(2, '0');
    $('quorum-value').textContent = `${cluster.quorumSize} / ${cluster.nodeCount}`;
    $('commit-index').textContent = cluster.commitIndex < 0 ? '—' : String(cluster.commitIndex);
    $('partition-toggle').textContent = partitioned ? 'Heal network' : 'Partition network';
    $('partition-toggle').classList.toggle('partition-active', partitioned);
    $('cluster-grid').replaceChildren(...nodes.map((node) => {
      const card = document.createElement('article');
      card.className = `node-card ${node.role.toLowerCase()}${node.alive ? '' : ' offline'}`;
      const top = document.createElement('div');
      top.className = 'node-card-top';
      const id = document.createElement('strong');
      id.textContent = node.id;
      const role = document.createElement('span');
      role.className = 'role-pill';
      role.textContent = node.role;
      top.append(id, role);
      const nodeMeta = document.createElement('div');
      nodeMeta.className = 'node-meta';
      nodeMeta.innerHTML = `<span>TERM</span><b>${node.term}</b><span>LOG</span><b>${node.log.length}</b><span>TIMEOUT</span><b>${node.electionTimeout}ms</b>`;
      const logLine = document.createElement('p');
      logLine.className = 'node-log';
      logLine.textContent = node.log.length ? node.log.at(-1).command : 'Waiting for committed entries';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'node-action';
      button.textContent = node.alive ? '✕ Stop node' : '↻ Recover node';
      button.addEventListener('click', () => {
        if (node.alive) cluster.handleNodeFailure(node.id);
        else cluster.recoverNode(node.id);
        renderMessages();
        render();
      });
      card.append(top, nodeMeta, logLine, button);
      return card;
    }));
    renderMessages();
  };

  $('elect-node').addEventListener('click', () => {
    const candidate = cluster.nodes.find((node) => node.alive)?.id;
    const won = candidate ? cluster.startElection(candidate) : false;
    const election = cluster.lastElection;
    $('action-status').textContent = election
      ? `${election.candidateId} received ${election.votes}/${election.quorum} votes · ${won ? 'elected leader' : 'no quorum'}`
      : 'No available node can start an election';
    render();
  });
  $('send-heartbeats').addEventListener('click', () => {
    const summaries = cluster.sendHeartbeats();
    const availableQuorum = summaries.some((summary) => summary.quorum);
    $('action-status').textContent = summaries.length
      ? `${summaries.length} leader heartbeat${summaries.length === 1 ? '' : 's'} sent · ${availableQuorum ? 'quorum reachable' : 'no majority acknowledgement'}`
      : 'No active leader to send heartbeats';
    render();
  });
  $('partition-toggle').addEventListener('click', () => {
    if (partitioned) {
      cluster.healNetwork();
      partitioned = false;
      $('action-status').textContent = 'Network links restored';
    } else {
      const ids = cluster.nodes.map((node) => node.id);
      cluster.setNetworkPartition([ids.slice(0, 2), ids.slice(2)]);
      partitioned = true;
      $('action-status').textContent = 'Network split into 2-node and 3-node partitions';
    }
    render();
  });
  $('command-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const command = $('command-input').value.trim();
    if (!command) return;
    const result = cluster.replicateLog(command);
    $('action-status').textContent = result.committed
      ? `Log index ${result.index} committed with ${result.acknowledgements}/${cluster.quorumSize} majority acknowledgements`
      : `Entry not committed · ${result.reason === 'no-leader' ? 'no active leader' : `${result.acknowledgements}/${cluster.quorumSize} acknowledgements`}`;
    if (result.committed) $('command-input').value = '';
    render();
  });
  $('randomize-timeouts').addEventListener('click', () => {
    cluster.randomizeElectionTimeouts();
    $('action-status').textContent = 'Election deadlines randomized for all nodes';
    render();
  });

  render();
  window.setInterval(() => {
    cluster.advanceTime(100);
    render();
  }, 100);
  window.setInterval(() => {
    cluster.sendHeartbeats();
    render();
  }, 850);
}
