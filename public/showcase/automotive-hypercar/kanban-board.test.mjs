import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AutomotiveHypercarKanbanBoard } from './kanban-board.js';

const memory = () => {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
};

test('adds trimmed tasks to the backlog and rejects bad input', () => {
  const board = new AutomotiveHypercarKanbanBoard({ storage: memory() });
  assert.equal(board.addTask('  Torque check  ', 'high').column, 'Backlog');
  assert.equal(board.tasks[0].title, 'Torque check');
  assert.equal(board.addTask('   '), null);
  assert.equal(board.addTask('x', 'urgent'), null);
  assert.equal(board.tasks.length, 1);
});

test('moves a task and keeps it after a reload', () => {
  const storage = memory();
  const board = new AutomotiveHypercarKanbanBoard({ storage });
  const { id } = board.addTask('Tyre swap');
  assert.equal(board.moveTask(id, 'Done'), true);
  assert.equal(board.moveTask(id, 'Archive'), false);
  assert.equal(board.moveTask('missing', 'Done'), false);
  const reloaded = new AutomotiveHypercarKanbanBoard({ storage });
  assert.equal(reloaded.tasks[0].column, 'Done');
  assert.notEqual(reloaded.addTask('Next').id, id);
});

test('an emptied board stays empty and broken data falls back to the seed', () => {
  const seed = [{ id: 'task-1', title: 'Seed', priority: 'low', column: 'Review' }];
  const empty = memory();
  empty.setItem('automotive-hypercar-kanban', '[]');
  assert.deepEqual(new AutomotiveHypercarKanbanBoard({ storage: empty, seed }).tasks, []);
  const broken = memory();
  broken.setItem('automotive-hypercar-kanban', '{oops');
  assert.deepEqual(new AutomotiveHypercarKanbanBoard({ storage: broken, seed }).tasks, seed);
});

test('keeps working when storage is full or unavailable', () => {
  const storage = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
  const board = new AutomotiveHypercarKanbanBoard({ storage });
  assert.ok(board.addTask('Run lap'));
  assert.equal(board.saveBoardState(), false);
  assert.equal(new AutomotiveHypercarKanbanBoard({ storage: null }).saveBoardState(), false);
});

test('supports column reordering, column filtering, and task deletion', () => {
  const board = new AutomotiveHypercarKanbanBoard({ storage: memory() });
  const task = board.addTask('Aero wind-tunnel check', 'high');
  assert.equal(board.getTasksByColumn('Backlog').length, 1);
  assert.deepEqual(board.getTasksByColumn('Invalid'), []);
  assert.equal(board.reorderColumns('Done', 'Backlog'), true);
  assert.equal(board.columns[0], 'Done');
  assert.equal(board.reorderColumns('Unknown', 'Backlog'), false);
  assert.equal(board.deleteTask(task.id), true);
  assert.equal(board.deleteTask('missing'), false);
  assert.equal(board.tasks.length, 0);
});
