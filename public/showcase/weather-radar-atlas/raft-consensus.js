export class WeatherRadarAtlasRaftCluster {
    constructor(nodeCount = 5) {
        if (!Number.isInteger(nodeCount) || nodeCount < 3) {
            throw new Error('Cluster must contain at least 3 nodes.');
        }

        this.nodeCount = nodeCount;
        this.partitioned = false;
        this.isolatedNodes = new Set();
        this.messageLog = [];
        this.nodes = Array.from({ length: nodeCount }, (_, index) => ({
            id: index + 1,
            name: `Radar-Node-${index + 1}`,
            state: 'Follower',
            currentTerm: 0,
            votedFor: null,
            log: [],
            commitIndex: 0,
            alive: true,
            electionTimeoutMs: this.getRandomElectionTimeout(),
        }));
    }

    getRandomElectionTimeout(min = 150, max = 300) {
        return Math.floor(Math.random() * (max - min + 1)) + min;
    }

    getMajorityQuorum() {
        return Math.floor(this.nodeCount / 2) + 1;
    }

    getNode(nodeId) {
        return (
            this.nodes.find(
                (node) => node.id === nodeId || node.name === nodeId || `node-${node.id}` === nodeId
            ) || null
        );
    }

    getLeader() {
        const leaders = this.nodes.filter((node) => node.alive && node.state === 'Leader');
        if (leaders.length === 0) return null;
        return leaders.sort((a, b) => b.currentTerm - a.currentTerm)[0];
    }

    getHighestTerm() {
        return this.nodes.reduce((max, node) => Math.max(max, node.currentTerm), 0);
    }

    canCommunicate(nodeA, nodeB) {
        if (!nodeA || !nodeB || !nodeA.alive || !nodeB.alive) return false;
        if (!this.partitioned) return true;
        return this.isolatedNodes.has(nodeA.id) === this.isolatedNodes.has(nodeB.id);
    }

    togglePartition(isolatedIds = null) {
        this.partitioned = !this.partitioned;
        if (this.partitioned) {
            if (Array.isArray(isolatedIds) && isolatedIds.length > 0) {
                this.isolatedNodes = new Set(isolatedIds);
            } else {
                const minoritySize = Math.floor(this.nodeCount / 2);
                this.isolatedNodes = new Set(
                    this.nodes.slice(0, minoritySize).map((node) => node.id)
                );
            }
        } else {
            this.isolatedNodes.clear();
        }
        return {
            partitioned: this.partitioned,
            isolatedNodes: Array.from(this.isolatedNodes),
        };
    }

    recordMessage(type, fromId, toId, term, accepted) {
        const entry = {
            id: `${Date.now()}-${this.messageLog.length + 1}`,
            type,
            fromId,
            toId,
            term,
            accepted,
        };
        this.messageLog.push(entry);
        if (this.messageLog.length > 40) {
            this.messageLog.shift();
        }
        return entry;
    }

    isCandidateLogUpToDate(candidate, peer) {
        const cLast = candidate.log[candidate.log.length - 1];
        const pLast = peer.log[peer.log.length - 1];
        const cTerm = cLast ? cLast.term : 0;
        const pTerm = pLast ? pLast.term : 0;
        if (cTerm !== pTerm) return cTerm > pTerm;
        return candidate.log.length >= peer.log.length;
    }

    startElection(nodeId, options = {}) {
        const candidate = this.getNode(nodeId);
        if (!candidate || !candidate.alive) {
            return {
                elected: false,
                leaderId: null,
                term: candidate ? candidate.currentTerm : 0,
                votes: 0,
                quorum: this.getMajorityQuorum(),
                reason: 'Candidate node is offline or does not exist.',
            };
        }

        const quorum = this.getMajorityQuorum();
        const denyIds = new Set(options.denyIds || []);
        const simulateSplitVote = Boolean(options.simulateSplitVote);

        candidate.currentTerm += 1;
        candidate.state = 'Candidate';
        candidate.votedFor = candidate.id;
        candidate.electionTimeoutMs = this.getRandomElectionTimeout();

        let votes = 1;
        const packets = [];

        for (const peer of this.nodes) {
            if (peer.id === candidate.id) continue;
            if (!this.canCommunicate(candidate, peer)) continue;

            if (simulateSplitVote && votes >= quorum - 1) {
                packets.push(this.recordMessage('RequestVote', candidate.id, peer.id, candidate.currentTerm, false));
                continue;
            }

            if (denyIds.has(peer.id)) {
                packets.push(this.recordMessage('RequestVote', candidate.id, peer.id, candidate.currentTerm, false));
                continue;
            }

            const canVoteInTerm =
                peer.currentTerm < candidate.currentTerm ||
                (peer.currentTerm === candidate.currentTerm &&
                    (peer.votedFor === null || peer.votedFor === candidate.id));

            const logOk = this.isCandidateLogUpToDate(candidate, peer);

            if (canVoteInTerm && logOk) {
                peer.currentTerm = candidate.currentTerm;
                peer.state = 'Follower';
                peer.votedFor = candidate.id;
                votes += 1;
                packets.push(this.recordMessage('RequestVote', candidate.id, peer.id, candidate.currentTerm, true));
            } else {
                packets.push(this.recordMessage('RequestVote', candidate.id, peer.id, candidate.currentTerm, false));
            }
        }

        if (votes >= quorum) {
            candidate.state = 'Leader';
            for (const peer of this.nodes) {
                if (peer.id !== candidate.id && peer.alive && peer.state === 'Leader' && this.canCommunicate(candidate, peer)) {
                    peer.state = 'Follower';
                    peer.currentTerm = candidate.currentTerm;
                }
            }
            return {
                elected: true,
                leaderId: candidate.id,
                term: candidate.currentTerm,
                votes,
                quorum,
                packets,
            };
        }

        return {
            elected: false,
            leaderId: null,
            term: candidate.currentTerm,
            votes,
            quorum,
            packets,
            reason: 'Split vote or insufficient quorum.',
        };
    }

    sendHeartbeats() {
        const leader = this.getLeader();
        if (!leader) {
            return {
                sent: false,
                leaderId: null,
                term: this.getHighestTerm(),
                acks: 0,
                packets: [],
                reason: 'No active leader in cluster.',
            };
        }

        let acks = 1;
        const packets = [];

        for (const peer of this.nodes) {
            if (peer.id === leader.id) continue;
            if (!this.canCommunicate(leader, peer)) continue;

            if (peer.currentTerm > leader.currentTerm) {
                leader.currentTerm = peer.currentTerm;
                leader.state = 'Follower';
                leader.votedFor = null;
                packets.push(this.recordMessage('AppendEntries', leader.id, peer.id, leader.currentTerm, false));
                return {
                    sent: false,
                    leaderId: null,
                    term: leader.currentTerm,
                    acks,
                    packets,
                    reason: `Leader stepped down due to higher term from node ${peer.id}.`,
                };
            }

            peer.currentTerm = leader.currentTerm;
            peer.state = 'Follower';
            peer.log = leader.log.map((entry) => ({ ...entry }));
            peer.commitIndex = leader.commitIndex;
            acks += 1;
            packets.push(this.recordMessage('AppendEntries', leader.id, peer.id, leader.currentTerm, true));
        }

        return {
            sent: true,
            leaderId: leader.id,
            term: leader.currentTerm,
            acks,
            packets,
        };
    }

    replicateLog(command) {
        const leader = this.getLeader();
        if (!leader) {
            return {
                committed: false,
                reason: 'No active leader available to replicate log.',
            };
        }

        const quorum = this.getMajorityQuorum();
        const newEntry = {
            index: leader.log.length + 1,
            term: leader.currentTerm,
            command: String(command),
            committed: false,
        };
        leader.log.push(newEntry);

        let acks = 1;
        const packets = [];

        for (const peer of this.nodes) {
            if (peer.id === leader.id) continue;
            if (!this.canCommunicate(leader, peer)) continue;

            peer.currentTerm = leader.currentTerm;
            peer.state = 'Follower';
            peer.log = leader.log.map((entry) => ({ ...entry }));
            acks += 1;
            packets.push(this.recordMessage('ReplicateLog', leader.id, peer.id, leader.currentTerm, true));
        }

        if (acks >= quorum) {
            leader.commitIndex = leader.log.length;
            for (const entry of leader.log) {
                entry.committed = true;
            }
            for (const peer of this.nodes) {
                if (peer.id !== leader.id && this.canCommunicate(leader, peer)) {
                    peer.commitIndex = leader.commitIndex;
                    peer.log = leader.log.map((entry) => ({ ...entry }));
                }
            }
            return {
                committed: true,
                index: newEntry.index,
                term: leader.currentTerm,
                command: newEntry.command,
                acks,
                quorum,
                packets,
            };
        }

        return {
            committed: false,
            index: newEntry.index,
            term: leader.currentTerm,
            command: newEntry.command,
            acks,
            quorum,
            packets,
            reason: 'Quorum not reached; entry remains uncommitted.',
        };
    }

    handleNodeFailure(nodeId) {
        const target = this.getNode(nodeId);
        if (!target || !target.alive) {
            return {
                handled: false,
                failedNodeId: nodeId,
                wasLeader: false,
                replacement: null,
                reason: 'Node not found or already offline.',
            };
        }

        const wasLeader = target.state === 'Leader';
        target.alive = false;
        target.state = 'Dead';

        if (!wasLeader) {
            return {
                handled: true,
                failedNodeId: target.id,
                wasLeader: false,
                replacement: null,
            };
        }

        const candidates = this.nodes
            .filter((node) => node.alive)
            .sort((a, b) => {
                const reachA = this.nodes.filter((p) => this.canCommunicate(a, p)).length;
                const reachB = this.nodes.filter((p) => this.canCommunicate(b, p)).length;
                if (reachB !== reachA) return reachB - reachA;
                return b.log.length - a.log.length || a.id - b.id;
            });

        let replacement = null;
        for (const candidate of candidates) {
            const result = this.startElection(candidate.id);
            if (result.elected) {
                replacement = result;
                break;
            }
        }

        return {
            handled: true,
            failedNodeId: target.id,
            wasLeader: true,
            replacement,
        };
    }

    reviveNode(nodeId) {
        const target = this.getNode(nodeId);
        if (!target || target.alive) {
            return { revived: false };
        }
        target.alive = true;
        target.state = 'Follower';
        target.currentTerm = this.getHighestTerm();
        target.votedFor = null;
        target.electionTimeoutMs = this.getRandomElectionTimeout();
        return { revived: true, nodeId: target.id, term: target.currentTerm };
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const clusterSizeSelect = document.getElementById('cluster-size');
        const termCounterEl = document.getElementById('term-counter');
        const quorumCounterEl = document.getElementById('quorum-counter');
        const leaderStatusEl = document.getElementById('leader-status');
        const clusterGridEl = document.getElementById('cluster-grid');
        const packetLayerEl = document.getElementById('packet-layer');
        const logTableBodyEl = document.getElementById('log-table-body');
        const eventFeedEl = document.getElementById('event-feed');

        const partitionBtn = document.getElementById('toggle-partition-btn');
        const heartbeatBtn = document.getElementById('send-heartbeat-btn');
        const electionBtn = document.getElementById('start-election-btn');
        const replicateForm = document.getElementById('replicate-form');
        const commandInput = document.getElementById('radar-command');

        if (!clusterGridEl) return;

        let cluster = new WeatherRadarAtlasRaftCluster(Number(clusterSizeSelect?.value || 5));
        cluster.startElection(1);

        function appendFeed(text) {
            if (!eventFeedEl) return;
            const item = document.createElement('li');
            item.textContent = `[Term ${cluster.getHighestTerm()}] ${text}`;
            eventFeedEl.prepend(item);
            while (eventFeedEl.children.length > 8) {
                eventFeedEl.removeChild(eventFeedEl.lastChild);
            }
        }

        function animatePackets(packets = []) {
            if (!packetLayerEl || !packets.length) return;
            packets.forEach((pkt, idx) => {
                const fromEl = clusterGridEl.querySelector(`[data-node-id="${pkt.fromId}"]`);
                const toEl = clusterGridEl.querySelector(`[data-node-id="${pkt.toId}"]`);
                if (!fromEl || !toEl) return;

                const layerRect = packetLayerEl.getBoundingClientRect();
                const fromRect = fromEl.getBoundingClientRect();
                const toRect = toEl.getBoundingClientRect();

                const startX = fromRect.left - layerRect.left + fromRect.width / 2;
                const startY = fromRect.top - layerRect.top + fromRect.height / 2;
                const endX = toRect.left - layerRect.left + toRect.width / 2;
                const endY = toRect.top - layerRect.top + toRect.height / 2;

                const dot = document.createElement('div');
                dot.className = `raft-packet raft-packet--${pkt.type.toLowerCase()}`;
                dot.style.setProperty('--start-x', `${startX}px`);
                dot.style.setProperty('--start-y', `${startY}px`);
                dot.style.setProperty('--end-x', `${endX}px`);
                dot.style.setProperty('--end-y', `${endY}px`);
                dot.style.animationDelay = `${idx * 70}ms`;

                packetLayerEl.appendChild(dot);
                dot.addEventListener('animationend', () => dot.remove());
            });
        }

        function render() {
            const leader = cluster.getLeader();
            if (termCounterEl) termCounterEl.textContent = String(cluster.getHighestTerm());
            if (quorumCounterEl) quorumCounterEl.textContent = `${cluster.getMajorityQuorum()} / ${cluster.nodeCount}`;
            if (leaderStatusEl) {
                leaderStatusEl.textContent = leader ? `${leader.name}` : 'No Leader (Election Needed)';
            }

            if (partitionBtn) {
                partitionBtn.textContent = cluster.partitioned ? 'Heal Network Partition' : 'Partition Network';
                partitionBtn.classList.toggle('is-active', cluster.partitioned);
            }

            clusterGridEl.innerHTML = '';
            clusterGridEl.dataset.count = String(cluster.nodeCount);

            cluster.nodes.forEach((node) => {
                const card = document.createElement('article');
                const stateClass = node.alive ? node.state.toLowerCase() : 'dead';
                const isIsolated = cluster.partitioned && cluster.isolatedNodes.has(node.id);
                card.className = `node-card node-card--${stateClass}${isIsolated ? ' node-card--isolated' : ''}`;
                card.dataset.nodeId = String(node.id);

                card.innerHTML = `
          <header class="node-card__header">
            <span class="node-card__title">${node.name}</span>
            <span class="node-card__badge">${node.alive ? node.state : 'Offline'}</span>
          </header>
          <dl class="node-card__meta">
            <div><dt>Term</dt><dd>${node.currentTerm}</dd></div>
            <div><dt>Commit</dt><dd>${node.commitIndex}</dd></div>
            <div><dt>Entries</dt><dd>${node.log.length}</dd></div>
            <div><dt>Timeout</dt><dd>${node.electionTimeoutMs}ms</dd></div>
            <div><dt>Partition</dt><dd>${isIsolated ? 'Zone B' : 'Zone A'}</dd></div>
          </dl>
          <div class="node-card__actions">
            <button type="button" class="btn-node-elect" data-action="elect" data-id="${node.id}" ${!node.alive ? 'disabled' : ''}>Elect</button>
            ${node.alive
                        ? `<button type="button" class="btn-node-kill" data-action="kill" data-id="${node.id}">Kill Node</button>`
                        : `<button type="button" class="btn-node-revive" data-action="revive" data-id="${node.id}">Revive</button>`
                    }
          </div>
        `;
                clusterGridEl.appendChild(card);
            });

            if (logTableBodyEl) {
                const leaderLog = leader ? leader.log : (cluster.nodes.find((n) => n.log.length > 0)?.log || []);
                if (leaderLog.length === 0) {
                    logTableBodyEl.innerHTML = '<tr><td colspan="4" class="empty-log">No radar telemetry or scan commands replicated yet.</td></tr>';
                } else {
                    logTableBodyEl.innerHTML = leaderLog
                        .map(
                            (entry) => `
              <tr>
                <td>#${entry.index}</td>
                <td>Term ${entry.term}</td>
                <td><code>${entry.command}</code></td>
                <td><span class="commit-pill ${entry.committed ? 'is-committed' : 'is-pending'}">${entry.committed ? 'Committed' : 'Uncommitted'}</span></td>
              </tr>`
                        )
                        .join('');
                }
            }
        }

        clusterGridEl.addEventListener('click', (event) => {
            const btn = event.target.closest('button[data-action]');
            if (!btn) return;
            const id = Number(btn.dataset.id);
            const action = btn.dataset.action;

            if (action === 'kill') {
                const res = cluster.handleNodeFailure(id);
                appendFeed(
                    res.wasLeader
                        ? `Node ${id} killed! Replacement leader: ${res.replacement?.elected ? `Radar-Node-${res.replacement.leaderId}` : 'None'}`
                        : `Node ${id} killed.`
                );
                render();
                if (res.replacement?.packets) animatePackets(res.replacement.packets);
            } else if (action === 'revive') {
                cluster.reviveNode(id);
                appendFeed(`Node ${id} revived as Follower.`);
                render();
            } else if (action === 'elect') {
                const res = cluster.startElection(id);
                appendFeed(
                    res.elected
                        ? `Radar-Node-${id} won election (${res.votes}/${res.quorum} votes).`
                        : `Radar-Node-${id} election failed (${res.votes}/${res.quorum} votes).`
                );
                render();
                animatePackets(res.packets);
            }
        });

        clusterSizeSelect?.addEventListener('change', () => {
            cluster = new WeatherRadarAtlasRaftCluster(Number(clusterSizeSelect.value));
            cluster.startElection(1);
            appendFeed(`Reinitialized ${cluster.nodeCount}-node Weather Radar Atlas cluster.`);
            render();
        });

        partitionBtn?.addEventListener('click', () => {
            const res = cluster.togglePartition();
            appendFeed(
                res.partitioned
                    ? `Network partitioned! Isolated nodes: [${res.isolatedNodes.join(', ')}].`
                    : 'Network partition healed.'
            );
            render();
        });

        heartbeatBtn?.addEventListener('click', () => {
            const res = cluster.sendHeartbeats();
            appendFeed(
                res.sent
                    ? `Leader Radar-Node-${res.leaderId} sent heartbeats (${res.acks} acks).`
                    : res.reason
            );
            render();
            animatePackets(res.packets);
        });

        electionBtn?.addEventListener('click', () => {
            const candidate = cluster.nodes.find((n) => n.alive && n.state !== 'Leader') || cluster.nodes.find((n) => n.alive);
            if (!candidate) return;
            const res = cluster.startElection(candidate.id);
            appendFeed(
                res.elected
                    ? `Radar-Node-${candidate.id} elected Leader in Term ${res.term}.`
                    : `Split vote or quorum failure for Radar-Node-${candidate.id}.`
            );
            render();
            animatePackets(res.packets);
        });

        replicateForm?.addEventListener('submit', (event) => {
            event.preventDefault();
            const cmd = commandInput?.value.trim();
            if (!cmd) return;
            const res = cluster.replicateLog(cmd);
            appendFeed(
                res.committed
                    ? `Committed "${res.command}" (#${res.index}) with ${res.acks}/${res.quorum} acks.`
                    : `Failed to commit "${cmd}": ${res.reason}`
            );
            if (commandInput) commandInput.value = '';
            render();
            if (res.packets) animatePackets(res.packets);
        });

        render();
    });
}
