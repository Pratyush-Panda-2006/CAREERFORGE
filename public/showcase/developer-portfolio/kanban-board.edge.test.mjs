import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeveloperPortfolioKanbanBoard, COLUMNS } from './kanban-board.js';

const memory = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
};

test('Issue #3562 - persists portfolio task moves across storage reloads', () => {
  const storage = memory();
  const board = new DeveloperPortfolioKanbanBoard({ storage });
  const t = board.addTask('Refactor WebGL Hero Shader', 'high');
  assert.equal(t.column, COLUMNS[0]);
  assert.equal(board.moveTask(t.id, 'In Progress'), true);
  assert.equal(board.moveTask(t.id, 'Done'), true);

  const reloaded = new DeveloperPortfolioKanbanBoard({ storage });
  assert.equal(reloaded.tasks.find((x) => x.id === t.id).column, 'Done');
});
