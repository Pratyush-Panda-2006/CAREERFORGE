export class CybersecuritySentinelEdfScheduler {
  constructor() {
    this.tasks = [];
    this.lastTimeline = [];
    this.missedDeadlines = [];
  }

  addPeriodicTask(id, execTime, period) {
    if (execTime <= 0 || period <= 0) {
      throw new Error('Execution time and period must be positive');
    }
    this.tasks.push({ id, execTime, period });
  }

  computeUtilization() {
    return this.tasks.reduce((sum, t) => sum + t.execTime / t.period, 0);
  }

  simulate(totalTicks = 20) {
    const activeJobs = [];
    const timeline = [];
    const misses = [];
    let prevRunning = null;

    for (let tick = 0; tick < totalTicks; tick++) {
      for (const task of this.tasks) {
        if (tick % task.period === 0) {
          activeJobs.push({
            taskId: task.id,
            remaining: task.execTime,
            deadline: tick + task.period
          });
        }
      }

      for (let i = activeJobs.length - 1; i >= 0; i--) {
        if (tick >= activeJobs[i].deadline && activeJobs[i].remaining > 0) {
          misses.push({ tick, taskId: activeJobs[i].taskId, deadline: activeJobs[i].deadline });
          activeJobs.splice(i, 1);
        }
      }

      activeJobs.sort((a, b) => a.deadline - b.deadline || a.taskId.localeCompare(b.taskId));
      const job = activeJobs[0] ?? null;
      if (job) {
        const preempted = prevRunning !== null && prevRunning !== job.taskId;
        timeline.push({ tick, taskId: job.taskId, preempted });
        job.remaining--;
        prevRunning = job.remaining > 0 ? job.taskId : null;
        if (job.remaining === 0) activeJobs.shift();
      } else {
        timeline.push({ tick, taskId: null, preempted: false });
        prevRunning = null;
      }
    }

    this.lastTimeline = timeline;
    this.missedDeadlines = misses;
    return timeline;
  }

  getMissedDeadlines() {
    return this.missedDeadlines;
  }
}

if (typeof document !== 'undefined') {
  const edf = new CybersecuritySentinelEdfScheduler();
  edf.addPeriodicTask('T1', 1, 4);
  edf.addPeriodicTask('T2', 2, 5);

  const ganttEl = document.getElementById('gantt-bar');
  const statusEl = document.getElementById('edf-status');
  const missEl = document.getElementById('miss-log');

  const render = () => {
    const ticks = Number(document.getElementById('sim-ticks').value) || 20;
    const timeline = edf.simulate(ticks);
    const util = edf.computeUtilization();
    statusEl.textContent = `CPU Utilization U = ${util.toFixed(3)} (${util <= 1 ? 'Schedulable' : 'Overloaded'})`;
    ganttEl.innerHTML = timeline.map((slot) => (
      `<div class="gantt-tick ${slot.taskId ? 'busy' : ''} ${slot.preempted ? 'preempt' : ''}">${slot.taskId ?? '·'}</div>`
    )).join('');
    const misses = edf.getMissedDeadlines();
    missEl.textContent = misses.length
      ? `Missed deadlines: ${misses.map((m) => `${m.taskId}@t=${m.tick}`).join(', ')}`
      : 'Zero deadline misses';
  };

  document.getElementById('add-task-btn').addEventListener('click', () => {
    const id = document.getElementById('task-id').value.trim();
    const exec = Number(document.getElementById('task-exec').value);
    const period = Number(document.getElementById('task-period').value);
    if (!id || exec <= 0 || period <= 0) return;
    edf.addPeriodicTask(id, exec, period);
    render();
  });

  document.getElementById('sim-btn').addEventListener('click', render);
  render();
}
