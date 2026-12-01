import test from 'node:test';
import assert from 'node:assert/strict';
import { LegalSmartContractsKanbanBoard } from './kanban-board.js';

test('Issue #3516 - supports multi-column workflow lifecycle from backlog to done', () => {
  const board = new LegalSmartContractsKanbanBoard('issue-3516-lifecycle');
  board.clearBoard();

  const t1 = board.addTask('Draft Escrow Smart Contract', 'high', 'backlog');
  const t2 = board.addTask('Verify Multi-Sig Quorum', 'critical', 'backlog');
  assert.equal(board.getTasksByColumn('backlog').length, 2);

  board.moveTask(t1.id, 'in-progress');
  board.moveTask(t1.id, 'review');
  board.moveTask(t1.id, 'done');

  assert.equal(board.getTasksByColumn('backlog').length, 1);
  assert.equal(board.getTasksByColumn('done').length, 1);
  assert.equal(board.getTasksByColumn('done')[0].id, t1.id);
  assert.equal(board.getTasksByColumn('backlog')[0].id, t2.id);
});

test('Issue #3516 - rejects whitespace-only titles and unknown target columns', () => {
  const board = new LegalSmartContractsKanbanBoard('issue-3516-guards');
  board.clearBoard();

  assert.throws(() => board.addTask('   ', 'medium', 'backlog'));
  const t = board.addTask('Audit Gas Limits', 'low', 'backlog');
  assert.throws(() => board.moveTask(t.id, 'nonexistent-column'));
});
