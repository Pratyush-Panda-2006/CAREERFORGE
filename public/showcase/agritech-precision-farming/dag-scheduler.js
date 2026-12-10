export class AgritechPrecisionFarmingDagScheduler {
  constructor() {
    this.tasks = new Map();
  }

  /** Registers or updates a task node with duration and prerequisite task IDs. */
  addTask(id, duration = 1, deps = []) {
    const cleanId = String(id).trim();
    if (!cleanId) throw new Error('Task id must be non-empty');
    this.tasks.set(cleanId, {
      id: cleanId,
      duration: Math.max(0, Number(duration) || 0),
      deps: [...new Set((deps ?? []).map((d) => String(d).trim()).filter(Boolean))],
    });
    return this.tasks.get(cleanId);
  }

  /** Runs 3-color DFS to detect cyclic dependencies in the task graph. */
  detectCycle() {
    const color = new Map();
    const stack = [];
    let cyclePath = [];

    const visit = (nodeId) => {
      color.set(nodeId, 1);
      stack.push(nodeId);
      const task = this.tasks.get(nodeId);
      for (const dep of task?.deps ?? []) {
        if (!this.tasks.has(dep)) continue;
        const c = color.get(dep) ?? 0;
        if (c === 1) {
          const idx = stack.indexOf(dep);
          cyclePath = [...stack.slice(idx), dep];
          return true;
        }
        if (c === 0 && visit(dep)) return true;
      }
      stack.pop();
      color.set(nodeId, 2);
      return false;
    };

    for (const id of this.tasks.keys()) {
      if ((color.get(id) ?? 0) === 0 && visit(id)) {
        return { hasCycle: true, cycle: cyclePath };
      }
    }
    return { hasCycle: false, cycle: [] };
  }

  /** Computes Kahn's topological execution order; throws on cycles or missing deps. */
  topologicalSort() {
    const inDegree = new Map();
    const dependents = new Map();
    for (const id of this.tasks.keys()) {
      inDegree.set(id, 0);
      dependents.set(id, []);
    }
    for (const [id, task] of this.tasks.entries()) {
      for (const dep of task.deps) {
        if (!this.tasks.has(dep)) throw new Error(`Unknown dependency "${dep}" for task "${id}"`);
        inDegree.set(id, inDegree.get(id) + 1);
        dependents.get(dep).push(id);
      }
    }

    const queue = [];
    for (const [id, deg] of inDegree.entries()) {
      if (deg === 0) queue.push(id);
    }

    const order = [];
    while (queue.length > 0) {
      const curr = queue.shift();
      order.push(curr);
      for (const next of dependents.get(curr)) {
        inDegree.set(next, inDegree.get(next) - 1);
        if (inDegree.get(next) === 0) queue.push(next);
      }
    }

    if (order.length !== this.tasks.size) {
      throw new Error('Cycle detected: cannot topologically sort cyclic graph');
    }
    return order;
  }

  /** Groups tasks into parallel execution waves based on dependency depth. */
  computeExecutionWaves() {
    const order = this.topologicalSort();
    const waveOf = new Map();
    const waves = [];

    for (const id of order) {
      const deps = this.tasks.get(id).deps;
      const depth = deps.length ? Math.max(...deps.map((d) => waveOf.get(d))) + 1 : 0;
      waveOf.set(id, depth);
      if (!waves[depth]) waves[depth] = [];
      waves[depth].push(id);
    }
    return waves;
  }

  /** Computes critical path duration and sequence of tasks across the DAG. */
  computeCriticalPath() {
    const order = this.topologicalSort();
    const earliestFinish = new Map();
    const prevNode = new Map();

    for (const id of order) {
      const task = this.tasks.get(id);
      let bestStart = 0;
      let bestPrev = null;
      for (const dep of task.deps) {
        const depFinish = earliestFinish.get(dep) ?? 0;
        if (depFinish > bestStart) {
          bestStart = depFinish;
          bestPrev = dep;
        }
      }
      earliestFinish.set(id, bestStart + task.duration);
      prevNode.set(id, bestPrev);
    }

    let endId = null;
    let totalDuration = 0;
    for (const [id, fin] of earliestFinish.entries()) {
      if (fin >= totalDuration) {
        totalDuration = fin;
        endId = id;
      }
    }

    const path = [];
    let cursor = endId;
    while (cursor !== null) {
      path.unshift(cursor);
      cursor = prevNode.get(cursor) ?? null;
    }
    return { totalDuration, path };
  }
}

if (typeof document !== 'undefined') {
  const dag = new AgritechPrecisionFarmingDagScheduler();
  dag.addTask('ingest', 2, []);
  dag.addTask('validate', 3, ['ingest']);
  dag.addTask('enrich', 5, ['ingest']);
  dag.addTask('publish', 2, ['validate', 'enrich']);

  const $ = (id) => document.getElementById(id);

  const render = () => {
    const cycle = dag.detectCycle();
    const badge = $('cycle-badge');
    const wavesBox = $('waves');
    if (cycle.hasCycle) {
      if (badge) {
        badge.className = 'badge fail';
        badge.textContent = `Cycle detected: ${cycle.cycle.join(' -> ')}`;
      }
      wavesBox?.replaceChildren();
      return;
    }

    const waves = dag.computeExecutionWaves();
    const critical = dag.computeCriticalPath();
    const criticalSet = new Set(critical.path);
    if (badge) {
      badge.className = 'badge pass';
      badge.textContent = `Acyclic DAG · Critical path: ${critical.path.join(' → ')} (${critical.totalDuration}u)`;
    }
    if (wavesBox) {
      wavesBox.replaceChildren(
        ...waves.map((wave, idx) => {
          const col = document.createElement('section');
          col.className = 'wave-col';
          const h = document.createElement('h2');
          h.textContent = `Wave ${idx + 1}`;
          col.append(h);
          for (const id of wave) {
            const t = dag.tasks.get(id);
            const card = document.createElement('div');
            card.className = 'task-node' + (criticalSet.has(id) ? ' critical' : '');
            card.textContent = `${t.id} (${t.duration}u)`;
            col.append(card);
          }
          return col;
        })
      );
    }
  };

  $('btn-add-task')?.addEventListener('click', () => {
    const id = $('task-id').value.trim();
    const dur = Number($('task-dur').value) || 1;
    const deps = $('task-deps').value.split(',').map((s) => s.trim()).filter(Boolean);
    if (!id) return;
    dag.addTask(id, dur, deps);
    render();
  });

  render();
}
