export class EcommerceStoreEdfScheduler {
  constructor() {
    this.tasks = [];
    this.missed = [];
  }

  addPeriodicTask(id, execTime, period) {
    this.tasks.push({ id, execTime, period });
  }

  computeUtilization() {
    return this.tasks.reduce((sum, t) => sum + t.execTime / t.period, 0);
  }

  simulate(totalTicks = 20) {
    this.missed = [];
    const jobs = [];
    const timeline = [];

    for (let tick = 0; tick < totalTicks; tick += 1) {
      for (const task of this.tasks) {
        if (tick % task.period === 0) {
          jobs.push({
            taskId: task.id,
            remaining: task.execTime,
            deadline: tick + task.period
          });
        }
      }

      for (const job of jobs) {
        if (job.remaining > 0 && tick >= job.deadline) {
          this.missed.push({ tick, taskId: job.taskId, deadline: job.deadline });
          job.remaining = 0;
        }
      }

      const active = jobs.filter((j) => j.remaining > 0);
      active.sort((a, b) => a.deadline - b.deadline);
      if (active.length > 0) {
        active[0].remaining -= 1;
        timeline.push({ tick, taskId: active[0].taskId });
      } else {
        timeline.push({ tick, taskId: 'IDLE' });
      }
    }
    return timeline;
  }

  getMissedDeadlines() {
    return [...this.missed];
  }
}

if (typeof document !== 'undefined') {
  const edf = new EcommerceStoreEdfScheduler();
  edf.addPeriodicTask('T1', 1, 4);
  edf.addPeriodicTask('T2', 2, 5);
  const stage = document.getElementById('edf-stage');
  const render = () => {
    const tl = edf.simulate(12);
    stage.innerHTML = `<div>U=${edf.computeUtilization().toFixed(2)} | Missed=${edf.getMissedDeadlines().length}</div>` +
      tl.map((s) => `<span class="pill ${s.taskId === 'IDLE' ? '' : 'hit'}">t${s.tick}:${s.taskId}</span>`).join('');
  };
  document.getElementById('edf-run')?.addEventListener('click', render);
  render();
}
