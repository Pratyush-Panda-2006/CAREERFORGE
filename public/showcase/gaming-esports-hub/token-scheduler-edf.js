export class GamingEsportsHubEdfScheduler {
  constructor() {
    this.tasks = [];
    this.timeline = [];
    this.missedDeadlines = [];
  }

  addPeriodicTask(id, execTime, period) {
    if (!id || execTime <= 0 || period <= 0 || execTime > period) {
      throw new Error('Invalid periodic task parameters');
    }
    this.tasks.push({ id: String(id), execTime, period });
  }

  computeUtilization() {
    return this.tasks.reduce((sum, t) => sum + t.execTime / t.period, 0);
  }

  simulate(totalTicks = 20) {
    this.timeline = [];
    this.missedDeadlines = [];
    const readyQueue = [];
    let lastRunningId = null;

    for (let tick = 0; tick < totalTicks; tick++) {
      // Check deadline misses at start of tick
      for (let i = readyQueue.length - 1; i >= 0; i--) {
        const job = readyQueue[i];
        if (tick >= job.absDeadline && job.remaining > 0) {
          this.missedDeadlines.push({
            taskId: job.id,
            tick,
            deadline: job.absDeadline,
            remaining: job.remaining,
          });
          readyQueue.splice(i, 1);
        }
      }

      // Release new periodic jobs
      for (const t of this.tasks) {
        if (tick % t.period === 0) {
          readyQueue.push({
            id: t.id,
            remaining: t.execTime,
            absDeadline: tick + t.period,
            releaseTick: tick,
          });
        }
      }

      // Sort by earliest absolute deadline (tie-break by releaseTick)
      readyQueue.sort((a, b) => a.absDeadline - b.absDeadline || a.releaseTick - b.releaseTick);

      const current = readyQueue[0];
      if (!current) {
        this.timeline.push({ tick, taskId: 'IDLE', preempted: false });
        lastRunningId = null;
        continue;
      }

      const preempted = lastRunningId !== null && lastRunningId !== current.id;
      this.timeline.push({
        tick,
        taskId: current.id,
        absDeadline: current.absDeadline,
        preempted,
      });

      current.remaining -= 1;
      lastRunningId = current.remaining > 0 ? current.id : null;
      if (current.remaining === 0) {
        readyQueue.shift();
      }
    }

    return this.timeline;
  }

  getMissedDeadlines() {
    return this.missedDeadlines;
  }
}

if (typeof document !== 'undefined') {
  const scheduler = new GamingEsportsHubEdfScheduler();
  scheduler.addPeriodicTask('Frame_Sync', 1, 4);
  scheduler.addPeriodicTask('Net_Tick', 2, 6);

  const utilValue = document.getElementById('utilValue');
  const schedStatus = document.getElementById('schedStatus');
  const missCount = document.getElementById('missCount');
  const ganttContainer = document.getElementById('ganttContainer');
  const missLog = document.getElementById('missLog');

  const render = () => {
    const u = scheduler.computeUtilization();
    utilValue.textContent = u.toFixed(2);
    schedStatus.textContent = u <= 1.0 ? 'YES' : 'NO';

    const timeline = scheduler.simulate(20);
    const misses = scheduler.getMissedDeadlines();
    missCount.textContent = String(misses.length);

    ganttContainer.innerHTML = timeline
      .map(
        (s) =>
          `<div class="gantt-slice ${s.taskId === 'IDLE' ? 'idle' : ''} ${s.preempted ? 'preempted' : ''}"><strong>t=${s.tick}</strong><br/>${s.taskId}</div>`
      )
      .join('');

    missLog.innerHTML = misses.length
      ? misses.map((m) => `<li class="miss-badge">Task ${m.taskId} missed deadline at tick ${m.tick} (remaining ${m.remaining})</li>`).join('')
      : '<li>No deadline misses detected.</li>';
  };

  document.getElementById('addTaskBtn')?.addEventListener('click', () => {
    const id = document.getElementById('taskIdInput').value.trim();
    const exec = Number(document.getElementById('execInput').value);
    const period = Number(document.getElementById('periodInput').value);
    if (id && exec > 0 && period >= exec) {
      scheduler.addPeriodicTask(id, exec, period);
      render();
    }
  });

  document.getElementById('simBtn')?.addEventListener('click', render);
  document.getElementById('resetBtn')?.addEventListener('click', () => {
    scheduler.tasks = [];
    render();
  });

  render();
}
