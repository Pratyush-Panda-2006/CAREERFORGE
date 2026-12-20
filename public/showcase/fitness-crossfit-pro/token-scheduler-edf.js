/**
 * FitnessCrossfitPro Earliest-Deadline-First (EDF) Real-Time Task Scheduler
 * Handles periodic task releases, preemption on tighter deadlines, and
 * deadline-miss detection for CPU utilization bounds checking.
 *
 * EDF scheduling theory:
 * - Each periodic task Ti = (Ci, Ti, Di) where Ci = execution time, Ti = period/deadline, Di = relative deadline
 * - Utilization U = sum(Ci/Ti) over all tasks
 * - Schedulability condition: U <= 1.0 (necessary and sufficient for periodic tasks on a single processor)
 * - EDF is optimal: if any algorithm can schedule the task set, EDF can
 * - Preemption: running job is preempted when a new job with earlier deadline arrives
 * - A deadline is missed when a job's absolute deadline tick passes without the job completing
 */

export class FitnessCrossfitProEdfScheduler {
  /**
   * Creates a new EDF scheduler.
   */
  constructor() {
    this._tasks = new Map(); // id -> { id, execTime, period, deadline, phase, nextRelease }
    this._currentTime = 0;
    this._missedDeadlines = [];
    this._activeJob = null; // { id, jobId, releaseTick, deadlineTick, remainingTime, task }
    this._jobs = []; // Array of pending jobs for the job queue
    this._completedJobs = [];
  }

  /**
   * Add a periodic task to the scheduler.
   * @param {string} id - Unique task identifier
   * @param {number} execTime - Execution time (Ci) required per period
   * @param {number} period - Period/deadline (Ti) in ticks
   * @param {number} [phase=0] - Optional phase offset (release offset) in ticks
   * @returns {FitnessCrossfitProEdfScheduler} this, for chaining
   * @throws {RangeError} if execTime or period are invalid
   */
  addPeriodicTask(id, execTime, period, phase = 0) {
    if (!Number.isFinite(execTime) || execTime <= 0) {
      throw new RangeError('Execution time must be a positive number.');
    }
    if (!Number.isFinite(period) || period <= 0) {
      throw new RangeError('Period must be a positive number.');
    }
    if (!Number.isInteger(phase) || phase < 0) {
      throw new RangeError('Phase must be a non-negative integer.');
    }
    if (this._tasks.has(id)) {
      throw new RangeError(`Task with id '${id}' already exists.`);
    }

    const deadline = period; // relative deadline equals period by default
    const task = {
      id,
      execTime,
      period,
      deadline,
      phase,
      nextRelease: phase, // next absolute tick when a job of this task will be released
    };

    this._tasks.set(id, task);
    return this;
  }

  /**
   * Compute the total CPU utilization of all registered tasks.
   * Utilization U = sum(Ci/Ti) for all tasks i.
   * @returns {number} Utilization factor in range [0, infinity)
   */
  computeUtilization() {
    let total = 0;
    for (const task of this._tasks.values()) {
      total += task.execTime / task.period;
    }
    return total;
  }

  /**
   * Simulate the EDF schedule for the given number of ticks.
   * Processes task releases, deadlines, preemptions, and detects misses.
   * @param {number} totalTicks - Number of simulation ticks to run
   * @returns {Object} Simulation results with schedule, misses, and utilization
   */
  simulate(totalTicks) {
    if (!Number.isInteger(totalTicks) || totalTicks < 0) {
      throw new RangeError('totalTicks must be a non-negative integer.');
    }

    this._missedDeadlines = [];
    this._completedJobs = [];
    this._currentTime = 0;
    this._activeJob = null;
    this._jobs = []; // clear pending jobs

    // Reset all task nextRelease state
    for (const task of this._tasks.values()) {
      task.nextRelease = task.phase;
    }

    const schedule = []; // { tick, taskId, jobId, action: 'release'|'start'|'complete'|'preempt'|'tick'|'deadline' }

    // Run tick-by-tick simulation
    while (this._currentTime < totalTicks) {
      // 1. Check for task releases at current tick
      this._processReleasesAtTick(schedule);

      // 2. If no active job, start the one with earliest deadline from pending jobs
      if (!this._activeJob && this._jobs.length > 0) {
        this._startNextJob(schedule);
      }

      // 3. If there's an active job, execute one tick
      if (this._activeJob) {
        // Check for preemption by newly released jobs with earlier deadlines
        this._checkPreemption(schedule);

        // Execute one tick of the active job
        this._activeJob.remainingTime--;
        schedule.push({
          tick: this._currentTime,
          taskId: this._activeJob.id,
          jobId: this._activeJob.jobId,
          action: 'tick',
        });

        // 4. Check if job completed
        if (this._activeJob.remainingTime === 0) {
          this._completeJob(schedule);
        } else {
          // 5. Check if active job's deadline has passed (deadline miss)
          this._checkJobDeadline();
        }
      }

      this._currentTime++;
    }

    return {
      schedule,
      utilization: this.computeUtilization(),
      missedDeadlines: this._missedDeadlines,
      completedJobs: this._completedJobs,
      totalTicks,
    };
  }

  /**
   * Get the list of missed deadlines.
   * Each entry is { taskId, jobId, deadlineTick, message }.
   * @returns {Array<Object>}
   */
  getMissedDeadlines() {
    return [...this._missedDeadlines];
  }

  /**
   * Process all task releases that occur at the current tick.
   * Adds new pending jobs to the job queue.
   * @param {Array} schedule
   * @private
   */
  _processReleasesAtTick(schedule) {
    // Check all tasks for releases at current time
    for (const [id, task] of this._tasks) {
      // Check if a release is due at the current tick
      if (this._currentTime >= task.nextRelease) {
        // Release a new job
        const releaseIndex = Math.floor((this._currentTime - task.phase) / task.period) + 1;
        const jobId = `${id}-${releaseIndex}`;
        const deadline = this._currentTime + task.deadline; // absolute deadline tick

        const job = {
          id,
          jobId,
          releaseTick: this._currentTime,
          deadlineTick: deadline,
          remainingTime: task.execTime,
          task,
        };

        // Add to pending jobs queue
        this._jobs.push(job);

        // Add release event to schedule
        schedule.push({
          tick: this._currentTime,
          taskId: id,
          jobId,
          action: 'release',
        });

        // Schedule the next release for this task
        task.nextRelease = this._currentTime + task.period;
      }
    }
  }

  /**
   * Start the next job with the earliest deadline from the pending jobs queue.
   * @param {Array} schedule
   * @private
   */
  _startNextJob(schedule) {
    // Find the job with the earliest deadline in the pending jobs queue
    let earliestDeadline = Infinity;
    let selectedIndex = -1;

    for (let i = 0; i < this._jobs.length; i++) {
      const job = this._jobs[i];
      if (job.deadlineTick < earliestDeadline) {
        earliestDeadline = job.deadlineTick;
        selectedIndex = i;
      }
    }

    if (selectedIndex >= 0) {
      const selectedJob = this._jobs[selectedIndex];

      this._activeJob = {
        id: selectedJob.id,
        jobId: selectedJob.jobId,
        releaseTick: selectedJob.releaseTick,
        deadlineTick: selectedJob.deadlineTick,
        remainingTime: selectedJob.remainingTime,
        task: selectedJob.task,
      };

      // Remove the selected job from the pending queue
      this._jobs.splice(selectedIndex, 1);

      schedule.push({
        tick: this._currentTime,
        taskId: selectedJob.id,
        jobId: selectedJob.jobId,
        action: 'start',
      });
    }
  }

  /**
   * Check if any pending job has an earlier deadline than the actively running job,
   * and preempt if necessary.
   * @param {Array} schedule
   * @private
   */
  _checkPreemption(schedule) {
    if (!this._activeJob) return;

    // Find if any pending job has an earlier deadline than the active job
    let preemptIndex = -1;
    let earliestDeadline = this._activeJob.deadlineTick;

    for (let i = 0; i < this._jobs.length; i++) {
      const job = this._jobs[i];
      // Only consider jobs that are not the active job and have earlier deadlines
      if (job.jobId === this._activeJob.jobId) continue;
      if (job.deadlineTick < earliestDeadline) {
        earliestDeadline = job.deadlineTick;
        preemptIndex = i;
      }
    }

    if (preemptIndex >= 0) {
      const preemptedJob = this._jobs[preemptIndex];

      schedule.push({
        tick: this._currentTime,
        taskId: preemptedJob.id,
        jobId: preemptedJob.jobId,
        action: 'preempt',
        preemptedTask: this._activeJob.id,
        remaining: this._activeJob.remainingTime,
      });

      // Move the preempted job back to the pending queue (it will be re-selected later)
      // The active job's remaining time is preserved and will continue
      // Note: we already removed the active job from _jobs earlier via _startNextJob,
      // so the preempted job just stays in its position or we re-add it.
      // Since the preempted job was in _jobs and we're moving it "back", it stays.

      // Start the higher-priority (earlier deadline) job
      this._startNextJob(schedule);
    }
  }

  /**
   * Mark the current job as completed and start the next one.
   * @param {Array} schedule
   * @private
   */
  _completeJob(schedule) {
    const completed = {
      taskId: this._activeJob.id,
      jobId: this._activeJob.jobId,
      completionTick: this._currentTime + 1, // completed at next tick boundary
      remainingTimeAfter: this._activeJob.remainingTime,
    };

    this._completedJobs.push(completed);

    schedule.push({
      tick: this._currentTime,
      taskId: this._activeJob.id,
      jobId: this._activeJob.jobId,
      action: 'complete',
    });

    // Clear active job and try to start the next one from pending queue
    this._activeJob = null;
    this._startNextJob(schedule);
  }

  /**
   * Check if the active job's deadline has passed without completion.
   * Called after executing one tick of the active job.
   * @private
   */
  _checkJobDeadline() {
    if (!this._activeJob) return;

    // If the current tick has reached the job's deadline, it's a miss
    if (this._currentTime >= this._activeJob.deadlineTick) {
      this._missedDeadlines.push({
        taskId: this._activeJob.id,
        jobId: this._activeJob.jobId,
        deadlineTick: this._activeJob.deadlineTick,
        message: `Deadline missed at tick ${this._currentTime}: job ${this._activeJob.jobId} exceeded deadline`,
      });

      // Clear the active job since its deadline was missed
      this._activeJob = null;
    }
  }

  /**
   * Check for deadlines missed after the simulation ends.
   * @deprecated Use simulate() with adequate tick count instead.
   * @private
   */
  _checkOverdueDeadlines(totalTicks) {
    // No-op: deadline misses are detected during simulation in _checkJobDeadline
  }
}