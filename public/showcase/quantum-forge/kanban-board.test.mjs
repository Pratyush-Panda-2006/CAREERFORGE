import test from 'node:test';
import assert from 'node:assert/strict';
import { QuantumForgeKanbanBoard, escapeHtml } from './kanban-board.js';

function createMemoryStorage() {
    const store = new Map();
    return {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => store.set(key, String(value)),
    };
}

test('escapeHtml encodes special HTML characters safely', () => {
    assert.equal(
        escapeHtml(`<script>alert("xss" & 'test')</script>`),
        '&lt;script&gt;alert(&quot;xss&quot; &amp; &#39;test&#39;)&lt;/script&gt;'
    );
});

test('addTask creates tasks with normalized priorities and rejects empty titles', () => {
    const board = new QuantumForgeKanbanBoard('test-board-1');
    assert.throws(() => board.addTask('   '), /Task title is required/);

    const task = board.addTask('Calibrate qubit', 'Critical', 'in-progress');
    assert.equal(task.id, 'qf-task-1');
    assert.equal(task.priority, 'Critical');
    assert.equal(task.column, 'in-progress');
    assert.equal(board.getTasksByColumn('in-progress').length, 1);
});

test('moveTask transfers tasks across columns and supports positional insertion', () => {
    const board = new QuantumForgeKanbanBoard('test-board-2');
    const t1 = board.addTask('Task 1', 'High', 'backlog');
    const t2 = board.addTask('Task 2', 'Medium', 'backlog');
    const t3 = board.addTask('Task 3', 'Low', 'review');

    board.moveTask(t3.id, 'backlog', 0);
    assert.deepEqual(
        board.getTasksByColumn('backlog').map((t) => t.id),
        [t3.id, t1.id, t2.id]
    );

    assert.throws(() => board.moveTask(t1.id, 'nonexistent'), /Invalid target column/);
});

test('reorderColumn updates lane ordering and deleteTask removes tasks', () => {
    const board = new QuantumForgeKanbanBoard('test-board-3');
    const order = board.reorderColumn('done', 'backlog');
    assert.deepEqual(order, ['done', 'backlog', 'in-progress', 'review']);

    const t1 = board.addTask('Delete me', 'Low', 'backlog');
    assert.equal(board.deleteTask(t1.id), true);
    assert.equal(board.deleteTask('missing-id'), false);
    assert.equal(board.getTasksByColumn('backlog').length, 0);
});

test('saveBoardState and loadBoardState persist tasks, sequence, and column order', () => {
    globalThis.localStorage = createMemoryStorage();
    try {
        const boardA = new QuantumForgeKanbanBoard('test-persist');
        boardA.reorderColumn('review', 'in-progress');
        boardA.addTask('Persisted task', 'High', 'review');

        const boardB = new QuantumForgeKanbanBoard('test-persist');
        assert.equal(boardB.loadBoardState(), true);
        assert.deepEqual(boardB.columns, ['backlog', 'review', 'in-progress', 'done']);
        assert.equal(boardB.tasks.length, 1);
        assert.equal(boardB.tasks[0].title, 'Persisted task');
    } finally {
        delete globalThis.localStorage;
    }
});
