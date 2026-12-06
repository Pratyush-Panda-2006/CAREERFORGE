export class CybersecuritySentinelDagScheduler {
  constructor() {
    this.tasks = new Map();
  }

  addTask(id, duration = 1, deps = []) {
    this.tasks.set(id, { id, duration, deps: [...deps] });
  }

  detectCycle() {
    const state = new Map();
    const visit = (nodeId) => {
      const s = state.get(nodeId) || 0;
      if (s === 1) return true;
      if (s === 2) return false;
      state.set(nodeId, 1);
      const task = this.tasks.get(nodeId);
      if (task) {
        for (const dep of task.deps) {
          if (this.tasks.has(dep) && visit(dep)) return true;
        }
      }
      state.set(nodeId, 2);
      return false;
    };
    for (const id of this.tasks.keys()) {
      if (visit(id)) return true;
    }
    return false;
  }

  topologicalSort() {
    if (this.detectCycle()) {
      throw new Error('Cycle detected in task dependency graph');
    }
    const indegree = new Map();
    const adj = new Map();
    for (const id of this.tasks.keys()) {
      indegree.set(id, 0);
      adj.set(id, []);
    }
    for (const [id, task] of this.tasks.entries()) {
      for (const dep of task.deps) {
        if (this.tasks.has(dep)) {
          adj.get(dep).push(id);
          indegree.set(id, indegree.get(id) + 1);
        }
      }
    }
    const queue = [];
    for (const [id, deg] of indegree.entries()) {
      if (deg === 0) queue.push(id);
    }
    const order = [];
    while (queue.length > 0) {
      const curr = queue.shift();
      order.push(curr);
      for (const nxt of adj.get(curr)) {
        const nextDeg = indegree.get(nxt) - 1;
        indegree.set(nxt, nextDeg);
        if (nextDeg === 0) queue.push(nxt);
      }
    }
    return order;
  }

  computeExecutionWaves() {
    if (this.detectCycle()) {
      throw new Error('Cannot compute execution waves when graph contains a cycle');
    }
    const indegree = new Map();
    const adj = new Map();
    for (const id of this.tasks.keys()) {
      indegree.set(id, 0);
      adj.set(id, []);
    }
    for (const [id, task] of this.tasks.entries()) {
      for (const dep of task.deps) {
        if (this.tasks.has(dep)) {
          adj.get(dep).push(id);
          indegree.set(id, indegree.get(id) + 1);
        }
      }
    }
    let frontier = [];
    for (const [id, deg] of indegree.entries()) {
      if (deg === 0) frontier.push(id);
    }
    const waves = [];
    while (frontier.length > 0) {
      waves.push([...frontier]);
      const nextFrontier = [];
      for (const curr of frontier) {
        for (const nxt of adj.get(curr)) {
          const nextDeg = indegree.get(nxt) - 1;
          indegree.set(nxt, nextDeg);
          if (nextDeg === 0) nextFrontier.push(nxt);
        }
      }
      frontier = nextFrontier;
    }
    return waves;
  }
}

if (typeof document !== 'undefined') {
  const dag = new CybersecuritySentinelDagScheduler();
  dag.addTask('fetch', 2, []);
  dag.addTask('build', 4, ['fetch']);
  dag.addTask('lint', 2, ['fetch']);
  dag.addTask('test', 3, ['build', 'lint']);

  const render = () => {
    document.getElementById('dag-count').textContent = String(dag.tasks.size);
    const hasCycle = dag.detectCycle();
    document.getElementById('dag-cycle').textContent = hasCycle ? 'YES' : 'No';
    const stageEl = document.getElementById('dag-stage');
    if (hasCycle) {
      document.getElementById('dag-waves').textContent = '0';
      stageEl.innerHTML = '<div class="pill err">Cycle detected in DAG!</div>';
      return;
    }
    const waves = dag.computeExecutionWaves();
    document.getElementById('dag-waves').textContent = String(waves.length);
    stageEl.innerHTML = waves
      .map((w, idx) => `<div class="row"><span class="badge">Wave ${idx + 1}</span>${w.map((id) => `<span class="pill hit">${id}</span>`).join('')}</div>`)
      .join('');
  };

  document.getElementById('dag-add')?.addEventListener('click', () => {
    const id = document.getElementById('dag-id').value.trim();
    const dur = Number(document.getElementById('dag-dur').value) || 1;
    const deps = document.getElementById('dag-deps').value.split(',').map((s) => s.trim()).filter(Boolean);
    if (id) dag.addTask(id, dur, deps);
    document.getElementById('dag-log').textContent = `Added task ${id}`;
    render();
  });
  document.getElementById('dag-run')?.addEventListener('click', render);
  render();
}
