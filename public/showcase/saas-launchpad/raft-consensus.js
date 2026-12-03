/**
 * SaaS Launchpad — Distributed Raft Consensus & Leader Election State Machine
 * Models Leader, Follower, Candidate, and Offline states, randomized election
 * timeouts, RequestVote / AppendEntries RPCs, network partitions, and log replication.
 */

export const NODE_STATES = Object.freeze({
  FOLLOWER: 'Follower',
  CANDIDATE: 'Candidate',
  LEADER: 'Leader',
  OFFLINE: 'Offline'
});

export const RPC_TYPES = Object.freeze({
  REQUEST_VOTE: 'RequestVote',
  REQUEST_VOTE_RESPONSE: 'RequestVoteResponse',
  APPEND_ENTRIES: 'AppendEntries',
  APPEND_ENTRIES_RESPONSE: 'AppendEntriesResponse'
});

function cloneLogEntry(entry) {
  return { index: entry.index, term: entry.term, command: entry.command };
}

function cloneNode(node) {
  return {
    id: node.id,
    label: node.label,
    state: node.state,
    alive: node.alive,
    currentTerm: node.currentTerm,
    votedFor: node.votedFor,
    log: node.log.map(cloneLogEntry),
    commitIndex: node.commitIndex,
    lastApplied: node.lastApplied,
    electionTimeout: node.electionTimeout,
    elapsedSinceHeartbeat: node.elapsedSinceHeartbeat,
    heartbeatElapsed: node.heartbeatElapsed,
    votesReceived: [...node.votesReceived],
    partitionGroup: node.partitionGroup,
    nextIndex: { ...node.nextIndex },
    matchIndex: { ...node.matchIndex }
  };
}

export class SaasLaunchpadRaftCluster {
  #nodeCount;
  #minElectionTimeout;
  #maxElectionTimeout;
  #heartbeatInterval;
  #rng;
  #nodes = [];
  #nodeMap = new Map();
  #simTime = 0;
  #pendingMessages = [];
  #recentPackets = [];
  #eventLog = [];
  #packetSeq = 0;
  #eventSeq = 0;

  constructor(options = {}) {
    const {
      nodeCount = 5,
      minElectionTimeout = 150,
      maxElectionTimeout = 300,
      heartbeatInterval = 50,
      rng = Math.random
    } = options;

    if (!Number.isInteger(nodeCount) || nodeCount < 3 || nodeCount > 9) {
      throw new RangeError('nodeCount must be an integer between 3 and 9.');
    }
    if (!Number.isFinite(minElectionTimeout) || !Number.isFinite(maxElectionTimeout) || minElectionTimeout <= 0 || maxElectionTimeout < minElectionTimeout) {
      throw new RangeError('Election timeouts must be finite positive numbers with maxElectionTimeout >= minElectionTimeout.');
    }
    if (!Number.isFinite(heartbeatInterval) || heartbeatInterval <= 0 || heartbeatInterval >= minElectionTimeout) {
      throw new RangeError('heartbeatInterval must be positive and smaller than minElectionTimeout.');
    }
    if (typeof rng !== 'function') {
      throw new TypeError('rng must be a function returning numbers in [0, 1).');
    }

    this.#nodeCount = nodeCount;
    this.#minElectionTimeout = minElectionTimeout;
    this.#maxElectionTimeout = maxElectionTimeout;
    this.#heartbeatInterval = heartbeatInterval;
    this.#rng = rng;

    this.reset(nodeCount);
  }

  get nodeCount() {
    return this.#nodeCount;
  }

  get quorumSize() {
    return Math.floor(this.#nodes.length / 2) + 1;
  }

  get simTime() {
    return this.#simTime;
  }

  get minElectionTimeout() {
    return this.#minElectionTimeout;
  }

  get maxElectionTimeout() {
    return this.#maxElectionTimeout;
  }

  get heartbeatInterval() {
    return this.#heartbeatInterval;
  }

  getMajorityCount() {
    return this.quorumSize;
  }

  #nextElectionTimeout() {
    const sample = Math.max(0, Math.min(0.999999, Number(this.#rng())));
    return Math.round(
      this.#minElectionTimeout + sample * (this.#maxElectionTimeout - this.#minElectionTimeout)
    );
  }

  #requireNode(nodeId) {
    const node = this.#nodeMap.get(nodeId);
    if (!node) {
      throw new RangeError(`Unknown cluster node: ${String(nodeId)}`);
    }
    return node;
  }

  #recordEvent(kind, message, meta = {}) {
    const entry = {
      id: ++this.#eventSeq,
      time: this.#simTime,
      kind,
      message,
      ...meta
    };
    this.#eventLog.unshift(entry);
    if (this.#eventLog.length > 80) {
      this.#eventLog.length = 80;
    }
    return entry;
  }

  #recordPacket(type, from, to, term, meta = {}) {
    const packet = {
      id: ++this.#packetSeq,
      time: this.#simTime,
      type,
      from,
      to,
      term,
      ...meta
    };
    this.#recentPackets.push(packet);
    if (this.#recentPackets.length > 64) {
      this.#recentPackets.shift();
    }
    return packet;
  }

  canCommunicate(sourceId, targetId) {
    const a = this.#requireNode(sourceId);
    const b = this.#requireNode(targetId);
    return a.alive && b.alive && a.partitionGroup === b.partitionGroup;
  }

  reset(nodeCount = this.#nodeCount) {
    if (!Number.isInteger(nodeCount) || nodeCount < 3 || nodeCount > 9) {
      throw new RangeError('nodeCount must be an integer between 3 and 9.');
    }
    this.#nodeCount = nodeCount;
    this.#nodes = [];
    this.#nodeMap.clear();
    this.#simTime = 0;
    this.#pendingMessages = [];
    this.#recentPackets = [];
    this.#eventLog = [];

    for (let i = 1; i <= nodeCount; i++) {
      const id = `node-${i}`;
      const node = {
        id,
        label: `Node ${i}`,
        state: NODE_STATES.FOLLOWER,
        alive: true,
        currentTerm: 0,
        votedFor: null,
        log: [],
        commitIndex: 0,
        lastApplied: 0,
        electionTimeout: this.#nextElectionTimeout(),
        elapsedSinceHeartbeat: 0,
        heartbeatElapsed: 0,
        votesReceived: new Set(),
        partitionGroup: 0,
        nextIndex: {},
        matchIndex: {}
      };
      this.#nodes.push(node);
      this.#nodeMap.set(id, node);
    }

    this.#recordEvent('cluster', `Initialized ${nodeCount}-node Raft cluster (quorum ${this.quorumSize}).`);
    return this.getSnapshot();
  }

  getNode(nodeId) {
    return cloneNode(this.#requireNode(nodeId));
  }

  getNodes() {
    return this.#nodes.map(cloneNode);
  }

  getCurrentTerm() {
    let maxTerm = 0;
    for (const node of this.#nodes) {
      if (node.currentTerm > maxTerm) maxTerm = node.currentTerm;
    }
    return maxTerm;
  }

  getLeader() {
    const leaders = this.#nodes
      .filter((n) => n.alive && n.state === NODE_STATES.LEADER)
      .sort((a, b) => b.currentTerm - a.currentTerm);
    return leaders.length > 0 ? cloneNode(leaders[0]) : null;
  }

  getLeaders() {
    return this.#nodes
      .filter((n) => n.alive && n.state === NODE_STATES.LEADER)
      .sort((a, b) => b.currentTerm - a.currentTerm)
      .map(cloneNode);
  }

  getSnapshot() {
    const leader = this.getLeader();
    const partitioned = this.#nodes.some((n) => n.partitionGroup !== 0);
    return {
      nodeCount: this.#nodeCount,
      quorumSize: this.quorumSize,
      simTime: this.#simTime,
      clusterTerm: this.getCurrentTerm(),
      leaderId: leader ? leader.id : null,
      commitIndex: leader ? leader.commitIndex : Math.max(0, ...this.#nodes.map((n) => n.commitIndex)),
      partitioned,
      pendingMessages: this.#pendingMessages.length,
      nodes: this.getNodes(),
      recentPackets: this.#recentPackets.map((p) => ({ ...p })),
      events: this.#eventLog.map((e) => ({ ...e }))
    };
  }

  drainRecentPackets() {
    const packets = this.#recentPackets.map((p) => ({ ...p }));
    this.#recentPackets = [];
    return packets;
  }

  #lastLogInfo(node) {
    if (node.log.length === 0) {
      return { lastLogIndex: 0, lastLogTerm: 0 };
    }
    const last = node.log[node.log.length - 1];
    return { lastLogIndex: last.index, lastLogTerm: last.term };
  }

  #stepDownToFollower(node, newTerm, reason) {
    const prevState = node.state;
    const prevTerm = node.currentTerm;
    node.currentTerm = newTerm;
    node.state = NODE_STATES.FOLLOWER;
    node.votedFor = null;
    node.votesReceived.clear();
    node.heartbeatElapsed = 0;
    if (prevState !== NODE_STATES.FOLLOWER || prevTerm !== newTerm) {
      this.#recordEvent(
        'stepdown',
        `${node.label} stepped down (${prevState} → Follower) at term ${newTerm}${reason ? `: ${reason}` : '.'}`,
        { nodeId: node.id, term: newTerm }
      );
    }
  }

  #handleRequestVote(peer, request) {
    if (!peer.alive) {
      return null;
    }

    if (request.term < peer.currentTerm) {
      return {
        term: peer.currentTerm,
        voteGranted: false
      };
    }

    if (request.term > peer.currentTerm) {
      this.#stepDownToFollower(peer, request.term, `observed higher term from ${request.candidateId}`);
    }

    const { lastLogIndex: peerLastIndex, lastLogTerm: peerLastTerm } = this.#lastLogInfo(peer);
    const candidateUpToDate =
      request.lastLogTerm > peerLastTerm ||
      (request.lastLogTerm === peerLastTerm && request.lastLogIndex >= peerLastIndex);

    const canVote = peer.votedFor === null || peer.votedFor === request.candidateId;
    let voteGranted = false;

    if (canVote && candidateUpToDate) {
      peer.votedFor = request.candidateId;
      peer.elapsedSinceHeartbeat = 0;
      voteGranted = true;
    }

    return {
      term: peer.currentTerm,
      voteGranted
    };
  }

  #promoteToLeader(node) {
    node.state = NODE_STATES.LEADER;
    node.heartbeatElapsed = 0;
    const nextIdx = node.log.length + 1;
    node.nextIndex = {};
    node.matchIndex = {};
    for (const peer of this.#nodes) {
      node.nextIndex[peer.id] = nextIdx;
      node.matchIndex[peer.id] = peer.id === node.id ? node.log.length : 0;
    }
    this.#recordEvent(
      'leader',
      `${node.label} elected Leader for term ${node.currentTerm} (${node.votesReceived.size}/${this.#nodeCount} votes).`,
      { nodeId: node.id, term: node.currentTerm }
    );
  }

  #processVoteResponse(candidate, voterId, response) {
    if (!candidate.alive || !response) return;

    this.#recordPacket(RPC_TYPES.REQUEST_VOTE_RESPONSE, voterId, candidate.id, response.term, {
      voteGranted: response.voteGranted
    });

    if (response.term > candidate.currentTerm) {
      this.#stepDownToFollower(candidate, response.term, `vote response from ${voterId}`);
      return;
    }

    if (
      candidate.state === NODE_STATES.CANDIDATE &&
      response.term === candidate.currentTerm &&
      response.voteGranted
    ) {
      candidate.votesReceived.add(voterId);
      if (candidate.votesReceived.size >= this.quorumSize) {
        this.#promoteToLeader(candidate);
        this.sendHeartbeats(candidate.id);
      }
    }
  }

  /**
   * Starts a Raft election on the specified node.
   * Increments term, transitions to Candidate, votes for self, and exchanges RequestVote RPCs.
   */
  startElection(nodeId, options = {}) {
    const { deferDelivery = false } = options;
    const candidate = this.#requireNode(nodeId);

    if (!candidate.alive) {
      return {
        started: false,
        elected: false,
        reason: 'Node is offline',
        nodeId: candidate.id,
        term: candidate.currentTerm,
        votes: 0,
        quorum: this.quorumSize
      };
    }

    candidate.currentTerm += 1;
    candidate.state = NODE_STATES.CANDIDATE;
    candidate.votedFor = candidate.id;
    candidate.votesReceived = new Set([candidate.id]);
    candidate.elapsedSinceHeartbeat = 0;
    candidate.heartbeatElapsed = 0;
    candidate.electionTimeout = this.#nextElectionTimeout();

    const electionTerm = candidate.currentTerm;
    const { lastLogIndex, lastLogTerm } = this.#lastLogInfo(candidate);

    this.#recordEvent(
      'election',
      `${candidate.label} started election for term ${electionTerm}.`,
      { nodeId: candidate.id, term: electionTerm }
    );

    const request = {
      term: electionTerm,
      candidateId: candidate.id,
      lastLogIndex,
      lastLogTerm
    };

    const peers = this.#nodes.filter((p) => p.id !== candidate.id && this.canCommunicate(candidate.id, p.id));

    if (deferDelivery) {
      for (const peer of peers) {
        this.#pendingMessages.push({
          type: RPC_TYPES.REQUEST_VOTE,
          from: candidate.id,
          to: peer.id,
          payload: { ...request }
        });
      }
      return {
        started: true,
        elected: false,
        pending: true,
        nodeId: candidate.id,
        term: candidate.currentTerm,
        votes: candidate.votesReceived.size,
        quorum: this.quorumSize
      };
    }

    for (const peer of peers) {
      this.#recordPacket(RPC_TYPES.REQUEST_VOTE, candidate.id, peer.id, electionTerm);
      const response = this.#handleRequestVote(peer, request);
      if (response) {
        this.#processVoteResponse(candidate, peer.id, response);
      }
      if (candidate.state !== NODE_STATES.CANDIDATE) {
        break;
      }
    }

    const elected = candidate.state === NODE_STATES.LEADER;
    if (!elected && candidate.state === NODE_STATES.CANDIDATE) {
      this.#recordEvent(
        'split',
        `${candidate.label} failed to reach quorum in term ${candidate.currentTerm} (${candidate.votesReceived.size}/${this.quorumSize} votes).`,
        { nodeId: candidate.id, term: candidate.currentTerm }
      );
    }

    return {
      started: true,
      elected,
      steppedDown: candidate.state === NODE_STATES.FOLLOWER,
      nodeId: candidate.id,
      term: candidate.currentTerm,
      votes: candidate.votesReceived.size,
      quorum: this.quorumSize
    };
  }

  /**
   * Simulates concurrent elections from multiple candidates in the same term,
   * demonstrating split-vote behavior when no candidate obtains a majority quorum.
   */
  startSimultaneousElections(nodeIds) {
    if (!Array.isArray(nodeIds) || nodeIds.length === 0) {
      throw new TypeError('nodeIds must be a non-empty array.');
    }

    const perSenderQueues = new Map();
    const candidates = [];

    for (const id of nodeIds) {
      const node = this.#requireNode(id);
      if (!node.alive) continue;
      this.startElection(id, { deferDelivery: true });
      candidates.push(node);
    }

    // Partition pending RequestVote messages by sender and rotate non-candidate peer order
    // per candidate to model realistic asymmetric network propagation delays.
    const candidateIds = new Set(candidates.map((c) => c.id));
    const remaining = [];
    for (const msg of this.#pendingMessages) {
      if (msg.type === RPC_TYPES.REQUEST_VOTE && candidateIds.has(msg.from)) {
        if (!perSenderQueues.has(msg.from)) perSenderQueues.set(msg.from, []);
        perSenderQueues.get(msg.from).push(msg);
      } else {
        remaining.push(msg);
      }
    }
    this.#pendingMessages = remaining;

    candidates.forEach((candidate, idx) => {
      const queue = perSenderQueues.get(candidate.id);
      if (!queue || queue.length <= 1) return;
      const nonCandidateMsgs = queue.filter((m) => !candidateIds.has(m.to));
      const candidateMsgs = queue.filter((m) => candidateIds.has(m.to));
      if (nonCandidateMsgs.length > 1) {
        const shift = idx % nonCandidateMsgs.length;
        const rotated = [...nonCandidateMsgs.slice(shift), ...nonCandidateMsgs.slice(0, shift)];
        perSenderQueues.set(candidate.id, [...rotated, ...candidateMsgs]);
      } else {
        perSenderQueues.set(candidate.id, [...nonCandidateMsgs, ...candidateMsgs]);
      }
    });

    // Interleave RequestVote deliveries round-robin across simultaneous candidates
    const activeSenders = candidates.map((c) => c.id);
    let progressed = true;
    while (progressed) {
      progressed = false;
      for (const senderId of activeSenders) {
        const queue = perSenderQueues.get(senderId);
        if (!queue || queue.length === 0) continue;
        progressed = true;
        const msg = queue.shift();
        const sender = this.#nodeMap.get(msg.from);
        const peer = this.#nodeMap.get(msg.to);
        if (!sender || !peer || !this.canCommunicate(sender.id, peer.id)) continue;

        this.#recordPacket(RPC_TYPES.REQUEST_VOTE, sender.id, peer.id, msg.payload.term);
        const response = this.#handleRequestVote(peer, msg.payload);
        if (response) {
          this.#processVoteResponse(sender, peer.id, response);
        }
      }
    }

    const splitVote = candidates.every((c) => c.state !== NODE_STATES.LEADER);
    if (splitVote && candidates.length > 1) {
      const summary = candidates.map((c) => `${c.label}:${c.votesReceived.size}`).join(', ');
      this.#recordEvent(
        'split',
        `Split vote in term ${this.getCurrentTerm()} (${summary}; quorum ${this.quorumSize}).`,
        { term: this.getCurrentTerm() }
      );
    }

    return {
      splitVote,
      leaderId: this.getLeader()?.id ?? null,
      candidates: candidates.map((c) => ({
        id: c.id,
        term: c.currentTerm,
        state: c.state,
        votes: c.votesReceived.size
      }))
    };
  }

  deliverPendingMessages() {
    if (this.#pendingMessages.length === 0) return 0;
    const queue = this.#pendingMessages;
    this.#pendingMessages = [];
    let delivered = 0;

    for (const msg of queue) {
      const sender = this.#nodeMap.get(msg.from);
      const peer = this.#nodeMap.get(msg.to);
      if (!sender || !peer || !this.canCommunicate(sender.id, peer.id)) continue;

      if (msg.type === RPC_TYPES.REQUEST_VOTE) {
        this.#recordPacket(RPC_TYPES.REQUEST_VOTE, sender.id, peer.id, msg.payload.term);
        const response = this.#handleRequestVote(peer, msg.payload);
        if (response) {
          this.#processVoteResponse(sender, peer.id, response);
        }
        delivered++;
      }
    }
    return delivered;
  }

  #handleAppendEntries(peer, request) {
    if (!peer.alive) return null;

    if (request.term < peer.currentTerm) {
      return {
        term: peer.currentTerm,
        success: false,
        matchIndex: peer.log.length
      };
    }

    if (request.term > peer.currentTerm) {
      this.#stepDownToFollower(peer, request.term, `AppendEntries from ${request.leaderId}`);
    } else if (peer.state !== NODE_STATES.FOLLOWER) {
      peer.state = NODE_STATES.FOLLOWER;
      peer.votesReceived.clear();
    }

    peer.elapsedSinceHeartbeat = 0;

    if (request.prevLogIndex > 0) {
      const prevEntry = peer.log[request.prevLogIndex - 1];
      if (!prevEntry || prevEntry.term !== request.prevLogTerm) {
        return {
          term: peer.currentTerm,
          success: false,
          matchIndex: Math.min(peer.log.length, request.prevLogIndex - 1)
        };
      }
    }

    // Reconcile conflicting entries and append any new entries
    for (let i = 0; i < request.entries.length; i++) {
      const entry = request.entries[i];
      const slot = request.prevLogIndex + i;
      const existing = peer.log[slot];
      if (existing) {
        if (existing.term !== entry.term) {
          peer.log.length = slot;
          peer.log.push(cloneLogEntry(entry));
        }
      } else {
        peer.log.push(cloneLogEntry(entry));
      }
    }

    if (request.leaderCommit > peer.commitIndex) {
      peer.commitIndex = Math.min(request.leaderCommit, peer.log.length);
      peer.lastApplied = peer.commitIndex;
    }

    return {
      term: peer.currentTerm,
      success: true,
      matchIndex: peer.log.length
    };
  }

  #advanceLeaderCommitIndex(leader) {
    let advanced = false;
    for (let n = leader.log.length; n > leader.commitIndex; n--) {
      const entry = leader.log[n - 1];
      if (entry.term !== leader.currentTerm) continue;
      let count = 1; // leader itself
      for (const peer of this.#nodes) {
        if (peer.id !== leader.id && (leader.matchIndex[peer.id] ?? 0) >= n) {
          count++;
        }
      }
      if (count >= this.quorumSize) {
        leader.commitIndex = n;
        leader.lastApplied = n;
        advanced = true;
        break;
      }
    }
    return advanced;
  }

  #syncPeerWithLeader(leader, peer) {
    const maxAttempts = leader.log.length + 2;
    let lastResponse = null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (!leader.alive || leader.state !== NODE_STATES.LEADER || !this.canCommunicate(leader.id, peer.id)) {
        break;
      }

      const nextIdx = Math.max(1, leader.nextIndex[peer.id] ?? (leader.log.length + 1));
      const prevLogIndex = nextIdx - 1;
      const prevLogTerm = prevLogIndex > 0 ? (leader.log[prevLogIndex - 1]?.term ?? 0) : 0;
      const entries = leader.log.slice(prevLogIndex).map(cloneLogEntry);

      this.#recordPacket(RPC_TYPES.APPEND_ENTRIES, leader.id, peer.id, leader.currentTerm, {
        heartbeat: entries.length === 0,
        entriesCount: entries.length,
        leaderCommit: leader.commitIndex
      });

      const response = this.#handleAppendEntries(peer, {
        term: leader.currentTerm,
        leaderId: leader.id,
        prevLogIndex,
        prevLogTerm,
        entries,
        leaderCommit: leader.commitIndex
      });

      if (!response) break;
      lastResponse = response;

      this.#recordPacket(RPC_TYPES.APPEND_ENTRIES_RESPONSE, peer.id, leader.id, response.term, {
        success: response.success,
        matchIndex: response.matchIndex
      });

      if (response.term > leader.currentTerm) {
        this.#stepDownToFollower(leader, response.term, `AppendEntries response from ${peer.id}`);
        break;
      }

      if (response.success) {
        leader.matchIndex[peer.id] = response.matchIndex;
        leader.nextIndex[peer.id] = response.matchIndex + 1;
        break;
      }

      leader.nextIndex[peer.id] = Math.max(1, nextIdx - 1);
    }

    return lastResponse;
  }

  /**
   * Sends AppendEntries heartbeats (and any missing log entries) from active leader(s)
   * to reachable followers, updating commitIndex when a majority acknowledges entries.
   */
  sendHeartbeats(leaderId = null) {
    const targetLeaders = leaderId !== null
      ? [this.#requireNode(leaderId)].filter((n) => n.alive && n.state === NODE_STATES.LEADER)
      : this.#nodes.filter((n) => n.alive && n.state === NODE_STATES.LEADER).sort((a, b) => a.currentTerm - b.currentTerm);

    if (targetLeaders.length === 0) {
      return {
        sent: false,
        reason: 'No active leader',
        acks: 0,
        commitIndex: 0,
        responses: []
      };
    }

    let primaryResult = null;

    for (const leader of targetLeaders) {
      leader.heartbeatElapsed = 0;
      const responses = [];
      let acks = 1; // leader counts itself

      for (const peer of this.#nodes) {
        if (peer.id === leader.id || !this.canCommunicate(leader.id, peer.id)) continue;
        const res = this.#syncPeerWithLeader(leader, peer);
        if (res) {
          responses.push({ peerId: peer.id, ...res });
          if (res.success && leader.state === NODE_STATES.LEADER) {
            acks++;
          }
        }
        if (leader.state !== NODE_STATES.LEADER) {
          break;
        }
      }

      if (leader.state === NODE_STATES.LEADER) {
        const committed = this.#advanceLeaderCommitIndex(leader);
        if (committed) {
          // Propagate updated leaderCommit to reachable followers
          for (const peer of this.#nodes) {
            if (peer.id === leader.id || !this.canCommunicate(leader.id, peer.id)) continue;
            this.#syncPeerWithLeader(leader, peer);
          }
        }
      }

      primaryResult = {
        sent: true,
        leaderId: leader.id,
        term: leader.currentTerm,
        steppedDown: leader.state !== NODE_STATES.LEADER,
        acks,
        commitIndex: leader.commitIndex,
        responses
      };
    }

    return primaryResult;
  }

  /**
   * Appends a client command to the current leader's log and replicates it
   * across reachable followers, committing once a majority quorum acknowledges.
   */
  replicateLog(command) {
    if (typeof command !== 'string' || command.trim().length === 0) {
      throw new TypeError('command must be a non-empty string.');
    }

    const activeLeaderSnapshot = this.getLeader();
    if (!activeLeaderSnapshot) {
      return {
        accepted: false,
        committed: false,
        reason: 'No active leader elected',
        entry: null,
        replicatedCount: 0,
        quorum: this.quorumSize,
        commitIndex: 0
      };
    }

    const leader = this.#requireNode(activeLeaderSnapshot.id);
    const trimmedCommand = command.trim();
    const entry = {
      index: leader.log.length + 1,
      term: leader.currentTerm,
      command: trimmedCommand
    };

    leader.log.push(entry);
    leader.matchIndex[leader.id] = entry.index;
    leader.nextIndex[leader.id] = entry.index + 1;

    this.#recordEvent(
      'replicate',
      `${leader.label} appended log #${entry.index} (term ${entry.term}): "${trimmedCommand}".`,
      { nodeId: leader.id, term: entry.term, index: entry.index }
    );

    const priorCommitIndex = leader.commitIndex;
    let replicatedCount = 1; // leader itself

    for (const peer of this.#nodes) {
      if (peer.id === leader.id || !this.canCommunicate(leader.id, peer.id)) continue;
      const res = this.#syncPeerWithLeader(leader, peer);
      if (leader.state !== NODE_STATES.LEADER) {
        return {
          accepted: false,
          committed: false,
          reason: 'Leader stepped down during replication',
          entry: cloneLogEntry(entry),
          replicatedCount,
          quorum: this.quorumSize,
          commitIndex: leader.commitIndex
        };
      }
      if (res?.success && (leader.matchIndex[peer.id] ?? 0) >= entry.index) {
        replicatedCount++;
      }
    }

    this.#advanceLeaderCommitIndex(leader);
    const committed = leader.commitIndex >= entry.index;

    if (leader.commitIndex > priorCommitIndex) {
      this.#recordEvent(
        'commit',
        `Committed log #${leader.commitIndex} across quorum (${replicatedCount}/${this.#nodeCount} nodes).`,
        { nodeId: leader.id, term: leader.currentTerm, commitIndex: leader.commitIndex }
      );
      // Sync updated leaderCommit to reachable followers immediately
      for (const peer of this.#nodes) {
        if (peer.id === leader.id || !this.canCommunicate(leader.id, peer.id)) continue;
        this.#syncPeerWithLeader(leader, peer);
      }
    } else {
      this.#recordEvent(
        'uncommitted',
        `Log #${entry.index} uncommitted (${replicatedCount}/${this.quorumSize} quorum).`,
        { nodeId: leader.id, term: leader.currentTerm, index: entry.index }
      );
    }

    return {
      accepted: true,
      committed,
      entry: cloneLogEntry(entry),
      replicatedCount,
      quorum: this.quorumSize,
      commitIndex: leader.commitIndex
    };
  }

  /**
   * Simulates a crash / failure of the target node.
   */
  handleNodeFailure(nodeId) {
    const node = this.#requireNode(nodeId);
    const wasLeader = node.state === NODE_STATES.LEADER;
    const prevState = node.state;

    node.alive = false;
    node.state = NODE_STATES.OFFLINE;
    node.votesReceived.clear();
    node.heartbeatElapsed = 0;

    if (prevState !== NODE_STATES.OFFLINE) {
      this.#recordEvent(
        'failure',
        `${node.label} went offline${wasLeader ? ' (Leader dropped!)' : ''}.`,
        { nodeId: node.id, wasLeader, term: node.currentTerm }
      );
    }

    return {
      nodeId: node.id,
      wasLeader,
      alive: false,
      state: node.state,
      currentLeader: this.getLeader()?.id ?? null
    };
  }

  recoverNode(nodeId) {
    const node = this.#requireNode(nodeId);
    if (node.alive) {
      return { nodeId: node.id, recovered: false, state: node.state };
    }
    node.alive = true;
    node.state = NODE_STATES.FOLLOWER;
    node.elapsedSinceHeartbeat = 0;
    node.heartbeatElapsed = 0;
    node.electionTimeout = this.#nextElectionTimeout();

    this.#recordEvent(
      'recover',
      `${node.label} recovered as Follower at term ${node.currentTerm}.`,
      { nodeId: node.id, term: node.currentTerm }
    );

    return { nodeId: node.id, recovered: true, state: node.state };
  }

  partitionNodes(isolatedNodeIds) {
    if (!Array.isArray(isolatedNodeIds)) {
      throw new TypeError('isolatedNodeIds must be an array of node IDs.');
    }
    const isolatedSet = new Set(isolatedNodeIds);
    for (const id of isolatedSet) {
      this.#requireNode(id);
    }
    for (const node of this.#nodes) {
      node.partitionGroup = isolatedSet.has(node.id) ? 1 : 0;
    }

    const labelList = isolatedSet.size > 0
      ? [...isolatedSet].map((id) => this.#nodeMap.get(id).label).join(', ')
      : 'none';
    this.#recordEvent(
      isolatedSet.size > 0 ? 'partition' : 'heal',
      isolatedSet.size > 0
        ? `Network partitioned: [${labelList}] isolated from majority.`
        : 'Network partition healed: all nodes reconnected.'
    );
    return this.getSnapshot();
  }

  togglePartition(nodeId) {
    const node = this.#requireNode(nodeId);
    node.partitionGroup = node.partitionGroup === 0 ? 1 : 0;
    this.#recordEvent(
      node.partitionGroup === 1 ? 'partition' : 'heal',
      node.partitionGroup === 1
        ? `${node.label} isolated into minority partition.`
        : `${node.label} rejoined primary network.`
    );
    return cloneNode(node);
  }

  healPartition() {
    for (const node of this.#nodes) {
      node.partitionGroup = 0;
    }
    this.#recordEvent('heal', 'Network partition healed: full cluster connectivity restored.');
    return this.getSnapshot();
  }

  /**
   * Advances simulation clock by `ms` milliseconds, triggering leader heartbeats
   * and randomized election timeouts.
   */
  tick(ms = 25) {
    if (!Number.isFinite(ms) || ms <= 0) {
      throw new RangeError('tick(ms) requires a positive finite number.');
    }

    this.#simTime += ms;
    this.deliverPendingMessages();

    let heartbeatsSent = 0;
    const leaders = this.#nodes.filter((n) => n.alive && n.state === NODE_STATES.LEADER);
    for (const leader of leaders) {
      leader.heartbeatElapsed += ms;
      if (leader.heartbeatElapsed >= this.#heartbeatInterval) {
        this.sendHeartbeats(leader.id);
        heartbeatsSent++;
      }
    }

    const timedOut = [];
    for (const node of this.#nodes) {
      if (!node.alive || node.state === NODE_STATES.LEADER) continue;
      node.elapsedSinceHeartbeat += ms;
      if (node.elapsedSinceHeartbeat >= node.electionTimeout) {
        timedOut.push(node);
      }
    }

    let electionsStarted = 0;
    if (timedOut.length === 1) {
      this.startElection(timedOut[0].id);
      electionsStarted = 1;
    } else if (timedOut.length > 1) {
      this.startSimultaneousElections(timedOut.map((n) => n.id));
      electionsStarted = timedOut.length;
    }

    return {
      simTime: this.#simTime,
      heartbeatsSent,
      electionsStarted,
      leaderId: this.getLeader()?.id ?? null,
      clusterTerm: this.getCurrentTerm()
    };
  }
}

/* ---------------- Browser UI Mount ---------------- */

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getRingCoordinates(count, cx = 260, cy = 195, rx = 165, ry = 132) {
  const coords = [];
  for (let i = 0; i < count; i++) {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / count;
    coords.push({
      x: Math.round(cx + rx * Math.cos(angle)),
      y: Math.round(cy + ry * Math.sin(angle))
    });
  }
  return coords;
}

function packetVisualStyle(type, packet) {
  if (type === RPC_TYPES.REQUEST_VOTE) {
    return { color: '#c084fc', label: `RV T${packet.term}` };
  }
  if (type === RPC_TYPES.REQUEST_VOTE_RESPONSE) {
    return {
      color: packet.voteGranted ? '#a855f7' : '#f43f5e',
      label: packet.voteGranted ? 'Vote ✓' : 'Vote ✕'
    };
  }
  if (type === RPC_TYPES.APPEND_ENTRIES) {
    return {
      color: packet.heartbeat ? '#38bdf8' : '#fbbf24',
      label: packet.heartbeat ? `HB T${packet.term}` : `AE+${packet.entriesCount}`
    };
  }
  return {
    color: packet.success ? '#10b981' : '#f97316',
    label: packet.success ? 'Ack ✓' : 'Retry ↺'
  };
}

function mountRaftUI(root) {
  const cluster = new SaasLaunchpadRaftCluster({ nodeCount: 5 });
  const get = (id) => root.querySelector(`#${id}`);

  const svg = get('cluster-svg');
  const nodesLayer = get('cluster-nodes');
  const packetsLayer = get('packet-layer');
  const logContainer = get('log-viewer');
  const eventList = get('event-log');
  const cmdInput = get('log-command');
  const termCounter = get('term-counter');
  const commitCounter = get('commit-counter');
  const leaderLabel = get('leader-label');
  const quorumLabel = get('quorum-label');
  const partitionBtn = get('btn-partition');
  const playBtn = get('btn-play-pause');

  let running = true;
  let timerId = null;
  let selectedNodeId = 'node-1';

  const nodeCoordsMap = () => {
    const nodes = cluster.getNodes();
    const coords = getRingCoordinates(nodes.length);
    const map = new Map();
    nodes.forEach((n, idx) => map.set(n.id, coords[idx]));
    return map;
  };

  function spawnAnimatedPackets(packets) {
    if (!packetsLayer || packets.length === 0) return;
    const coords = nodeCoordsMap();
    const limited = packets.slice(-14);

    limited.forEach((pkt, index) => {
      const from = coords.get(pkt.from);
      const to = coords.get(pkt.to);
      if (!from || !to) return;

      const style = packetVisualStyle(pkt.type, pkt);
      const el = document.createElement('div');
      el.className = 'rpc-packet';
      el.style.setProperty('--from-x', `${(from.x / 520) * 100}%`);
      el.style.setProperty('--from-y', `${(from.y / 390) * 100}%`);
      el.style.setProperty('--to-x', `${(to.x / 520) * 100}%`);
      el.style.setProperty('--to-y', `${(to.y / 390) * 100}%`);
      el.style.setProperty('--pkt-color', style.color);
      el.style.animationDelay = `${Math.min(index * 35, 220)}ms`;
      el.innerHTML = `<span class="rpc-packet-dot"></span><span class="rpc-packet-tag">${style.label}</span>`;

      packetsLayer.appendChild(el);
      el.addEventListener('animationend', () => el.remove(), { once: true });
      setTimeout(() => {
        if (el.parentNode) el.remove();
      }, 1100);
    });
  }

  function renderTopology(snapshot) {
    const coords = nodeCoordsMap();
    const linksSvg = [];

    for (let i = 0; i < snapshot.nodes.length; i++) {
      for (let j = i + 1; j < snapshot.nodes.length; j++) {
        const a = snapshot.nodes[i];
        const b = snapshot.nodes[j];
        const p1 = coords.get(a.id);
        const p2 = coords.get(b.id);
        const canTalk = a.alive && b.alive && a.partitionGroup === b.partitionGroup;
        const isLeaderLink = canTalk && (a.state === NODE_STATES.LEADER || b.state === NODE_STATES.LEADER);
        const cls = !canTalk ? 'link-severed' : isLeaderLink ? 'link-leader' : 'link-active';
        linksSvg.push(
          `<line class="cluster-link ${cls}" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" />`
        );
      }
    }

    if (snapshot.partitioned) {
      linksSvg.push(
        `<text x="260" y="22" text-anchor="middle" class="partition-banner-svg">NETWORK PARTITION ACTIVE</text>`
      );
    }

    svg.innerHTML = linksSvg.join('');

    nodesLayer.replaceChildren(
      ...snapshot.nodes.map((node) => {
        const pos = coords.get(node.id);
        const card = document.createElement('article');
        const stateSlug = node.state.toLowerCase();
        card.className = `raft-node-card state-${stateSlug}${node.partitionGroup !== 0 ? ' is-partitioned' : ''}${selectedNodeId === node.id ? ' is-selected' : ''}`;
        card.dataset.nodeId = node.id;
        card.dataset.state = node.state;
        card.style.left = `${(pos.x / 520) * 100}%`;
        card.style.top = `${(pos.y / 390) * 100}%`;

        const progressPct = node.alive && node.state !== NODE_STATES.LEADER
          ? Math.min(100, Math.round((node.elapsedSinceHeartbeat / node.electionTimeout) * 100))
          : 0;

        card.innerHTML = `
          <div class="node-card-top">
            <span class="node-name">${node.label}</span>
            <span class="node-role-badge role-${stateSlug}">${node.state}</span>
          </div>
          <div class="node-metrics">
            <span>T${node.currentTerm}</span>
            <span>Log ${node.log.length}</span>
            <span>C${node.commitIndex}</span>
          </div>
          ${node.partitionGroup !== 0 ? '<div class="node-partition-pill">Partition B</div>' : ''}
          <div class="node-timeout-track" title="Election timer (${node.elapsedSinceHeartbeat}/${node.electionTimeout}ms)">
            <div class="node-timeout-fill" style="width:${node.state === NODE_STATES.LEADER ? 100 : progressPct}%"></div>
          </div>
          <div class="node-card-actions">
            <button type="button" class="mini-btn" data-action="toggle-life">${node.alive ? 'Kill' : 'Revive'}</button>
            <button type="button" class="mini-btn" data-action="toggle-partition">${node.partitionGroup === 0 ? 'Isolate' : 'Heal'}</button>
            <button type="button" class="mini-btn" data-action="elect" ${node.alive ? '' : 'disabled'}>Elect</button>
          </div>
        `;

        card.addEventListener('click', (ev) => {
          const btn = ev.target.closest('[data-action]');
          selectedNodeId = node.id;
          if (!btn) {
            render();
            return;
          }
          const action = btn.dataset.action;
          if (action === 'toggle-life') {
            if (node.alive) cluster.handleNodeFailure(node.id);
            else cluster.recoverNode(node.id);
          } else if (action === 'toggle-partition') {
            cluster.togglePartition(node.id);
          } else if (action === 'elect') {
            cluster.startElection(node.id);
          }
          render();
        });

        return card;
      })
    );
  }

  function renderLogViewer(snapshot) {
    const maxLen = Math.max(0, ...snapshot.nodes.map((n) => n.log.length));
    if (maxLen === 0) {
      logContainer.innerHTML = '<p class="empty-note">No log entries yet. Elect a leader and replicate a command below.</p>';
      return;
    }

    const rows = snapshot.nodes.map((node) => {
      const cells = [];
      for (let i = 0; i < maxLen; i++) {
        const entry = node.log[i];
        if (!entry) {
          cells.push('<span class="log-slot empty">—</span>');
        } else {
          const committed = entry.index <= node.commitIndex;
          const safeCmd = escapeHtml(entry.command);
          cells.push(
            `<span class="log-slot ${committed ? 'committed' : 'uncommitted'}" title="Index ${entry.index} · Term ${entry.term}: ${safeCmd}">#${entry.index} T${entry.term} · ${safeCmd}</span>`
          );
        }
      }
      return `
        <div class="log-node-row">
          <div class="log-node-meta">
            <span class="dot dot-${node.state.toLowerCase()}"></span>
            <strong>${node.label}</strong>
            <small>commit:${node.commitIndex}</small>
          </div>
          <div class="log-slots">${cells.join('')}</div>
        </div>
      `;
    });

    logContainer.innerHTML = rows.join('');
  }

  function renderEvents(snapshot) {
    eventList.replaceChildren(
      ...snapshot.events.slice(0, 18).map((ev) => {
        const li = document.createElement('li');
        li.className = `event-item event-${ev.kind}`;
        li.innerHTML = `<span class="ev-time">${ev.time}ms</span><span class="ev-msg">${escapeHtml(ev.message)}</span>`;
        return li;
      })
    );
  }

  function render() {
    const packets = cluster.drainRecentPackets();
    const snapshot = cluster.getSnapshot();

    termCounter.textContent = String(snapshot.clusterTerm);
    commitCounter.textContent = String(snapshot.commitIndex);
    leaderLabel.textContent = snapshot.leaderId ? snapshot.leaderId.replace('node-', 'Node ') : 'No Leader';
    quorumLabel.textContent = `${snapshot.quorumSize} / ${snapshot.nodeCount}`;

    partitionBtn.textContent = snapshot.partitioned ? 'Heal Partition' : 'Partition Network';
    partitionBtn.setAttribute('aria-pressed', String(snapshot.partitioned));

    renderTopology(snapshot);
    renderLogViewer(snapshot);
    renderEvents(snapshot);
    spawnAnimatedPackets(packets);
  }

  function stepSimulation() {
    cluster.tick(30);
    render();
  }

  function setPlaying(nextRunning) {
    running = nextRunning;
    playBtn.textContent = running ? 'Pause Simulation' : 'Resume Simulation';
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
    if (running) {
      timerId = setInterval(stepSimulation, 240);
    }
  }

  get('cluster-size')?.addEventListener('change', (e) => {
    const size = Number(e.target.value);
    cluster.reset(size);
    selectedNodeId = 'node-1';
    render();
  });

  playBtn?.addEventListener('click', () => setPlaying(!running));
  get('btn-step')?.addEventListener('click', () => stepSimulation());
  get('btn-heartbeat')?.addEventListener('click', () => {
    cluster.sendHeartbeats();
    render();
  });

  get('btn-kill-node')?.addEventListener('click', () => {
    const leader = cluster.getLeader();
    const targetId = leader ? leader.id : selectedNodeId;
    const target = cluster.getNode(targetId);
    if (target.alive) {
      cluster.handleNodeFailure(targetId);
    } else {
      cluster.recoverNode(targetId);
    }
    render();
  });

  partitionBtn?.addEventListener('click', () => {
    const snapshot = cluster.getSnapshot();
    if (snapshot.partitioned) {
      cluster.healPartition();
    } else {
      // Isolate minority (first 2 nodes in 5-node, or first 1 node in 3-node)
      const minorityCount = Math.floor((snapshot.nodeCount - 1) / 2);
      const isolated = snapshot.nodes.slice(0, minorityCount).map((n) => n.id);
      cluster.partitionNodes(isolated);
    }
    render();
  });

  get('btn-split-vote')?.addEventListener('click', () => {
    const nodes = cluster.getNodes().filter((n) => n.alive);
    if (nodes.length >= 3) {
      // Trigger 3 simultaneous candidates on a 5-node cluster or all nodes on 3-node cluster to guarantee split vote
      const candidates = nodes.slice(0, Math.min(3, nodes.length)).map((n) => n.id);
      cluster.startSimultaneousElections(candidates);
    } else if (nodes.length > 0) {
      cluster.startElection(nodes[0].id);
    }
    render();
  });

  get('btn-reset')?.addEventListener('click', () => {
    cluster.reset(cluster.nodeCount);
    selectedNodeId = 'node-1';
    render();
  });

  get('log-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const command = cmdInput.value.trim();
    if (!command) return;
    cluster.replicateLog(command);
    cmdInput.value = '';
    render();
  });

  root.querySelectorAll('[data-preset-cmd]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cluster.replicateLog(btn.dataset.presetCmd);
      render();
    });
  });

  // Start with an elected leader or let simulation elect cleanly
  render();
  setPlaying(true);
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-raft-cluster]');
  if (root) {
    mountRaftUI(root);
  }
}
