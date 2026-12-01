import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RoboticsKinematicsPlanner } from './kinematics-planner.js';

describe('RoboticsKinematicsPlanner', () => {
  it('computes forward kinematics end-effector pose accurately', () => {
    const planner = new RoboticsKinematicsPlanner();
    // Two orthogonal links: 100 along +X, then +90 deg -> 50 along +Y
    const fk = planner.solveForwardKinematics([100, 50], [0, Math.PI / 2]);
    assert.equal(fk.joints.length, 3);
    assert.ok(Math.abs(fk.endEffector.x - 100) < 1e-4);
    assert.ok(Math.abs(fk.endEffector.y - 50) < 1e-4);
  });

  it('solves exact analytical 2-link IK with round-trip FK error < 1e-3', () => {
    const planner = new RoboticsKinematicsPlanner();
    const target = { x: 110, y: 85 };

    const down = planner.solveAnalytical2LinkIK(100, 80, target.x, target.y, 'elbow-down');
    const up = planner.solveAnalytical2LinkIK(100, 80, target.x, target.y, 'elbow-up');

    assert.equal(down.withinReach, true);
    assert.equal(up.withinReach, true);
    assert.ok(down.residualError < 1e-3);
    assert.ok(up.residualError < 1e-3);
    // Elbow-down and elbow-up must produce distinct elbow joint locations
    assert.notEqual(Math.round(down.joints[1].y), Math.round(up.joints[1].y));
  });

  it('clamps targets outside inner and outer workspace reach envelopes safely', () => {
    const planner = new RoboticsKinematicsPlanner();
    // L1 = 100, L2 = 40 -> minReach = 60, maxReach = 140
    const tooFar = planner.solveAnalytical2LinkIK(100, 40, 300, 0);
    assert.equal(tooFar.withinReach, false);
    assert.ok(Math.abs(tooFar.endEffector.x - 140) < 1e-3);

    const tooClose = planner.solveAnalytical2LinkIK(100, 40, 10, 0);
    assert.equal(tooClose.withinReach, false);
    assert.ok(Math.abs(tooClose.endEffector.x - 60) < 1e-3);
  });

  it('converges 3-link FABRIK solver onto reachable Cartesian targets', () => {
    const planner = new RoboticsKinematicsPlanner();
    const links = [100, 80, 60];
    const target = { x: 120, y: 110 };

    const res = planner.solveFABRIK(links, target, { tolerance: 1e-2, maxIterations: 200 });
    assert.equal(res.withinReach, true);
    assert.equal(res.converged, true);
    assert.ok(res.residualError <= 0.01);
    assert.equal(res.joints.length, 4);

    // Verify link length preservation across solved joints
    for (let i = 0; i < links.length; i++) {
      const len = Math.hypot(
        res.joints[i + 1].x - res.joints[i].x,
        res.joints[i + 1].y - res.joints[i].y
      );
      assert.ok(Math.abs(len - links[i]) < 0.05);
    }
  });

  it('interpolates smoothstep Cartesian waypoint trajectories without discontinuity', () => {
    const planner = new RoboticsKinematicsPlanner();
    const links = [110, 90, 50];
    const waypoints = [
      { x: 140, y: 30 },
      { x: 90, y: 130 },
      { x: -60, y: 120 }
    ];

    const traj = planner.interpolateWaypoints(links, waypoints, 6);
    assert.equal(traj.pointCount, 13); // 1 + 6 + 6
    assert.equal(traj.allWithinReach, true);
    assert.ok(traj.maxResidualError < 0.05);
  });

  it('rejects invalid link lengths, non-finite inputs, and malformed trajectories', () => {
    const planner = new RoboticsKinematicsPlanner();
    assert.throws(() => planner.solveForwardKinematics([100], [0]), Error);
    assert.throws(() => planner.solveAnalytical2LinkIK(-10, 50, 20, 20), RangeError);
    assert.throws(() => planner.solveFABRIK([80, 80], { x: NaN, y: 10 }), RangeError);
    assert.throws(() => planner.interpolateWaypoints([80, 80], [{ x: 10, y: 10 }]), Error);
  });
});
