export class TravelOdysseyEdfScheduler {
  constructor() {
    this.tasks = [];
    this.timeline = [];
    this.missedDeadlines = [];
  }

  addPeriodicTask(id, execTime, period) {
    const exec = Number(execTime);
    const per = Number(period);
    if (!id || !Number.isFinite(exec) || !Number.isFinite(per) || exec <= 0 || per <= 0 || exec > per) {
      throw new Error('Invalid periodic task parameters');
    }
    this.tasks.push({ id: String(id), execTime: exec, period: per });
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
  const scheduler = new TravelOdysseyEdfScheduler();
  scheduler.addPeriodicTask('Flight_Radar', 1, 4);
  scheduler.addPeriodicTask('Gate_Sync', 2, 6);

  const utilValue = document.getElementById('utilValue');
  const schedStatus = document.getElementById('schedStatus');
  const missCount = document.getElementById('missCount');
  const ganttContainer = document.getElementById('ganttContainer');
  const missLog = document.getElementById('missLog');
  const taskIdInput = document.getElementById('taskIdInput');
  const execInput = document.getElementById('execInput');
  const periodInput = document.getElementById('periodInput');
  const addTaskBtn = document.getElementById('addTaskBtn');
  const simTicksInput = document.getElementById('simTicksInput');
  const runSimBtn = document.getElementById('runSimBtn');

  const colors = ['#38bdf8', '#10b981', '#a78bfa', '#f59e0b', '#f472b6'];

  const render = () => {
    const u = scheduler.computeUtilization();
    utilValue.textContent = u.toFixed(2);
    schedStatus.textContent = u <= 1.0 ? 'SCHEDULABLE (U ≤ 1.0)' : 'OVERLOADED (U > 1.0)';
    schedStatus.className = u <= 1.0 ? 'status-ok' : 'status-bad';

    const ticks = Math.max(4, Number(simTicksInput.value) || 24);
    const timeline = scheduler.simulate(ticks);
    const misses = scheduler.getMissedDeadlines();
    missCount.textContent = String(misses.length);

    const taskColorMap = new Map();
    scheduler.tasks.forEach((t, idx) => taskColorMap.set(t.id, colors[idx % colors.length]));

    ganttContainer.innerHTML = '';
    timeline.forEach((slice) => {
      const cell = document.createElement('div');
      cell.className = `gantt-slice ${slice.preempted ? 'preempted' : ''} ${slice.taskId === 'IDLE' ? 'idle' : ''}`;
      if (slice.taskId !== 'IDLE') {
        cell.style.borderTopColor = taskColorMap.get(slice.taskId) || '#38bdf8';
      }
      cell.innerHTML = `<span class="t-num">${slice.tick}</span><strong>${slice.taskId}</strong>`;
      ganttContainer.appendChild(cell);
    });

    missLog.innerHTML = misses.length
      ? misses.map((m) => `<li>Tick ${m.tick}: <strong>${m.taskId}</strong> missed deadline ${m.deadline} (${m.remaining} remaining)</li>`).join('')
      : '<li class="no-miss">Zero deadline misses detected.</li>';
  };

  addTaskBtn.addEventListener('click', () => {
    try {
      scheduler.addPeriodicTask(taskIdInput.value.trim(), Number(execInput.value), Number(periodInput.value));
      render();
    } catch (_) {}
  });
  runSimBtn.addEventListener('click', render);

  render();
}
