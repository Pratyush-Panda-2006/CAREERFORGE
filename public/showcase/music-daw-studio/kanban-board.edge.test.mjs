import test from 'node:test';
import assert from 'node:assert/strict';
import { MusicDawStudioKanbanBoard, DEFAULT_COLUMNS } from './kanban-board.js';

test('Issue #3501 - column reordering preserves all columns and defensive cloning', () => {
  const board = new MusicDawStudioKanbanBoard('issue-3501-cols-' + Date.now());
  board.reorderColumns('done', 'backlog');
  assert.deepEqual(board.getColumnOrder(), ['done', 'backlog', 'in-progress', 'review']);

  const copy = board.getColumnOrder();
  copy.push('mutated');
  assert.deepEqual(board.getColumnOrder(), ['done', 'backlog', 'in-progress', 'review']);
  assert.equal(DEFAULT_COLUMNS.length, 4);
});

test('Issue #3501 - moveColumnByOffset shifts lane position safely within bounds', () => {
  const board = new MusicDawStudioKanbanBoard('issue-3501-offset-' + Date.now());
  board.moveColumnByOffset('backlog', 2);
  assert.deepEqual(board.getColumnOrder(), ['in-progress', 'review', 'backlog', 'done']);
});
