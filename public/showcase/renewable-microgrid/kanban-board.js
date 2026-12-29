const STORAGE_KEY = 'renewable_microgrid_kanban_v1';
const VALID_COLUMNS = ['backlog', 'in-progress', 'testing', 'done'];
const VALID_PRIORITIES = ['high', 'medium', 'low'];

const DEFAULT_TASKS = [
  { id: 'mg-101', title: 'Inspect solar inverter MPPT curve', priority: 'high', column: 'backlog' },
  { id: 'mg-102', title: 'Balance LiFePO4 battery rack #3', priority: 'medium', column: 'in-progress' },
  { id: 'mg-103', title: 'Run islanding transfer switch drill', priority: 'high', column: 'testing' },
  { id: 'mg-104', title: 'Publish daily kWh curtailment log', priority: 'low', column: 'done' },
];

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&')
    .replaceAll('<', '<')
    .replaceAll('>', '>')
    .replaceAll('"', '"')
    .replaceAll("'", ''');
}

export class RenewableMicrogridKanbanBoard {
  constructor(initialTasks = DEFAULT_TASKS) {
    this.columns = VALID_COLUMNS;
    this.tasks = this.loadBoardState() || initialTasks.map((t) => ({ ...t }));
  }

  loadBoardState() {
    if (typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  saveBoardState() {
    const serialized = JSON.stringify(this.tasks);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, serialized);
      } catch {
        return serialized;
      }
    }
    return serialized;
  }

  addTask(title, priority = 'medium', column = 'backlog') {
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) throw new Error('Task title cannot be empty.');

    const normalizedPriority = VALID_PRIORITIES.includes(String(priority).toLowerCase())
      ? String(priority).toLowerCase()
      : 'medium';
    const normalizedColumn = VALID_COLUMNS.includes(column) ? column : 'backlog';

    const task = {
      id: `mg-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      title: cleanTitle,
      priority: normalizedPriority,
      column: normalizedColumn,
    };

    this.tasks.push(task);
    this.saveBoardState();
    return task;
  }

  moveTask(taskId, targetColumn) {
    if (!VALID_COLUMNS.includes(targetColumn)) {
      throw new Error(`Invalid target column "${targetColumn}".`);
    }
    const task = this.tasks.find((t) => t.id === taskId);
    if (!task) return null;
    task.column = targetColumn;
    this.saveBoardState();
    return task;
  }

  getTasksByColumn(column) {
    return this.tasks.filter((t) => t.column === column);
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const boardEl = document.getElementById('kanban-board');
    const openModalBtn = document.getElementById('open-task-modal-btn');
    const closeModalBtn = document.getElementById('close-task-modal-btn');
    const cancelModalBtn = document.getElementById('cancel-task-modal-btn');
    const modalEl = document.getElementById('task-modal');
    const formEl = document.getElementById('new-task-form');
    const titleInput = document.getElementById('task-title-input');
    const prioritySelect = document.getElementById('task-priority-select');
    const columnSelect = document.getElementById('task-column-select');
    const totalCountEl = document.getElementById('total-tasks-badge');

    if (!boardEl || !modalEl || !formEl) return;

    const board = new RenewableMicrogridKanbanBoard();
    let draggedTaskId = null;

    function toggleModal(show) {
      modalEl.classList.toggle('is-open', show);
      if (show) titleInput?.focus();
    }

    function render() {
      if (totalCountEl) {
        totalCountEl.textContent = `${board.tasks.length} Active Tasks`;
      }

      board.columns.forEach((colKey) => {
        const laneBody = boardEl.querySelector(`[data-column-body="${colKey}"]`);
        const laneCount = boardEl.querySelector(`[data-column-count="${colKey}"]`);
        if (!laneBody) return;

        const items = board.getTasksByColumn(colKey);
        if (laneCount) laneCount.textContent = String(items.length);

        laneBody.innerHTML = items
          .map(
            (task) => `
            <article class="task-card" draggable="true" data-task-id="${escapeHtml(task.id)}">
              <div class="task-card-top">
                <span class="priority-tag is-${escapeHtml(task.priority)}">${escapeHtml(task.priority)}</span>
                <span class="task-id">${escapeHtml(task.id.slice(0, 8))}</span>
              </div>
              <p class="task-title">${escapeHtml(task.title)}</p>
            </article>`
          )
          .join('');
      });

      boardEl.querySelectorAll('.task-card').forEach((card) => {
        card.addEventListener('dragstart', () => {
          draggedTaskId = card.dataset.taskId;
          card.classList.add('is-dragging');
        });
        card.addEventListener('dragend', () => {
          card.classList.remove('is-dragging');
          draggedTaskId = null;
          boardEl.querySelectorAll('.kanban-column').forEach((col) => col.classList.remove('is-drag-over'));
        });
      });
    }

    boardEl.querySelectorAll('.kanban-column').forEach((columnEl) => {
      const colKey = columnEl.dataset.column;
      columnEl.addEventListener('dragover', (e) => {
        e.preventDefault();
        columnEl.classList.add('is-drag-over');
      });
      columnEl.addEventListener('dragleave', () => {
        columnEl.classList.remove('is-drag-over');
      });
      columnEl.addEventListener('drop', (e) => {
        e.preventDefault();
        columnEl.classList.remove('is-drag-over');
        if (!draggedTaskId || !colKey) return;
        board.moveTask(draggedTaskId, colKey);
        render();
      });
    });

    openModalBtn?.addEventListener('click', () => toggleModal(true));
    closeModalBtn?.addEventListener('click', () => toggleModal(false));
    cancelModalBtn?.addEventListener('click', () => toggleModal(false));

    formEl.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = titleInput?.value.trim();
      if (!title) return;
      board.addTask(title, prioritySelect?.value || 'medium', columnSelect?.value || 'backlog');
      formEl.reset();
      toggleModal(false);
      render();
    });

    render();
  });
}