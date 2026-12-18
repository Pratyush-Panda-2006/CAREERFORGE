export class CybersecuritySentinelPaxosCluster {
  constructor(acceptorCount = 5) {
    this.acceptorCount = acceptorCount;
    this.quorumSize = Math.floor(acceptorCount / 2) + 1;
    this.acceptors = Array.from({ length: acceptorCount }, (_, id) => ({
      id, online: true, promisedN: 0, acceptedN: 0, acceptedValue: null
    }));
    this.currentProposal = null;
    this.chosenValue = null;
  }
  toggleAcceptorOnline(id) {
    const a = this.acceptors[id]; if (!a) return false;
    a.online = !a.online; return a.online;
  }
  prepare(proposerId, n, value) {
    this.currentProposal = {
      proposerId, n, originalValue: value, valueToPropose: value,
      highestAcceptedN: 0, promises: [], acceptedCount: 0
    };
    const promises = [];
    for (const acc of this.acceptors) {
      if (!acc.online) continue;
      if (n > acc.promisedN) {
        acc.promisedN = n;
        const promise = { ok: true, acceptorId: acc.id, n, acceptedN: acc.acceptedN, acceptedValue: acc.acceptedValue };
        promises.push(promise);
        this.receivePromise(acc.id, promise);
      } else {
        promises.push({ ok: false, acceptorId: acc.id, promisedN: acc.promisedN });
      }
    }
    return promises;
  }
  receivePromise(acceptorId, promise) {
    if (!this.currentProposal || !promise || !promise.ok) return false;
    if (this.currentProposal.promises.some((p) => p.acceptorId === acceptorId)) return true;
    this.currentProposal.promises.push(promise);
    if (promise.acceptedN > this.currentProposal.highestAcceptedN && promise.acceptedValue !== null) {
      this.currentProposal.highestAcceptedN = promise.acceptedN;
      this.currentProposal.valueToPropose = promise.acceptedValue;
    }
    return true;
  }
  proposeAccept() {
    if (!this.currentProposal) return { accepted: false, chosenValue: this.chosenValue };
    if (this.currentProposal.promises.length < this.quorumSize) {
      return { accepted: false, chosenValue: this.chosenValue };
    }
    let acks = 0;
    for (const acc of this.acceptors) {
      if (!acc.online) continue;
      if (this.currentProposal.n >= acc.promisedN) {
        acc.promisedN = this.currentProposal.n;
        acc.acceptedN = this.currentProposal.n;
        acc.acceptedValue = this.currentProposal.valueToPropose;
        acks++;
      }
    }
    if (acks >= this.quorumSize) {
      this.chosenValue = this.currentProposal.valueToPropose;
      return { accepted: true, chosenValue: this.chosenValue };
    }
    return { accepted: false, chosenValue: this.chosenValue };
  }
  getChosenValue() {
    return this.chosenValue;
  }
}
if (typeof document !== 'undefined') {
  const cluster = new CybersecuritySentinelPaxosCluster(5);
  const grid = document.getElementById('acc-grid'); const statusEl = document.getElementById('paxos-status');
  const render = () => {
    grid.innerHTML = cluster.acceptors.map((a) => `<div class="node-card ${a.online ? 'infected' : 'partitioned'}" data-id="${a.id}" style="cursor:pointer">Acc ${a.id}<br/>prom:${a.promisedN} acc:${a.acceptedN}</div>`).join('');
    statusEl.textContent = `Chosen Value: ${cluster.getChosenValue() ?? 'NONE'}`;
  };
  grid.addEventListener('click', (ev) => { const c = ev.target.closest('[data-id]'); if (!c) return; cluster.toggleAcceptorOnline(Number(c.dataset.id)); render(); });
  document.getElementById('run-btn').addEventListener('click', () => {
    cluster.prepare('P1', Number(document.getElementById('prop-n').value) || 1, document.getElementById('prop-v').value);
    cluster.proposeAccept(); render();
  });
  render();
}