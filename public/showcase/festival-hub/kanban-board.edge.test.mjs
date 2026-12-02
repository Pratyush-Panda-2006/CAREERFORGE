import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FestivalHubKanbanBoard, COLUMNS } from './kanban-board.js';

const memory = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
};

test('Issue #3547 - manages festival stage tasks across all kanban columns', () => {
  const board = new FestivalHubKanbanBoard({ storage: memory() });
  const t = board.addTask('Confirm Main Stage Soundcheck', 'high');
  assert.equal(t.column, COLUMNS[0]);
  assert.equal(board.moveTask(t.id, 'Review'), true);
  assert.equal(board.moveTask(t.id, 'Done'), true);
  assert.equal(board.tasks.find((x) => x.id === t.id).column, 'Done');
  assert.equal(board.addTask('   '), null);
});
