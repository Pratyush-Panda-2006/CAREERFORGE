import { StreamingCinemaHubEdfScheduler } from './token-scheduler-edf.js';

// --- UI Element References ---
const taskIdEl = document.getElementById('task-id');
const execTimeEl = document.getElementById('exec-time');
const periodEl = document.getElementById('period');
const addTaskBtn = document.getElementById('add-task-btn');

const utilizationValueEl = document.getElementById('utilization-value');
const utilizationPercentEl = document.getElementById('utilization-percent');
const utilizationProgressFill = document.getElementById('utilization-progress-fill');
const utilizationBoundEl = document.getElementById('utilization-bound');

const ganttChartEl = document.getElementById('gantt-chart');
const missLogEl = document.getElementById('miss-log');
const missCountEl = document.getElementById('miss-count');

const schedulerStatusEl = document.getElementById('scheduler-status');

// --- Scheduler Instance ---
const scheduler = new StreamingCinemaHubEdfScheduler();

// --- Task Counter for Gantt Color Assignment ---
const taskColorMap = new Map();
let taskCounter = 0;
const TASK_COLORS = [
  'rgba(56, 189, 248, 0.6)',    // cyan c1
  'rgba(244, 63, 94, 0.6)',     // rose c2
  'rgba(52, 211, 153, 0.6)',    // emerald c3
  'rgba(167, 139, 250, 0.6)',   // violet c4
  'rgba(245, 158, 11, 0.6)',    // amber c5
];

function getTaskColor(id) {
  if (!taskColorMap.has(id)) {
    taskColorMap.set(id, TASK_COLORS[taskCounter % TASK_COLORS.length]);
    taskCounter++;
  }
  return taskColorMap.get(id);
}

// --- Render Utilization Gauge ---
function renderUtilization() {
  const u = scheduler.computeUtilization();
  const uPercent = Number((u * 100).toFixed(1));

  utilizationValueEl.textContent = `${u.toFixed(3)} / 1.0`;
  utilizationPercentEl.textContent = `${uPercent}%`;

  // Set progress width and color class
  utilizationProgressFill.style.width = `${Math.min(100, uPercent)}%`;

  if (u <= 1.0) {
    utilizationProgressFill.className = 'progress-fill threshold-nominal';
    utilizationBoundEl.textContent = 'Schedulable: U ≤ 1.0';
    utilizationBoundEl.className = 'threshold-badge threshold-nominal';
    schedulerStatusEl.textContent = 'Utilization nominal — task set is EDF-schedulable';
    schedulerStatusEl.className = 'pill-count';
  } else {
    utilizationProgressFill.className = 'progress-fill threshold-critical';
    utilizationBoundEl.textContent = 'Overloaded: U > 1.0';
    utilizationBoundEl.className = 'threshold-badge threshold-critical';
    schedulerStatusEl.textContent = 'Overloaded — deadline misses likely';
    schedulerStatusEl.className = 'pill-count threshold-critical';
  }
}

// --- Render Gantt Chart ---
function renderGanttChart() {
  const totalTicks = Math.max(...scheduler.jobHistory.map(j => j.tick + 1), 1);
  const tickWidth = Math.max(2, Math.floor(800 / totalTicks) - 2);

  let html = '';

  // Collect all unique task IDs in order of first appearance
  const taskIds = [];
  const seenIds = new Set();
  for (const entry of scheduler.jobHistory) {
    if (entry.taskId && !seenIds.has(entry.taskId)) {
      seenIds.add(entry.taskId);
      taskIds.push(entry.taskId);
    }
  }

  // Build a map of slice per (tick, task)
  // jobHistory entries: {tick, taskId, action, remaining}
  // We need to determine which slices are active at each tick

  // Group executions by task
  const taskExecutions = {};
  for (const entry of scheduler.jobHistory) {
    if (!taskExecutions[entry.taskId]) {
      taskExecutions[entry.taskId] = [];
    }
    taskExecutions[entry.taskId].push(entry);
  }

  // For each task, determine the intervals they execute
  // Then render slices

  // First, let's figure out the timeline structure
  // We'll render rows for each task that had activity

  // Create a timeline grid: ticks x tasks
  // Each cell is a slice

  // Determine max deadline miss tick for sizing
  const maxTick = Math.max(...scheduler.jobHistory.map(j => j.tick), 0) + 1;

  // Render time axis
  let timeAxisHtml = '';
  for (let t = 0; t < maxTick; t++) {
    timeAxisHtml += `<div style="width:${tickWidth}px" title="T${t}">T${t}</div>`;
  }

  // For each task, determine execution intervals
  const taskRows = [];

  for (const taskId of taskIds) {
    const color = getTaskColor(taskId);
    const executions = taskExecutions[taskId] || [];

    // Group consecutive ticks into slices
    const slices = [];
    let i = 0;
    while (i < maxTick) {
      const execEntry = executions.find(e => e.tick === i && e.action === 'execute');
      if (!execEntry) {
        i++;
        continue;
      }

      const startTick = execEntry.tick;
      let endTick = startTick + 1;

      // Consume this execute entry
      executions.splice(executions.indexOf(execEntry), 1);

      // Check for preemption markers and continue
      // Look ahead for continuous execution
      let nextIdx = executions.findIndex(e => e.action === 'execute' && e.tick === endTick);
      while (nextIdx >= 0) {
        endTick++;
        executions.splice(nextIdx, 1);
        nextIdx = executions.findIndex(e => e.action === 'execute' && e.tick === endTick);
      }

      // Check for preemption at endTick
      const preemptEntry = executions.find(e => e.action === 'preempt' && e.tick === endTick);
      if (preemptEntry) {
        // Slice ends at endTick with a preemption marker
        slices.push({
          start: startTick,
          end: endTick,
          color: color,
          preempt: true,
        });
        // Remove the preempt entry so we don't double-process
        executions.splice(executions.indexOf(preemptEntry), 1);
      } else {
        // Slice continues until next release or completion
        slices.push({
          start: startTick,
          end: endTick,
          color: color,
          preempt: false,
        });
      }
    }

    // Also handle idle periods - we'll add gray slices for gaps
    // But for now, just render the task slices

    taskRows.push({
      id: taskId,
      color,
      slices,
    });
  }

  // Render rows
  for (const row of taskRows) {
    let slicesHtml = '';
    for (const slice of row.slices) {
      const sliceClass = `slice ${slice.preempt ? 'preempt-marker' : ''} c-${row.id.replace('Task-', '') || '1'}`;
      slicesHtml += `<div class="slice ${sliceClass}" style="flex: 1; background: ${slice.color}" title="Task ${row.id} T${slice.start}-T${slice.end}"></div>`;
    }

    html += `
      <div class="task-row">
        <span class="task-label">${row.id}</span>
        <div class="task-slices">
          ${slicesHtml}
        </div>
      </div>`;
  }

  // Add idle slices at the end if needed
  // Count executed ticks per task
  const executedTicks = new Set();
  for (const entry of scheduler.jobHistory) {
    if (entry.action === 'execute' && entry.taskId) {
      executedTicks.add(entry.taskId);
    }
  }

  ganttChartEl.innerHTML = `
    <div class="time-axis" style="padding-bottom: 4px;">
      ${timeAxisHtml}
    </div>
    ${html}
  `;
}

// --- Render Miss Log ---
function renderMissLog() {
  const misses = scheduler.getMissedDeadlines();

  if (misses.length === 0) {
    missLogEl.innerHTML = '<div style="color: var(--cinema-emerald)">No deadline misses — task set is sustainable</div>';
    missCountEl.textContent = '0';
    return;
  }

  missCountEl.textContent = misses.length;

  let html = '';
  for (const miss of misses) {
    const colorClass = `miss-entry task-${miss.taskId.split('-')[1] || '1'}`;
    html += `<div class="${colorClass}" title="Task ${miss.taskId} missed deadline at tick ${miss.tick}">
        <span class="miss-task-id">Task ${miss.taskId}</span>
        <span class="miss-deadline">T${miss.deadline}</span>
      </div>`;
  }

  missLogEl.innerHTML = html;
}

// --- Add Task Handler ---
addTaskBtn.addEventListener('click', () => {
  const id = taskIdEl.value.trim();
  const execTime = Number(execTimeEl.value);
  const period = Number(periodEl.value);

  if (!id) {
    alert('Please enter a task ID');
    taskIdEl.focus();
    return;
  }

  if (!execTime || execTime <= 0) {
    alert('Please enter a valid execution time');
    execTimeEl.focus();
    return;
  }

  if (!period || period <= 0) {
    alert('Please enter a valid period/deadline');
    periodEl.focus();
    return;
  }

  scheduler.addPeriodicTask(id, execTime, period);

  // Clear inputs
  taskIdEl.value = '';
  execTimeEl.value = '';
  periodEl.value = '';

  // Re-render everything
  renderUtilization();
  renderGanttChart();
  renderMissLog();

  // Update status
  schedulerStatusEl.textContent = `Task ${id} added (C=${execTime}, T=${period})`;
  schedulerStatusEl.className = 'pill-count';
});

// --- Initial Render ---
renderUtilization();
renderGanttChart();
renderMissLog();

// Set initial status
schedulerStatusEl.textContent = 'Ready — add periodic tasks above';
schedulerStatusEl.className = 'pill-count';