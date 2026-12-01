import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DocsPortalKanbanBoard, COLUMNS } from './kanban-board.js';

const memory = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
};

test('Issue #3572 - supports full workflow column progression across all 4 stages', () => {
  const board = new DocsPortalKanbanBoard({ storage: memory() });
  const task = board.addTask('Publish OpenAPI v3.1 Guide', 'high');
  assert.equal(task.column, COLUMNS[0]);

  for (const col of COLUMNS.slice(1)) {
    assert.equal(board.moveTask(task.id, col), true);
    assert.equal(board.tasks.find((t) => t.id === task.id).column, col);
  }
});

test('Issue #3572 - rejects invalid priority and unknown column transitions', () => {
  const board = new DocsPortalKanbanBoard({ storage: memory() });
  assert.equal(board.addTask('Valid Title', 'invalid-priority'), null);
  const task = board.addTask('SDK Quickstart', 'medium');
  assert.equal(board.moveTask(task.id, 'Archived'), false);
  assert.equal(board.tasks.find((t) => t.id === task.id).column, 'Backlog');
});
