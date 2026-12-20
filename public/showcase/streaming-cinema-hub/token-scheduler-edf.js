/**
 * Streaming Cinema Hub — Earliest-Deadline-First (EDF) Real-Time Task Scheduler
 * Issue #7128 - NSoC '26 Level 3 Feature
 *
 * EDF is a dynamic-priority, preemptive scheduling algorithm for periodic real-time tasks.
 * At any scheduling point, the task with the earliest absolute deadline executes first.
 * The schedulability utilization bound for EDF is U <= 1.0 (sum of Ci/Ti).
 */

export class StreamingCinemaHubEdfScheduler {
  /**
   * Creates a new EDF scheduler.
   * Internally maintains periodic tasks, their remaining execution, absolute deadlines,
   * and a log of missed deadlines / job executions for Gantt-chart rendering.
   */
  constructor() {
    this.tasks = [];                  // {id, execTime, period, deadline, remaining, nextRelease, currentDeadline}
    this.currentTime = 0;
    this.missedDeadlines = [];        // Array of {taskId, deadline, tick}
    this.jobHistory = [];             // Gantt entries: {tick, taskId, action, remaining}
  }

  /**
   * Add a periodic real-time task to the scheduler.
   *
   * @param {string} id          - Unique task identifier
   * @param {number} execTime    - Worst-case execution time (Ci) > 0
   * @param {number} period      - Period / deadline (Ti) > 0
   */
  addPeriodicTask(id, execTime, period) {
    if (typeof id !== 'string' || id.trim() === '') {
      throw new TypeError('Task id must be a non-empty string');
    }
    if (typeof execTime !== 'number' || execTime <= 0 || !Number.isFinite(execTime)) {
      throw new RangeError('Execution time must be a positive finite number');
    }
    if (typeof period !== 'number' || period <= 0 || !Number.isFinite(period)) {
      throw new RangeError('Period must be a positive finite number');
    }

    this.tasks.push({
      id: id.trim(),
      execTime,
      period,
      deadline: period,              // relative deadline defaults to period
      remaining: execTime,
      nextRelease: 0,                // will be synchronized at first simulate() call
      currentDeadline: period,       // absolute deadline for the first release
    });
  }

  /**
   * Compute the total CPU utilization of all registered periodic tasks.
   *
   * Utilization U = sum(Ci / Ti) for all tasks i.
   * The EDF schedulability condition is U <= 1.0.
   *
   * @returns {number} Total utilization in [0, ∞)
   */
  computeUtilization() {
    return this.tasks.reduce((sum, task) => sum + task.execTime / task.period, 0);
  }

  /**
   * Simulate the EDF scheduler for the given number of discrete time ticks.
   *
   * At each tick:
   *   1. Release any periodic tasks whose nextRelease has arrived.
   *   2. Re-evaluate priorities: the task with the earliest currentDeadline runs.
   *   3. Execute for one tick (decrement remaining time).
   *   4. If a task completes, record the completion.
   *   5. If a task's absolute deadline passes with remaining > 0, record a deadline miss.
   *   6. Record Gantt job history entries for UI rendering.
   *
   * @param {number} totalTicks  - Number of time units to simulate (>= 0)
   */
  simulate(totalTicks) {
    if (typeof totalTicks !== 'number' || totalTicks < 0 || !Number.isFinite(totalTicks)) {
      throw new RangeError('totalTicks must be a non-negative finite number');
    }

    // Reset state
    this.currentTime = 0;
    this.missedDeadlines = [];
    this.jobHistory = [];

    // Activate tasks and synchronize release times at tick 0
    for (const task of this.tasks) {
      task.remaining = task.execTime;
      // First job releases at tick 0 with deadline at task.period
      task.nextRelease = 0;
      task.currentDeadline = task.period; // absolute deadline for first job
    }

    for (let tick = 0; tick < totalTicks; tick++) {
      this.currentTime = tick;

      // --- Deadline miss detection (BEFORE releases) ---
      // Check if any task's current deadline has passed with remaining > 0.
      // This must happen BEFORE we release new jobs, because releasing a new job
      // at the same tick implicitly passes the old job's deadline in EDF.
      for (const task of this.tasks) {
        if (task.remaining > 0 && task.currentDeadline <= tick) {
          // Deadline missed — consume remaining and record
          task.remaining = 0;
          this.missedDeadlines.push({
            taskId: task.id,
            deadline: task.currentDeadline,
            tick,
          });
        }
      }

      // --- Release period tasks that have arrived ---
      for (let i = 0; i < this.tasks.length; i++) {
        const task = this.tasks[i];
        // If this is the first release or we've advanced past the last nextRelease
        if (tick >= task.nextRelease) {
          // Release a new job — the old job's deadline is now considered passed
          task.remaining = task.execTime;
          task.currentDeadline = tick + task.period; // absolute deadline
          task.nextRelease = tick + task.period;      // schedule next release

          this.jobHistory.push({
            tick,
            taskId: task.id,
            action: 'release',
            remaining: task.remaining,
          });
        }
      }

      // --- EDF: select task with earliest absolute deadline ---
      let earliestDeadline = Infinity;
      let selectedTask = null;

      for (const task of this.tasks) {
        if (task.remaining > 0 && task.currentDeadline < earliestDeadline) {
          earliestDeadline = task.currentDeadline;
          selectedTask = task;
        }
      }

      // --- Preemption detection ---
      // If the newly selected task differs from the previously executing task,
      // record a preemption event (the previous task is preempted).
      // We track the "last executing task" via the last jobHistory entry with action 'execute'.
      // For simplicity, we compare selectedTask with the task that executed in the previous tick.
      const prevExec = this.jobHistory[this.jobHistory.length - 1];
      const prevTaskId = prevExec ? prevExec.taskId : null;

      // Execute the selected task for one tick
      if (selectedTask) {
        selectedTask.remaining--;

        this.jobHistory.push({
          tick,
          taskId: selectedTask.id,
          action: 'execute',
          remaining: selectedTask.remaining,
        });

        // If the task just completed
        if (selectedTask.remaining <= 0) {
          this.jobHistory.push({
            tick: tick + 1,
            taskId: selectedTask.id,
            action: 'complete',
          });
          selectedTask = null;
        }

        // Check for preemption: if a different task is now selected than the one that ran last tick
        if (selectedTask && prevTaskId !== selectedTask.id && this.jobHistory.length >= 2) {
          const secondLast = this.jobHistory[this.jobHistory.length - 2];
          // Record preemption for the previously running task
          this.jobHistory.push({
            tick,
            taskId: prevTaskId,
            action: 'preempt',
            remaining: this._getRemainingForTaskId(prevTaskId) || 0,
          });
        }
      } else {
        // No task ready to execute (idle tick)
        this.jobHistory.push({
          tick,
          taskId: null,
          action: 'idle',
        });
      }
    }
  }

  /**
   * Retrieve the list of missed-deadline events recorded during the last simulate().
   *
   * @returns {Array<{taskId: string, deadline: number, tick: number}>}
   */
  getMissedDeadlines() {
    return [...this.missedDeadlines];
  }

  /**
   * Helper: find remaining time for a task by its id (used by preemption recorder).
   *
   * @param {string} id
   * @returns {number | undefined}
   */
  _getRemainingForTaskId(id) {
    for (const task of this.tasks) {
      if (task.id === id) return task.remaining;
    }
    return undefined;
  }
}