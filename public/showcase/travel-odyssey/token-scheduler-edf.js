export class TravelOdysseyEdfScheduler {
  constructor() {
    this.tasks = [];
    this.lastTimeline = [];
    this.missedDeadlines = [];
  }

  addPeriodicTask(id, execTime, period) {
    if (execTime <= 0 || period <= 0) {
      throw new Error('Execution time and period must be positive');
    }
    // Check for duplicate ID
    for (const t of this.tasks) {
      if (t.id === id) {
        throw new Error(`Task with ID '${id}' already exists`);
      }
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
      // Release new jobs at tick multiples of period
      for (const task of this.tasks) {
        if (tick % task.period === 0) {
          activeJobs.push({
            taskId: task.id,
            remaining: task.execTime,
            deadline: tick + task.period,
            execTime: task.execTime,
            period: task.period,
          });
        }
      }

      // Check for deadline misses (jobs that missed their deadline at current tick)
      for (let i = activeJobs.length - 1; i >= 0; i--) {
        if (tick >= activeJobs[i].deadline && activeJobs[i].remaining > 0) {
          misses.push({
            tick,
            taskId: activeJobs[i].taskId,
            deadline: activeJobs[i].deadline,
          });
          activeJobs.splice(i, 1);
        }
      }

      // EDF: sort by earliest deadline (preempt running job if a new job has earlier deadline)
      activeJobs.sort((a, b) => a.deadline - b.deadline || a.taskId.localeCompare(b.taskId));

      const job = activeJobs[0] ?? null;
      if (job) {
        const preempted = prevRunning !== null && prevRunning !== job.taskId;
        timeline.push({ tick, taskId: job.taskId, preempted });
        job.remaining--;
        prevRunning = job.remaining > 0 ? job.taskId : null;
        if (job.remaining === 0) {
          activeJobs.shift();
        }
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
  const scheduler = new TravelOdysseyEdfScheduler();

  const taskForm = document.getElementById('task-form');
  const ganttBars = document.getElementById('gantt-bars');
  const utilGauge = document.getElementById('util-gauge');
  const utilStatus = document.getElementById('util-status');
  const missLog = document.getElementById('miss-log');

  const taskIdInput = document.getElementById('task-id');
  const taskExecInput = document.getElementById('task-exec');
  const taskPeriodInput = document.getElementById('task-period');

  const idToClass = {
    T1: 'task-T1',
    T2: 'task-T2',
    T3: 'task-T3',
    T4: 'task-T4',
    T5: 'task-T5',
    T6: 'task-T6',
  };

  const render = () => {
    const ticks = Number(document.getElementById('sim-ticks')?.value) || 20;

    // Clear and rebuild Gantt
    ganttBars.innerHTML = '';
    const timeline = scheduler.simulate(ticks);

    // Create task-to-color mapping based on added tasks
    const taskColors = {};
    scheduler.tasks.forEach((task, i) => {
      taskColors[task.id] = `task-${task.id}`;
    });

    // Build axis labels
    const axisHTML = Array.from({ length: ticks }, (_, i) => `<div>${i}</div>`).join('');

    // Build Gantt bars
    const barsHTML = timeline.map((slot) => {
      let cls = 'gantt-tick idle';
      if (slot.taskId) {
        cls += ` ${idToClass[slot.taskId] || ''}`;
        if (slot.preempted) cls += ' preempt';
      }
      return `<div class="${cls}">${slot.taskId ?? '·'}</div>`;
    }).join('');

    ganttBars.innerHTML = `<div class="gantt-axis">${axisHTML}</div>${barsHTML}`;

    // Update utilization
    const util = scheduler.computeUtilization();
    utilGauge.textContent = util.toFixed(3);
    utilStatus.textContent = util <= 1.0 ? 'Schedulable' : 'Overloaded';
    utilGauge.style.color = util <= 1.0 ? '#22c55e' : '#f87171';

    // Update miss log
    const misses = scheduler.getMissedDeadlines();
    if (misses.length === 0) {
      missLog.textContent = 'No deadline misses';
    } else {
      missLog.innerHTML = misses.map((m) => {
        const badgeClass = m.taskId ? 'badge badge-deadline' : '';
        return `<span class="${badgeClass}" title="Tick ${m.tick}">${m.taskId}@t=${m.tick}</span>`;
      }).join(', ');
    }
  };

  // Initial render
  render();

  // Handle form submission
  taskForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = taskIdInput.value.trim();
    const exec = Number(taskExecInput.value);
    const period = Number(taskPeriodInput.value);
    if (!id || exec <= 0 || period <= 0) return;
    try {
      scheduler.addPeriodicTask(id, exec, period);
    } catch (err) {
      alert(err.message);
      return;
    }
    // Clear inputs
    taskIdInput.value = '';
    taskExecInput.value = '1';
    taskPeriodInput.value = '4';
    render();
  });

  // Handle simulate input change
  const simInput = document.getElementById('sim-ticks');
  if (simInput) {
    simInput.addEventListener('input', render);
  }
}