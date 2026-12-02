import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EcommerceStoreKanbanBoard } from './kanban-board.js';

const memory = () => {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
};

test('adds trimmed tasks to the backlog and rejects bad input', () => {
  const board = new EcommerceStoreKanbanBoard({ storage: memory() });
  assert.equal(board.addTask('  Refund  ', 'high').column, 'Backlog');
  assert.equal(board.tasks[0].title, 'Refund');
  assert.equal(board.addTask('   '), null);
  assert.equal(board.addTask('x', 'urgent'), null);
  assert.equal(board.tasks.length, 1);
});

test('moves a task and keeps it after a reload', () => {
  const storage = memory();
  const board = new EcommerceStoreKanbanBoard({ storage });
  const { id } = board.addTask('Restock');
  assert.equal(board.moveTask(id, 'Done'), true);
  assert.equal(board.moveTask(id, 'Archive'), false);
  assert.equal(board.moveTask('missing', 'Done'), false);
  const reloaded = new EcommerceStoreKanbanBoard({ storage });
  assert.equal(reloaded.tasks[0].column, 'Done');
  assert.notEqual(reloaded.addTask('Next').id, id);
});

test('an emptied board stays empty and broken data falls back to the seed', () => {
  const seed = [{ id: 'task-1', title: 'Seed', priority: 'low', column: 'Review' }];
  const empty = memory();
  empty.setItem('ecommerce-store-kanban', '[]');
  assert.deepEqual(new EcommerceStoreKanbanBoard({ storage: empty, seed }).tasks, []);
  const broken = memory();
  broken.setItem('ecommerce-store-kanban', '{oops');
  assert.deepEqual(new EcommerceStoreKanbanBoard({ storage: broken, seed }).tasks, seed);
});

test('keeps working when storage is full or unavailable', () => {
  const storage = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
  const board = new EcommerceStoreKanbanBoard({ storage });
  assert.ok(board.addTask('Ship order'));
  assert.equal(board.saveBoardState(), false);
  assert.equal(new EcommerceStoreKanbanBoard({ storage: null }).saveBoardState(), false);
});

test('ecommerce-store fulfillment pipeline across kanban columns (#3532)', () => {
  const board = new EcommerceStoreKanbanBoard({ storage: memory() });
  const task = board.addTask('Pack Express Order #9012', 'high');
  assert.equal(task.column, 'Backlog');

  board.moveTask(task.id, 'In Progress');
  board.moveTask(task.id, 'Review');
  board.moveTask(task.id, 'Done');
  board.saveBoardState();

  assert.equal(board.tasks.find(t => t.id === task.id).column, 'Done');
});
