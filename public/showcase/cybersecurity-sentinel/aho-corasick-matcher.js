export class CybersecuritySentinelAhoCorasick {
  constructor() {
    this.nodes = [{ next: new Map(), fail: 0, outputs: [] }];
    this.built = false;
  }
  addPattern(pattern) {
    if (!pattern || typeof pattern !== 'string') return;
    let state = 0;
    for (const ch of pattern) {
      if (!this.nodes[state].next.has(ch)) {
        this.nodes.push({ next: new Map(), fail: 0, outputs: [] });
        this.nodes[state].next.set(ch, this.nodes.length - 1);
      }
      state = this.nodes[state].next.get(ch);
    }
    if (!this.nodes[state].outputs.includes(pattern)) {
      this.nodes[state].outputs.push(pattern);
    }
    this.built = false;
  }
  buildFailureLinks() {
    const queue = [];
    for (const nextState of this.nodes[0].next.values()) {
      this.nodes[nextState].fail = 0;
      queue.push(nextState);
    }
    let head = 0;
    while (head < queue.length) {
      const curr = queue[head++];
      for (const [ch, nxt] of this.nodes[curr].next.entries()) {
        let f = this.nodes[curr].fail;
        while (f !== 0 && !this.nodes[f].next.has(ch)) {
          f = this.nodes[f].fail;
        }
        const failTarget = this.nodes[f].next.get(ch) ?? 0;
        this.nodes[nxt].fail = failTarget === nxt ? 0 : failTarget;
        for (const out of this.nodes[this.nodes[nxt].fail].outputs) {
          if (!this.nodes[nxt].outputs.includes(out)) {
            this.nodes[nxt].outputs.push(out);
          }
        }
        queue.push(nxt);
      }
    }
    this.built = true;
  }
  search(text) {
    if (!text) return [];
    if (!this.built) this.buildFailureLinks();
    const matches = [];
    let state = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      while (state !== 0 && !this.nodes[state].next.has(ch)) {
        state = this.nodes[state].fail;
      }
      state = this.nodes[state].next.get(ch) ?? 0;
      for (const pattern of this.nodes[state].outputs) {
        matches.push({ pattern, index: i - pattern.length + 1, end: i + 1 });
      }
    }
    return matches;
  }
}
if (typeof document !== 'undefined') {
  const dictIn = document.getElementById('dict-in'); const textIn = document.getElementById('text-in');
  const outEl = document.getElementById('ac-out'); const statsEl = document.getElementById('ac-stats');
  const runScan = () => {
    const ac = new CybersecuritySentinelAhoCorasick();
    dictIn.value.split(',').map((s) => s.trim()).filter(Boolean).forEach((p) => ac.addPattern(p));
    ac.buildFailureLinks();
    const text = textIn.value;
    const hits = ac.search(text);
    statsEl.textContent = `States: ${ac.nodes.length} · Matches: ${hits.length}`;
    outEl.innerHTML = hits.map((h) => `<span class="badge" style="margin:2px">${h.pattern}@${h.index}</span>`).join(' ') || 'No matches';
  };
  document.getElementById('scan-btn').addEventListener('click', runScan);
  runScan();
}