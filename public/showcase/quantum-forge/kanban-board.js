const DEFAULT_COLUMNS = ['backlog', 'in-progress', 'review', 'done'];
const VALID_PRIORITIES = ['Critical', 'High', 'Medium', 'Low'];

export function escapeHtml(value) {
    return String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

export class QuantumForgeKanbanBoard {
    constructor(storageKey = 'quantum_forge_kanban_board_v1') {
        this.storageKey = storageKey;
        this.columns = [...DEFAULT_COLUMNS];
        this.tasks = [];
        this.sequence = 0;
    }

    addTask(title, priority = 'Medium', column = 'backlog') {
        const cleanTitle = String(title || '').trim();
        if (!cleanTitle) {
            throw new Error('Task title is required.');
        }
        const normalizedPriority = VALID_PRIORITIES.includes(priority) ? priority : 'Medium';
        const targetCol = this.columns.includes(column) ? column : this.columns[0];
        const task = {
            id: `qf-task-${++this.sequence}`,
            title: cleanTitle,
            priority: normalizedPriority,
            column: targetCol,
            createdAt: new Date().toISOString(),
        };
        this.tasks.push(task);
        this.saveBoardState();
        return task;
    }

    moveTask(taskId, targetColumn, targetIndex = null) {
        if (!this.columns.includes(targetColumn)) {
            throw new Error(`Invalid target column "${targetColumn}".`);
        }
        const currentIndex = this.tasks.findIndex((item) => item.id === taskId);
        if (currentIndex === -1) return null;

        const [task] = this.tasks.splice(currentIndex, 1);
        task.column = targetColumn;

        if (typeof targetIndex === 'number' && Number.isInteger(targetIndex) && targetIndex >= 0) {
            const laneTasks = this.tasks.filter((item) => item.column === targetColumn);
            const clampedIndex = Math.min(targetIndex, laneTasks.length);
            if (clampedIndex >= laneTasks.length) {
                this.tasks.push(task);
            } else {
                const anchorTask = laneTasks[clampedIndex];
                const insertAt = this.tasks.indexOf(anchorTask);
                this.tasks.splice(insertAt, 0, task);
            }
        } else {
            this.tasks.push(task);
        }

        this.saveBoardState();
        return task;
    }

    deleteTask(taskId) {
        const index = this.tasks.findIndex((item) => item.id === taskId);
        if (index === -1) return false;
        this.tasks.splice(index, 1);
        this.saveBoardState();
        return true;
    }

    reorderColumn(sourceColumn, targetColumn) {
        const fromIndex = this.columns.indexOf(sourceColumn);
        const toIndex = this.columns.indexOf(targetColumn);
        if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) {
            return [...this.columns];
        }
        const [moved] = this.columns.splice(fromIndex, 1);
        this.columns.splice(toIndex, 0, moved);
        this.saveBoardState();
        return [...this.columns];
    }

    getTasksByColumn(column) {
        return this.tasks.filter((task) => task.column === column);
    }

    saveBoardState() {
        const payload = JSON.stringify({
            sequence: this.sequence,
            columns: this.columns,
            tasks: this.tasks,
        });
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(this.storageKey, payload);
        }
        return payload;
    }

    loadBoardState() {
        if (typeof localStorage === 'undefined') return false;
        const raw = localStorage.getItem(this.storageKey);
        if (!raw) return false;
        try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed.columns)) {
                const validCols = parsed.columns.filter((col) => DEFAULT_COLUMNS.includes(col));
                const missingCols = DEFAULT_COLUMNS.filter((col) => !validCols.includes(col));
                this.columns = [...validCols, ...missingCols];
            }
            if (Array.isArray(parsed.tasks)) {
                this.tasks = parsed.tasks.filter(
                    (task) => task && typeof task.id === 'string' && typeof task.title === 'string' && this.columns.includes(task.column)
                );
                this.sequence = Number(parsed.sequence) || this.tasks.length;
                return true;
            }
        } catch {
            return false;
        }
        return false;
    }
}

function createTaskCardElement(task) {
    const card = document.createElement('article');
    card.className = 'task-card';
    card.draggable = true;
    card.dataset.taskId = task.id;

    const top = document.createElement('div');
    top.className = 'task-card__top';

    const tag = document.createElement('span');
    tag.className = `priority-tag priority-tag--${task.priority.toLowerCase()}`;
    tag.textContent = task.priority;

    const meta = document.createElement('div');
    meta.className = 'task-card__meta';

    const idSpan = document.createElement('span');
    idSpan.className = 'task-id';
    idSpan.textContent = task.id;

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'task-delete';
    deleteBtn.dataset.deleteTask = task.id;
    deleteBtn.setAttribute('aria-label', `Delete ${task.title}`);
    deleteBtn.textContent = '×';

    meta.append(idSpan, deleteBtn);
    top.append(tag, meta);

    const titleEl = document.createElement('p');
    titleEl.className = 'task-title';
    titleEl.textContent = task.title;

    card.append(top, titleEl);
    return card;
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const boardEl = document.getElementById('kanban-board');
        const openModalBtn = document.getElementById('open-task-modal-btn');
        const closeModalBtn = document.getElementById('close-task-modal-btn');
        const resetBoardBtn = document.getElementById('reset-board-btn');
        const modalEl = document.getElementById('task-modal');
        const taskFormEl = document.getElementById('new-task-form');
        const titleInputEl = document.getElementById('task-title-input');
        const prioritySelectEl = document.getElementById('task-priority-input');
        const columnSelectEl = document.getElementById('task-column-input');

        if (!boardEl) return;

        const board = new QuantumForgeKanbanBoard();

        const seedDefaultTasks = () => {
            board.tasks = [];
            board.sequence = 0;
            board.columns = [...DEFAULT_COLUMNS];
            board.addTask('Calibrate Dilution Refrigerator Stage 2', 'Critical', 'backlog');
            board.addTask('Synthesize Surface Code Decoder', 'High', 'in-progress');
            board.addTask('Verify Bell-State Fidelity Telemetry', 'Medium', 'review');
            board.addTask('Archive Cryo Sensor Logs', 'Low', 'done');
        };

        if (!board.loadBoardState() || board.tasks.length === 0) {
            seedDefaultTasks();
        }

        let draggedTaskId = null;
        let draggedColumnId = null;

        function render() {
            const laneMap = new Map();
            boardEl.querySelectorAll('.kanban-lane').forEach((laneEl) => {
                laneMap.set(laneEl.dataset.column, laneEl);
            });

            board.columns.forEach((col, index) => {
                const laneEl = laneMap.get(col);
                if (!laneEl) return;
                boardEl.appendChild(laneEl);

                const listEl = laneEl.querySelector('.lane-cards');
                const countEl = laneEl.querySelector('.lane-count');
                const leftBtn = laneEl.querySelector('[data-move-col="left"]');
                const rightBtn = laneEl.querySelector('[data-move-col="right"]');

                if (leftBtn) leftBtn.disabled = index === 0;
                if (rightBtn) rightBtn.disabled = index === board.columns.length - 1;

                const items = board.getTasksByColumn(col);
                if (countEl) countEl.textContent = String(items.length);
                if (listEl) {
                    listEl.replaceChildren(...items.map(createTaskCardElement));
                }
            });
        }

        boardEl.addEventListener('click', (event) => {
            const deleteBtn = event.target.closest('[data-delete-task]');
            if (deleteBtn) {
                board.deleteTask(deleteBtn.dataset.deleteTask);
                render();
                return;
            }

            const moveBtn = event.target.closest('[data-move-col]');
            if (moveBtn) {
                const laneEl = moveBtn.closest('.kanban-lane');
                const col = laneEl?.dataset.column;
                if (!col) return;
                const idx = board.columns.indexOf(col);
                const targetIdx = moveBtn.dataset.moveCol === 'left' ? idx - 1 : idx + 1;
                if (targetIdx >= 0 && targetIdx < board.columns.length) {
                    board.reorderColumn(col, board.columns[targetIdx]);
                    render();
                }
            }
        });

        boardEl.addEventListener('dragstart', (event) => {
            const card = event.target.closest('.task-card');
            if (card) {
                draggedTaskId = card.dataset.taskId;
                draggedColumnId = null;
                card.classList.add('is-dragging');
                event.dataTransfer?.setData('text/plain', `task:${draggedTaskId}`);
                return;
            }

            const laneHeader = event.target.closest('.lane-header');
            const lane = laneHeader?.closest('.kanban-lane');
            if (lane) {
                draggedColumnId = lane.dataset.column;
                draggedTaskId = null;
                lane.classList.add('is-column-dragging');
                event.dataTransfer?.setData('text/plain', `col:${draggedColumnId}`);
            }
        });

        boardEl.addEventListener('dragend', () => {
            draggedTaskId = null;
            draggedColumnId = null;
            boardEl.querySelectorAll('.task-card.is-dragging').forEach((el) => el.classList.remove('is-dragging'));
            boardEl.querySelectorAll('.kanban-lane').forEach((lane) => {
                lane.classList.remove('is-drag-over', 'is-column-dragging', 'is-column-drop-target');
            });
        });

        boardEl.addEventListener('dragover', (event) => {
            const lane = event.target.closest('.kanban-lane');
            if (!lane) return;
            event.preventDefault();
            if (draggedColumnId) {
                if (lane.dataset.column !== draggedColumnId) {
                    lane.classList.add('is-column-drop-target');
                }
            } else {
                lane.classList.add('is-drag-over');
            }
        });

        boardEl.addEventListener('dragleave', (event) => {
            const lane = event.target.closest('.kanban-lane');
            if (!lane) return;
            if (!lane.contains(event.relatedTarget)) {
                lane.classList.remove('is-drag-over', 'is-column-drop-target');
            }
        });

        boardEl.addEventListener('drop', (event) => {
            const lane = event.target.closest('.kanban-lane');
            if (!lane) return;
            event.preventDefault();
            lane.classList.remove('is-drag-over', 'is-column-drop-target');

            const targetColumn = lane.dataset.column;
            const rawData = event.dataTransfer?.getData('text/plain') || '';

            if (draggedColumnId || rawData.startsWith('col:')) {
                const sourceColumn = draggedColumnId || rawData.slice(4);
                if (sourceColumn && targetColumn) {
                    board.reorderColumn(sourceColumn, targetColumn);
                    render();
                }
                draggedColumnId = null;
                return;
            }

            const taskId = draggedTaskId || (rawData.startsWith('task:') ? rawData.slice(5) : rawData);
            if (taskId && targetColumn) {
                const targetCard = event.target.closest('.task-card');
                let targetIndex = null;
                if (targetCard && targetCard.dataset.taskId !== taskId) {
                    const cards = [...lane.querySelectorAll('.task-card')];
                    const cardIndex = cards.indexOf(targetCard);
                    if (cardIndex !== -1) {
                        const rect = targetCard.getBoundingClientRect();
                        targetIndex = event.clientY > rect.top + rect.height / 2 ? cardIndex + 1 : cardIndex;
                    }
                }
                board.moveTask(taskId, targetColumn, targetIndex);
                render();
            }
            draggedTaskId = null;
        });

        openModalBtn?.addEventListener('click', () => {
            if (typeof modalEl?.showModal === 'function') {
                modalEl.showModal();
            } else {
                modalEl?.setAttribute('open', '');
            }
            titleInputEl?.focus();
        });

        closeModalBtn?.addEventListener('click', () => {
            if (typeof modalEl?.close === 'function') {
                modalEl.close();
            } else {
                modalEl?.removeAttribute('open');
            }
        });

        resetBoardBtn?.addEventListener('click', () => {
            seedDefaultTasks();
            render();
        });

        taskFormEl?.addEventListener('submit', (event) => {
            event.preventDefault();
            const title = titleInputEl?.value.trim();
            const priority = prioritySelectEl?.value || 'Medium';
            const column = columnSelectEl?.value || 'backlog';
            if (!title) return;

            board.addTask(title, priority, column);
            if (titleInputEl) titleInputEl.value = '';
            if (typeof modalEl?.close === 'function') {
                modalEl.close();
            } else {
                modalEl?.removeAttribute('open');
            }
            render();
        });

        render();
    });
}
