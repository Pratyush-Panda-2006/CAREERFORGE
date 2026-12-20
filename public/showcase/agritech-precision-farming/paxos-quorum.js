export class AgritechPrecisionFarmingPaxosCluster {
  constructor(acceptorCount = 5) {
    this.acceptors = Array.from({ length: acceptorCount }, (_, i) => ({
      id: `acc-${i}`,
      promisedN: 0,
      acceptedN: 0,
      acceptedValue: null
    }));
    this.activeProposal = null;
    this.chosenValue = null;
  }

  get quorumSize() {
    return Math.floor(this.acceptors.length / 2) + 1;
  }

  prepare(proposerId, n, value) {
    this.activeProposal = { proposerId, n, value, promises: [] };
    for (const acc of this.acceptors) {
      if (n > acc.promisedN) {
        acc.promisedN = n;
        this.receivePromise(acc.id, {
          ok: true,
          acceptedN: acc.acceptedN,
          acceptedValue: acc.acceptedValue
        });
      }
    }
    return this.activeProposal.promises.length >= this.quorumSize;
  }

  receivePromise(acceptorId, promise) {
    if (!this.activeProposal || !promise.ok) return false;
    this.activeProposal.promises.push({ acceptorId, ...promise });
    return true;
  }

  proposeAccept() {
    if (!this.activeProposal || this.activeProposal.promises.length < this.quorumSize) {
      return false;
    }
    let highestN = 0;
    let adoptedValue = this.activeProposal.value;
    for (const p of this.activeProposal.promises) {
      if (p.acceptedN > highestN && p.acceptedValue !== null) {
        highestN = p.acceptedN;
        adoptedValue = p.acceptedValue;
      }
    }
    let accepts = 0;
    for (const acc of this.acceptors) {
      if (this.activeProposal.n >= acc.promisedN) {
        acc.acceptedN = this.activeProposal.n;
        acc.acceptedValue = adoptedValue;
        accepts += 1;
      }
    }
    if (accepts >= this.quorumSize) {
      this.chosenValue = adoptedValue;
      return true;
    }
    return false;
  }

  getChosenValue() {
    return this.chosenValue;
  }
}

if (typeof document !== 'undefined') {
  const px = new AgritechPrecisionFarmingPaxosCluster(5);
  px.prepare('p1', 1, 'leader-A');
  px.proposeAccept();
  document.getElementById('px-stage').textContent = `Chosen consensus value: ${px.getChosenValue()}`;
}
