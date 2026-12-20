/*
 * HealthVitality EDF Real-Time Task Scheduler Simulator
 * Earliest-Deadline-First preemptive scheduling for periodic tasks
 * U = sum(C_i / T_i) — schedulability bound: U <= 1.0
 */

export class HealthVitalityEdfScheduler {
  /**
   * @param {number} id - Task identifier string
   * @param {number} execTime - Worst-case execution time (C_i)
   * @param {number} period - Period / relative deadline (T_i)
   */

  constructor() {
    this.tasks = [];
    this.currentTime = 0;
    this.missedDeadlines = [];
    // Gantt chart events: array of {time, taskId, taskIndex}
    this.ganttEvents = [];
  }

  /**
   * Add a periodic task to the scheduler.
   * For EDF: each task is defined by (execution time C, period/deadline T).
   * The utilization contribution is C/T.
   *
   * @param {string} id - Task identifier (e.g. "T1", "T2")
   * @param {number} execTime - Execution time C (must be > 0)
   * @param {number} period - Period / relative deadline T (must be > 0)
   */
  addPeriodicTask(id, execTime, period) {
    if (execTime <= 0 || period <= 0) {
      throw new Error('Execution time and period must be positive numbers.');
    }
    this.tasks.push({
      id,
      execTime,
      period,
      // Per-job state
      remaining: execTime, // remaining time for current job
      releaseTime: 0,      // time when current job was released
      deadlineAbsolute: period, // absolute deadline for current job (released at 0 + period)
      jobNumber: 1,        // which job/instance (1st, 2nd, ...)
    });

    // Initialize Gantt tracking for this task
    this.ganttEvents[this.tasks.length - 1] = [];
  }

  /**
   * Compute the total processor utilization U = sum(C_i / T_i).
   * Schedulability bound: U <= 1.0 guarantees EDF schedulability for periodic tasks.
   *
   * @returns {number} Total utilization as a value in [0, ...]
   */
  computeUtilization() {
    return this.tasks.reduce((sum, task) => sum + task.execTime / task.period, 0);
  }

  /**
   * Run the EDF simulation for the given number of time ticks.
   * At each tick:
   *   1. Check for new periodic task releases
   *   2. Detect any deadline misses from previous job releases
   *   3. Select the ready task with the earliest absolute deadline (EDF)
   *   4. Execute one time unit (potentially preempting the current task)
   *   5. Advance the clock
   *
   * @param {number} totalTicks - Number of time units to simulate (must be >= 0)
   * @returns {boolean} true if no deadlines were missed, false otherwise
   */
  simulate(totalTicks) {
    // Reset simulation state
    this.currentTime = 0;
    this.missedDeadlines = [];
    this.ganttEvents = [];

    // Reset per-task job state for first release at time 0
    this.tasks.forEach((task, i) => {
      task.remaining = task.execTime;
      task.releaseTime = 0;
      task.deadlineAbsolute = task.period; // absolute deadline for job released at time 0
      task.jobNumber = 1;
      this.ganttEvents[i] = [];
    });

    // Main simulation loop
    while (this.currentTime < totalTicks) {
      this._oneTick();
    }

    return this.missedDeadlines.length === 0;
  }

  /**
   * Advance the simulation by one time tick.
   * Implements the EDF scheduling decision at each time unit.
   * Also detects deadline misses when jobs overrun.
   * @private
   */
  _oneTick() {
    // Step 1: Check for new periodic task releases at current time.
    // Before resetting a task's state for a new release, check if the
    // current unfinished job missed its deadline.
    this.tasks.forEach((task) => {
      if (this.currentTime % task.period === 0 && this.currentTime > 0) {
        // Check if current unfinished job missed its deadline
        if (task.remaining > 0 && this.currentTime >= task.deadlineAbsolute) {
          this.missedDeadlines.push({
            taskId: task.id,
            deadline: task.deadlineAbsolute,
            time: this.currentTime,
            jobNumber: task.jobNumber,
          });
        }
        // Start the new job: reset remaining and advance deadline
        task.remaining = task.execTime;
        task.releaseTime = this.currentTime;
        task.deadlineAbsolute = this.currentTime + task.period;
        task.jobNumber += 1;
      }
    });

    // Step 2: Find the ready task with the earliest absolute deadline (EDF)
    let selectedIdx = -1;
    let earliestDeadline = Infinity;

    this.tasks.forEach((task, i) => {
      if (task.remaining > 0) {
        if (task.deadlineAbsolute < earliestDeadline) {
          earliestDeadline = task.deadlineAbsolute;
          selectedIdx = i;
        }
      }
    });

    // Step 3: Record Gantt event for this tick
    this.ganttEvents.push({
      time: this.currentTime,
      taskId: selectedIdx >= 0 ? this.tasks[selectedIdx].id : 'IDLE',
      taskIndex: selectedIdx,
    });

    // Step 4: Execute the selected task for one tick
    if (selectedIdx >= 0) {
      this.tasks[selectedIdx].remaining -= 1;

      // If the job completed within its deadline, no further action needed
      // (the job finished successfully)
    }

    // Step 5: Advance clock to next time unit
    this.currentTime += 1;

    // Step 6: After advancing, check for any deadline misses that
    // became true at this new currentTime (boundary case)
    this.tasks.forEach((task) => {
      if (task.remaining > 0 && this.currentTime > task.deadlineAbsolute) {
        this.missedDeadlines.push({
          taskId: task.id,
          deadline: task.deadlineAbsolute,
          time: this.currentTime,
          jobNumber: task.jobNumber,
        });

        // Move to the next job automatically
        task.jobNumber += 1;
        task.remaining = task.execTime;
        task.releaseTime = this.currentTime;
        task.deadlineAbsolute = this.currentTime + task.period;
      }
    });
  }

  /**
   * Get the list of missed deadlines observed during the last simulation.
   *
   * @returns {Array<Object>} Array of {taskId, deadline, time, jobNumber}
   */
  getMissedDeadlines() {
    return this.missedDeadlines;
  }

  /**
   * Get the Gantt chart data from the last simulation run.
   * Each entry is {time, taskId, taskIndex}.
   * Use this to render a Gantt timeline chart.
   *
   * @returns {Array<Object>}
   */
  getGanttEvents() {
    return this.ganttEvents;
  }
}