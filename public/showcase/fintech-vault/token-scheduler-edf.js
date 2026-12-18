export class FintechVaultEdfScheduler {
  constructor() {
    this.tasks = [];
    this.timeline = [];
    this.missedDeadlines = [];
  }

  addPeriodicTask(id, execTime, period) {
    if (execTime <= 0 || period <= 0) {
      throw new Error('execTime and period must be positive');
    }
    this.tasks.push({ id: String(id), execTime, period });
    return this;
  }

  computeUtilization() {
    return this.tasks.reduce((sum, t) => sum + t.execTime / t.period, 0);
  }

  simulate(totalTicks = 20) {
    this.timeline = [];
    this.missedDeadlines = [];
    const activeJobs = [];
    let lastRunningId = null;

    for (let tick = 0; tick < totalTicks; tick++) {
      // Release new periodic jobs
      for (const task of this.tasks) {
        if (tick % task.period === 0) {
          activeJobs.push({
            id: task.id,
            remaining: task.execTime,
            deadline: tick + task.period,
            release: tick,
          });
        }
      }

      // Check for missed deadlines at start of tick
      for (let i = activeJobs.length - 1; i >= 0; i--) {
        if (activeJobs[i].deadline <= tick && activeJobs[i].remaining > 0) {
          this.missedDeadlines.push({
            id: activeJobs[i].id,
            tick,
            deadline: activeJobs[i].deadline,
          });
          activeJobs.splice(i, 1);
        }
      }

      if (activeJobs.length === 0) {
        this.timeline.push({ tick, taskId: 'IDLE', preempted: false });
        lastRunningId = null;
        continue;
      }

      // Pick job with earliest deadline (tie-break by release, then id)
      activeJobs.sort(
        (a, b) =>
          a.deadline - b.deadline ||
          a.release - b.release ||
          a.id.localeCompare(b.id)
      );

      const current = activeJobs[0];
      const preempted =
        lastRunningId !== null &&
        lastRunningId !== current.id &&
        activeJobs.some((j) => j.id === lastRunningId && j.remaining > 0);

      current.remaining -= 1;
      this.timeline.push({ tick, taskId: current.id, preempted });
      lastRunningId = current.remaining > 0 ? current.id : null;

      if (current.remaining === 0) {
        activeJobs.shift();
      }
    }

    return this.timeline;
  }

  getMissedDeadlines() {
    return this.missedDeadlines.slice();
  }
}

export default FintechVaultEdfScheduler;

if (typeof document !== 'undefined') {
  const scheduler = new FintechVaultEdfScheduler()
    .addPeriodicTask('T1', 1, 4)
    .addPeriodicTask('T2', 2, 5);

  const utilEl = document.getElementById('edf-util');
  const schedEl = document.getElementById('edf-sched');
  const missesEl = document.getElementById('edf-misses');
  const ganttEl = document.getElementById('edf-gantt');

  const render = () => {
    const timeline = scheduler.simulate(20);
    const u = scheduler.computeUtilization();
    const misses = scheduler.getMissedDeadlines();
    if (utilEl) utilEl.textContent = u.toFixed(2);
    if (schedEl) schedEl.textContent = u <= 1.0 ? 'Yes' : 'No';
    if (missesEl) missesEl.textContent = String(misses.length);
    if (ganttEl) {
      ganttEl.innerHTML = timeline
        .map(
          (slot) =>
            `<div class="tick ${slot.taskId === 'IDLE' ? 'idle' : ''} ${
              slot.preempted ? 'preempted' : ''
            }">t=${slot.tick}<br/>${slot.taskId}</div>`
        )
        .join('');
    }
  };

  document.getElementById('edf-add')?.addEventListener('click', () => {
    const id = document.getElementById('edf-id')?.value || 'T';
    const c = Number(document.getElementById('edf-exec')?.value || 1);
    const p = Number(document.getElementById('edf-period')?.value || 4);
    scheduler.addPeriodicTask(id, c, p);
    render();
  });

  document.getElementById('edf-sim')?.addEventListener('click', render);
  render();
}
