/**
 * RoboticsKinematicsPlanner
 * Autonomous client-side planar robotic manipulator kinematics & trajectory planning engine.
 * Provides N-link Forward Kinematics, analytical closed-form 2-DOF Inverse Kinematics
 * (elbow-up/elbow-down), multi-link FABRIK iterative IK, workspace reach envelopes,
 * and smoothstep Cartesian waypoint trajectory interpolation.
 */

class RoboticsKinematicsPlanner {
  constructor(options = {}) {
    this.defaultLinks = Array.isArray(options.linkLengths) && options.linkLengths.length >= 2
      ? options.linkLengths.map(Number)
      : [120, 95, 65];
  }

  static validateLinks(linkLengths) {
    if (!Array.isArray(linkLengths) || linkLengths.length < 2) {
      throw new Error('linkLengths must be an array of at least 2 positive numbers');
    }
    for (const len of linkLengths) {
      if (typeof len !== 'number' || !Number.isFinite(len) || len <= 0) {
        throw new RangeError('Every link length must be a positive finite number');
      }
    }
  }

  /**
   * Computes forward kinematics joint positions for an N-link planar manipulator.
   * @param {Array<number>} linkLengths
   * @param {Array<number>} jointAnglesRad - Relative joint angles at each joint
   */
  solveForwardKinematics(linkLengths, jointAnglesRad) {
    RoboticsKinematicsPlanner.validateLinks(linkLengths);
    if (!Array.isArray(jointAnglesRad) || jointAnglesRad.length !== linkLengths.length) {
      throw new Error('jointAnglesRad length must match linkLengths length');
    }

    const joints = [{ x: 0, y: 0 }];
    let x = 0;
    let y = 0;
    let cumulativeAngle = 0;

    for (let i = 0; i < linkLengths.length; i++) {
      const ang = jointAnglesRad[i];
      if (typeof ang !== 'number' || !Number.isFinite(ang)) {
        throw new RangeError('Joint angles must be finite numbers');
      }
      cumulativeAngle += ang;
      x += linkLengths[i] * Math.cos(cumulativeAngle);
      y += linkLengths[i] * Math.sin(cumulativeAngle);
      joints.push({
        x: Number(x.toFixed(6)),
        y: Number(y.toFixed(6))
      });
    }

    return {
      joints,
      endEffector: joints[joints.length - 1],
      cumulativeAngleRad: Number(cumulativeAngle.toFixed(6))
    };
  }

  /**
   * Computes analytical workspace reach bounds [minReach, maxReach].
   */
  computeWorkspaceBounds(linkLengths) {
    RoboticsKinematicsPlanner.validateLinks(linkLengths);
    const maxReach = linkLengths.reduce((acc, l) => acc + l, 0);
    const longest = Math.max(...linkLengths);
    const restSum = maxReach - longest;
    const minReach = Math.max(0, longest - restSum);
    return {
      minReach: Number(minReach.toFixed(6)),
      maxReach: Number(maxReach.toFixed(6))
    };
  }

  /**
   * Clamps a target point inside the reachable annular workspace.
   */
  clampTargetToWorkspace(linkLengths, targetX, targetY) {
    if (!Number.isFinite(targetX) || !Number.isFinite(targetY)) {
      throw new RangeError('Target coordinates must be finite numbers');
    }
    const { minReach, maxReach } = this.computeWorkspaceBounds(linkLengths);
    const dist = Math.hypot(targetX, targetY);

    if (dist === 0) {
      return {
        x: minReach,
        y: 0,
        withinReach: minReach === 0,
        distanceFromOrigin: 0
      };
    }

    if (dist > maxReach) {
      const scale = maxReach / dist;
      return {
        x: targetX * scale,
        y: targetY * scale,
        withinReach: false,
        distanceFromOrigin: dist
      };
    }

    if (dist < minReach) {
      const scale = minReach / dist;
      return {
        x: targetX * scale,
        y: targetY * scale,
        withinReach: false,
        distanceFromOrigin: dist
      };
    }

    return {
      x: targetX,
      y: targetY,
      withinReach: true,
      distanceFromOrigin: dist
    };
  }

  /**
   * Exact analytical 2-DOF planar inverse kinematics using Law of Cosines.
   * Supports 'elbow-down' (theta2 >= 0) and 'elbow-up' (theta2 <= 0).
   */
  solveAnalytical2LinkIK(l1, l2, targetX, targetY, elbowConfig = 'elbow-down') {
    RoboticsKinematicsPlanner.validateLinks([l1, l2]);
    const clamped = this.clampTargetToWorkspace([l1, l2], targetX, targetY);
    const tx = clamped.x;
    const ty = clamped.y;

    const rSq = tx * tx + ty * ty;
    let cosTheta2 = (rSq - l1 * l1 - l2 * l2) / (2 * l1 * l2);
    cosTheta2 = Math.min(1, Math.max(-1, cosTheta2));

    const sign = elbowConfig === 'elbow-up' ? -1 : 1;
    const theta2 = sign * Math.acos(cosTheta2);
    const k1 = l1 + l2 * Math.cos(theta2);
    const k2 = l2 * Math.sin(theta2);
    const theta1 = Math.atan2(ty, tx) - Math.atan2(k2, k1);

    const fk = this.solveForwardKinematics([l1, l2], [theta1, theta2]);
    const residualError = Math.hypot(fk.endEffector.x - tx, fk.endEffector.y - ty);

    return {
      elbowConfig,
      theta1Rad: Number(theta1.toFixed(6)),
      theta2Rad: Number(theta2.toFixed(6)),
      joints: fk.joints,
      endEffector: fk.endEffector,
      clampedTarget: { x: Number(tx.toFixed(4)), y: Number(ty.toFixed(4)) },
      withinReach: clamped.withinReach,
      residualError: Number(residualError.toFixed(6))
    };
  }

  /**
   * Iterative N-link FABRIK (Forward And Backward Reaching Inverse Kinematics) solver.
   */
  solveFABRIK(linkLengths, target, options = {}) {
    RoboticsKinematicsPlanner.validateLinks(linkLengths);
    if (!target || !Number.isFinite(target.x) || !Number.isFinite(target.y)) {
      throw new RangeError('Valid target {x, y} is required');
    }

    const tolerance = options.tolerance || 1e-3;
    const maxIterations = options.maxIterations || 150;
    const clamped = this.clampTargetToWorkspace(linkLengths, target.x, target.y);
    const goal = { x: clamped.x, y: clamped.y };

    // Initialize joints collinearly pointing slightly tilted toward goal to prevent degenerate locking
    const joints = [{ x: 0, y: 0 }];
    const baseAngle = Math.atan2(goal.y, goal.x) + 0.05;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < linkLengths.length; i++) {
      cx += linkLengths[i] * Math.cos(baseAngle + i * 0.05);
      cy += linkLengths[i] * Math.sin(baseAngle + i * 0.05);
      joints.push({ x: cx, y: cy });
    }

    const n = joints.length;
    let iterations = 0;
    let residualError = Math.hypot(joints[n - 1].x - goal.x, joints[n - 1].y - goal.y);

    while (residualError > tolerance && iterations < maxIterations) {
      iterations++;

      // Forward pass: pin end-effector to goal and pull joints backward
      joints[n - 1] = { x: goal.x, y: goal.y };
      for (let i = n - 2; i >= 0; i--) {
        const dx = joints[i].x - joints[i + 1].x;
        const dy = joints[i].y - joints[i + 1].y;
        const dist = Math.hypot(dx, dy) || 1e-9;
        const lambda = linkLengths[i] / dist;
        joints[i] = {
          x: (1 - lambda) * joints[i + 1].x + lambda * joints[i].x,
          y: (1 - lambda) * joints[i + 1].y + lambda * joints[i].y
        };
      }

      // Backward pass: pin root joint to (0, 0) and push joints forward
      joints[0] = { x: 0, y: 0 };
      for (let i = 0; i < n - 1; i++) {
        const dx = joints[i + 1].x - joints[i].x;
        const dy = joints[i + 1].y - joints[i].y;
        const dist = Math.hypot(dx, dy) || 1e-9;
        const lambda = linkLengths[i] / dist;
        joints[i + 1] = {
          x: (1 - lambda) * joints[i].x + lambda * joints[i + 1].x,
          y: (1 - lambda) * joints[i].y + lambda * joints[i + 1].y
        };
      }

      residualError = Math.hypot(joints[n - 1].x - goal.x, joints[n - 1].y - goal.y);
    }

    // Derive relative joint angles from joint chain
    const jointAnglesRad = [];
    let prevAbsAngle = 0;
    for (let i = 0; i < n - 1; i++) {
      const absAngle = Math.atan2(joints[i + 1].y - joints[i].y, joints[i + 1].x - joints[i].x);
      let rel = absAngle - prevAbsAngle;
      while (rel > Math.PI) rel -= 2 * Math.PI;
      while (rel < -Math.PI) rel += 2 * Math.PI;
      jointAnglesRad.push(Number(rel.toFixed(6)));
      prevAbsAngle = absAngle;
    }

    const formattedJoints = joints.map(p => ({
      x: Number(p.x.toFixed(4)),
      y: Number(p.y.toFixed(4))
    }));

    return {
      joints: formattedJoints,
      jointAnglesRad,
      endEffector: formattedJoints[n - 1],
      clampedTarget: { x: Number(goal.x.toFixed(4)), y: Number(goal.y.toFixed(4)) },
      withinReach: clamped.withinReach,
      converged: residualError <= tolerance,
      iterations,
      residualError: Number(residualError.toFixed(6))
    };
  }

  /**
   * Generates smoothstep-interpolated Cartesian trajectory between waypoints and solves IK per step.
   */
  interpolateWaypoints(linkLengths, waypoints, stepsPerSegment = 10) {
    RoboticsKinematicsPlanner.validateLinks(linkLengths);
    if (!Array.isArray(waypoints) || waypoints.length < 2) {
      throw new Error('At least 2 waypoints are required for trajectory interpolation');
    }
    if (!Number.isInteger(stepsPerSegment) || stepsPerSegment < 1) {
      throw new RangeError('stepsPerSegment must be a positive integer');
    }

    const trajectory = [];
    let maxResidualError = 0;
    let allWithinReach = true;

    for (let seg = 0; seg < waypoints.length - 1; seg++) {
      const p0 = waypoints[seg];
      const p1 = waypoints[seg + 1];
      const startStep = seg === 0 ? 0 : 1;

      for (let s = startStep; s <= stepsPerSegment; s++) {
        const u = s / stepsPerSegment;
        const smoothU = u * u * (3 - 2 * u); // Smoothstep S-curve velocity profile
        const x = p0.x + (p1.x - p0.x) * smoothU;
        const y = p0.y + (p1.y - p0.y) * smoothU;

        const solved = linkLengths.length === 2
          ? this.solveAnalytical2LinkIK(linkLengths[0], linkLengths[1], x, y, 'elbow-down')
          : this.solveFABRIK(linkLengths, { x, y });

        if (!solved.withinReach) allWithinReach = false;
        if (solved.residualError > maxResidualError) {
          maxResidualError = solved.residualError;
        }

        trajectory.push({
          segment: seg,
          t: Number(u.toFixed(3)),
          target: { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) },
          endEffector: solved.endEffector,
          joints: solved.joints,
          withinReach: solved.withinReach,
          residualError: solved.residualError
        });
      }
    }

    return {
      pointCount: trajectory.length,
      allWithinReach,
      maxResidualError: Number(maxResidualError.toFixed(6)),
      trajectory
    };
  }

  initUI(containerId = 'robotics-ik-container') {
    const root = document.getElementById(containerId);
    if (!root) return;

    const presets = {
      pickPlace: {
        links: [110, 90, 55],
        waypoints: [
          { x: 160, y: 40 },
          { x: 110, y: 150 },
          { x: -90, y: 145 },
          { x: -165, y: 35 }
        ]
      },
      precisionArc: {
        links: [120, 95],
        waypoints: [
          { x: 170, y: -30 },
          { x: 130, y: 110 },
          { x: 30, y: 175 }
        ]
      }
    };

    let activeKey = 'pickPlace';
    let elbowMode = 'elbow-down';
    let targetPt = { x: 140, y: 110 };

    const render = () => {
      const preset = presets[activeKey];
      const l1 = Number(document.getElementById('link1-range')?.value || preset.links[0]);
      const l2 = Number(document.getElementById('link2-range')?.value || preset.links[1]);
      const links = preset.links.length === 3 ? [l1, l2, preset.links[2]] : [l1, l2];

      const bounds = this.computeWorkspaceBounds(links);
      const ik = links.length === 2
        ? this.solveAnalytical2LinkIK(links[0], links[1], targetPt.x, targetPt.y, elbowMode)
        : this.solveFABRIK(links, targetPt);

      const traj = this.interpolateWaypoints(links, preset.waypoints, 8);

      const reachEl = document.getElementById('metric-reach-bounds');
      if (reachEl) reachEl.textContent = `${bounds.minReach.toFixed(0)} – ${bounds.maxReach.toFixed(0)} mm`;

      const errEl = document.getElementById('metric-ik-error');
      if (errEl) errEl.textContent = `${ik.residualError.toFixed(4)} mm`;

      const eeEl = document.getElementById('metric-ee-pose');
      if (eeEl) eeEl.textContent = `(${ik.endEffector.x.toFixed(1)}, ${ik.endEffector.y.toFixed(1)})`;

      const canvas = document.getElementById('ik-arm-canvas');
      if (canvas && canvas.getContext) {
        const ctx = canvas.getContext('2d');
        const W = canvas.width;
        const H = canvas.height;
        const cx = W / 2;
        const cy = H * 0.68;

        ctx.fillStyle = '#070b14';
        ctx.fillRect(0, 0, W, H);

        // Outer & inner reach envelopes
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.arc(cx, cy, bounds.maxReach, 0, Math.PI * 2);
        ctx.stroke();

        if (bounds.minReach > 0) {
          ctx.beginPath();
          ctx.arc(cx, cy, bounds.minReach, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.setLineDash([]);

        // Waypoint spline
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        traj.trajectory.forEach((pt, idx) => {
          const sx = cx + pt.target.x;
          const sy = cy - pt.target.y;
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.stroke();

        // Robotic links
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ik.joints.forEach((j, idx) => {
          const sx = cx + j.x;
          const sy = cy - j.y;
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.stroke();

        // Joints
        ik.joints.forEach((j, idx) => {
          ctx.fillStyle = idx === 0 ? '#ef4444' : '#38bdf8';
          ctx.beginPath();
          ctx.arc(cx + j.x, cy - j.y, idx === 0 ? 7 : 5, 0, Math.PI * 2);
          ctx.fill();
        });

        // Target crosshair
        const tx = cx + targetPt.x;
        const ty = cy - targetPt.y;
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(tx - 8, ty);
        ctx.lineTo(tx + 8, ty);
        ctx.moveTo(tx, ty - 8);
        ctx.lineTo(tx, ty + 8);
        ctx.stroke();
      }
    };

    const canvas = document.getElementById('ik-arm-canvas');
    if (canvas) {
      canvas.addEventListener('click', e => {
        const rect = canvas.getBoundingClientRect();
        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;
        const px = (e.clientX - rect.left) * scaleX;
        const py = (e.clientY - rect.top) * scaleY;
        targetPt = {
          x: px - canvas.width / 2,
          y: canvas.height * 0.68 - py
        };
        render();
      });
    }

    ['preset-select', 'elbow-select', 'link1-range', 'link2-range'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('change', e => {
          if (id === 'preset-select') activeKey = e.target.value;
          if (id === 'elbow-select') elbowMode = e.target.value;
          render();
        });
      }
    });

    render();
  }
}

if (typeof window !== 'undefined') {
  window.RoboticsKinematicsPlanner = RoboticsKinematicsPlanner;
  window.addEventListener('DOMContentLoaded', () => {
    const autoRoot = document.getElementById('robotics-ik-container');
    if (autoRoot) {
      const planner = new RoboticsKinematicsPlanner();
      planner.initUI();
    }
  });
}

export { RoboticsKinematicsPlanner };
