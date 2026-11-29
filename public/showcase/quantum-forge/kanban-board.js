function escapeHtml(value) {
    return String(value)
        .replaceAll('&', '&')
        .replaceAll('<', '<')
        .replaceAll('>', '>')
        .replaceAll('"', '"')
        .replaceAll("'", ''');
}

export class QuantumForgeKanbanBoard {
    constructor(storageKey = 'quantum_forge_kanban_board_v1') {
        this.storageKey = storageKey;
        this.columns = ['backlog', 'in-progress', 'review', 'done'];
        this.tasks = [];
        this.sequence = 0;
    }

    addTask(title, priority = 'Medium', column = 'backlog') {
        const cleanTitle = String(title || '').trim();
        if (!cleanTitle) {
            throw new Error('Task title is required.');
        }
        const targetCol = this.columns.includes(column) ? column : 'backlog';
        const task = {
            id: `qf-task-${++this.sequence}`,
            title: cleanTitle,
            priority: String(priority || 'Medium'),
            column: targetCol,
            createdAt: new Date().toISOString(),
        };
        this.tasks.push(task);
        this.saveBoardState();
        return task;
    }

    moveTask(taskId, targetColumn) {
        if (!this.columns.includes(targetColumn)) {
            throw new Error(`Invalid target column "${targetColumn}".`);
        }
        const task = this.tasks.find((item) => item.id === taskId);
        if (!task) return null;
        task.column = targetColumn;
        this.saveBoardState();
        return task;
    }

    getTasksByColumn(column) {
        return this.tasks.filter((task) => task.column === column);
    }

    saveBoardState() {
        const payload = JSON.stringify({
            sequence: this.sequence,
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
            if (Array.isArray(parsed.tasks)) {
                this.tasks = parsed.tasks;
                this.sequence = Number(parsed.sequence) || this.tasks.length;
                return true;
            }
        } catch {
            return false;
        }
        return false;
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const boardEl = document.getElementById('kanban-board');
        const openModalBtn = document.getElementById('open-task-modal-btn');
        const closeModalBtn = document.getElementById('close-task-modal-btn');
        const modalEl = document.getElementById('task-modal');
        const taskFormEl = document.getElementById('new-task-form');
        const titleInputEl = document.getElementById('task-title-input');
        const prioritySelectEl = document.getElementById('task-priority-input');

        if (!boardEl) return;

        const board = new QuantumForgeKanbanBoard();
        if (!board.loadBoardState() || board.tasks.length === 0) {
            board.addTask('Calibrate Dilution Refrigerator Stage 2', 'Critical', 'backlog');
            board.addTask('Synthesize Surface Code Decoder', 'High', 'in-progress');
            board.addTask('Verify Bell-State Fidelity Telemetry', 'Medium', 'review');
            board.addTask('Archive Cryo Sensor Logs', 'Low', 'done');
        }

        let draggedTaskId = null;

        function render() {
            board.columns.forEach((col) => {
                const laneEl = boardEl.querySelector(`[data-column="${col}"]`);
                const listEl = laneEl?.querySelector('.lane-cards');
                const countEl = laneEl?.querySelector('.lane-count');
                if (!laneEl || !listEl) return;

                const items = board.getTasksByColumn(col);
                if (countEl) countEl.textContent = String(items.length);

                listEl.innerHTML = items
                    .map(
                        (task) => `
            <article class="task-card" draggable="true" data-task-id="${escapeHtml(task.id)}">
              <div class="task-card__top">
                <span class="priority-tag priority-tag--${task.priority.toLowerCase()}">${escapeHtml(task.priority)}</span>
                <span class="task-id">${escapeHtml(task.id)}</span>
              </div>
              <p class="task-title">${escapeHtml(task.title)}</p>
            </article>`
                    )
                    .join('');
            });
        }

        boardEl.addEventListener('dragstart', (event) => {
            const card = event.target.closest('.task-card');
            if (!card) return;
            draggedTaskId = card.dataset.taskId;
            card.classList.add('is-dragging');
            event.dataTransfer?.setData('text/plain', draggedTaskId);
        });

        boardEl.addEventListener('dragend', (event) => {
            const card = event.target.closest('.task-card');
            card?.classList.remove('is-dragging');
            boardEl.querySelectorAll('.kanban-lane').forEach((lane) => lane.classList.remove('is-drag-over'));
        });

        boardEl.addEventListener('dragover', (event) => {
            const lane = event.target.closest('.kanban-lane');
            if (!lane) return;
            event.preventDefault();
            lane.classList.add('is-drag-over');
        });

        boardEl.addEventListener('dragleave', (event) => {
            const lane = event.target.closest('.kanban-lane');
            if (!lane) return;
            if (!lane.contains(event.relatedTarget)) {
                lane.classList.remove('is-drag-over');
            }
        });

        boardEl.addEventListener('drop', (event) => {
            const lane = event.target.closest('.kanban-lane');
            if (!lane) return;
            event.preventDefault();
            lane.classList.remove('is-drag-over');
            const taskId = event.dataTransfer?.getData('text/plain') || draggedTaskId;
            const targetColumn = lane.dataset.column;
            if (taskId && targetColumn) {
                board.moveTask(taskId, targetColumn);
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

        taskFormEl?.addEventListener('submit', (event) => {
            event.preventDefault();
            const title = titleInputEl?.value.trim();
            const priority = prioritySelectEl?.value || 'Medium';
            if (!title) return;

            board.addTask(title, priority, 'backlog');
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