/**
 * GamingEsportsHubEdfScheduler
 * Earliest-Deadline-First (EDF) real-time task preemption scheduler
 * for Gaming Esports Hub computing processor utilization bounds,
 * handling periodic task releases, preempting running jobs on
 * tighter deadlines, and detecting deadline misses.
 */
export class GamingEsportsHubEdfScheduler {
  /**
   * Constructor.
   * Initializes an empty task set and tracking structures.
   */
  constructor() {
    this.tasks = [];              // Array of { id, execTime, period, deadline }
    this.time = 0;                // Current simulation tick
    this.missedDeadlines = [];    // Log of missed deadlines { taskId, tick }
    this.jobCounter = 0;          // Counter for unique job IDs
    this.jobQueue = [];           // Pending jobs { id, deadline, remaining }
    this.runningJob = null;       // Currently running job { id, deadline, remaining }
  }

  /**
   * Add a periodic task to the scheduler.
   * @param {string} id - Unique task identifier
   * @param {number} execTime - Worst-case execution time (C)
   * @param {number} period - Period / relative deadline (T)
   * @returns {GamingEsportsHubEdfScheduler} this, for chaining
   */
  addPeriodicTask(id, execTime, period) {
    this.tasks.push({ id, execTime, period, deadline: period });
    // Reset simulation state when tasks change
    this.time = 0;
    this.missedDeadlines = [];
    this.jobQueue = [];
    this.runningJob = null;
    return this;
  }

  /**
   * Compute CPU utilization bound.
   * U = sum(execTime / period) for all tasks.
   * A set of periodic tasks is schedulable under preemptive EDF
   * if and only if U <= 1.0.
   * @returns {number} Utilization factor in [0, 1]
   */
  computeUtilization() {
    if (this.tasks.length === 0) return 0;
    return this.tasks.reduce((sum, t) => sum + t.execTime / t.period, 0);
  }

  /**
   * Advance the simulation by totalTicks.
   * At each tick, jobs may be released, the running job may be preempted,
   * and the earliest-deadline job is executed. Deadline misses are recorded.
   * @param {number} totalTicks - Number of simulation ticks to advance
   * @returns {object} Simulation result { time, missedDeadlines }
   */
  simulate(totalTicks) {
    if (totalTicks <= 0) return { time: this.time, missedDeadlines: [...this.missedDeadlines] };

    for (let tick = 0; tick < totalTicks; tick += 1) {
      this.time += 1;

      // 1. Release new jobs for tasks whose period has elapsed
      //    We release at multiples of the period starting from time 0
      for (const task of this.tasks) {
        if (this.time % task.period === 0) {
          this.jobQueue.push({
            id: `${task.id}-job-${this.jobCounter++}`,
            deadline: this.time + task.deadline,
            remaining: task.execTime,
            execTime: task.execTime,
            period: task.period,
            taskId: task.id,
          });
        }
      }

      // 2. Check for deadline misses on pending jobs whose deadline has arrived
      const overdueJobs = this.jobQueue.filter(j => j.deadline <= this.time && j.remaining > 0);
      for (const j of overdueJobs) {
        // A deadline was missed
        const alreadyMissed = this.missedDeadlines.some(m => m.taskId === j.taskId && m.tick === this.time);
        if (!alreadyMissed) {
          this.missedDeadlines.push({ taskId: j.taskId, tick: this.time });
        }
        // Remove the job from pending queue since its deadline passed
        this.jobQueue = this.jobQueue.filter(jj => jj.id !== j.id);
      }

      // Also check the running job's deadline
      if (this.runningJob && this.runningJob.deadline <= this.time && this.runningJob.remaining > 0) {
        const alreadyMissed = this.missedDeadlines.some(m => m.taskId === this.runningJob.id && m.tick === this.time);
        if (!alreadyMissed) {
          this.missedDeadlines.push({ taskId: this.runningJob.id, tick: this.time });
        }
        this.runningJob = null;
      }

      // 3. Determine the highest priority (earliest deadline) job
      //    Consider both the currently running job and all pending jobs in the queue
      let selectedJob = null;

      // Compare running job with all queue jobs
      const candidates = [];

      if (this.runningJob) {
        candidates.push({
          job: this.runningJob,
          isRunning: true,
        });
      }

      for (const j of this.jobQueue) {
        candidates.push({
          job: j,
          isRunning: false,
        });
      }

      // Find the candidate with the earliest deadline
      let earliestDeadline = Infinity;
      for (const cand of candidates) {
        if (cand.job.deadline < earliestDeadline) {
          earliestDeadline = cand.job.deadline;
          selectedJob = cand.job;
          selectedJob.isRunning = cand.isRunning;
        }
      }

      // 4. Execute the selected job for one tick
      if (selectedJob) {
        selectedJob.remaining -= 1;

        if (selectedJob.isRunning) {
          // The running job continued executing for this tick
          if (selectedJob.remaining <= 0) {
            // Running job completed within this tick
            this.runningJob = null;
          }
        } else {
          // A queue job was selected - it becomes the running job
          // First, if there was a running job, preempt it and return it to the queue
          if (this.runningJob && this.runningJob.id !== selectedJob.id) {
            this.jobQueue.push({
              id: this.runningJob.id,
              deadline: this.runningJob.deadline,
              remaining: this.runningJob.remaining,
              execTime: this.runningJob.execTime,
              period: this.runningJob.period,
              taskId: this.runningJob.taskId,
            });
          }

          // Set this job as the running job
          this.runningJob = { ...selectedJob };
          // Remove from queue since it's now running
          this.jobQueue = this.jobQueue.filter(j => j.id !== selectedJob.id);

          // Check if job completed
          if (this.runningJob.remaining <= 0) {
            this.runningJob = null;
          }
        }
      }
      // If no job is selected (idle), do nothing - the system is idle this tick
    }

    return {
      time: this.time,
      missedDeadlines: [...this.missedDeadlines],
    };
  }

  /**
   * Get the log of missed deadlines.
   * @returns {Array} Array of { taskId, tick } objects
   */
  getMissedDeadlines() {
    return [...this.missedDeadlines];
  }
}