export class SaasLaunchpadEdfScheduler {
  constructor() { this.tasks = []; this.missedDeadlines = []; }
  addPeriodicTask(id, execTime, period) { if (execTime <= 0 || period <= 0) throw new Error('Invalid task'); this.tasks.push({ id, execTime, period }); }
  computeUtilization() { return this.tasks.reduce((s, t) => s + t.execTime / t.period, 0); }
  simulate(totalTicks = 20) {
    const jobs = []; const timeline = []; const misses = []; let prev = null;
    for (let tick = 0; tick < totalTicks; tick++) {
      for (const t of this.tasks) if (tick % t.period === 0) jobs.push({ taskId: t.id, remaining: t.execTime, deadline: tick + t.period });
      for (let i = jobs.length - 1; i >= 0; i--) if (tick >= jobs[i].deadline && jobs[i].remaining > 0) { misses.push({ tick, taskId: jobs[i].taskId }); jobs.splice(i, 1); }
      jobs.sort((a, b) => a.deadline - b.deadline || a.taskId.localeCompare(b.taskId));
      const j = jobs[0] ?? null;
      if (j) { timeline.push({ tick, taskId: j.taskId, preempted: prev !== null && prev !== j.taskId }); j.remaining--; prev = j.remaining > 0 ? j.taskId : null; if (j.remaining === 0) jobs.shift(); }
      else { timeline.push({ tick, taskId: null, preempted: false }); prev = null; }
    }
    this.missedDeadlines = misses; return timeline;
  }
  getMissedDeadlines() { return this.missedDeadlines; }
}
if (typeof document !== 'undefined') {
  const edf = new SaasLaunchpadEdfScheduler(); edf.addPeriodicTask('T1', 1, 4); edf.addPeriodicTask('T2', 2, 5);
  const tl = edf.simulate(20);
  document.getElementById('gantt-bar').innerHTML = tl.map((s) => `<div class="gantt-tick ${s.taskId ? 'busy' : ''}">${s.taskId ?? '·'}</div>`).join('');
  document.getElementById('edf-status').textContent = `U=${edf.computeUtilization().toFixed(2)}`;
}