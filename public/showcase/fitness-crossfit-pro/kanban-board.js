const STORAGE_KEY = 'fitness-crossfit-pro-kanban-v1';

const COLUMNS = [
  { id: 'backlog', label: 'Warmup / Backlog' },
  { id: 'in-progress', label: 'In Progress' },
  { id: 'testing', label: 'Form Check' },
  { id: 'done', label: 'Completed' }
];

const DEFAULT_TASKS = [
  { id: 'wod-101', title: '5x5 Back Squat @ 80% 1RM', priority: 'high', column: 'backlog' },
  { id: 'wod-102', title: 'Mobility: Hip & Ankle Flow (12m)', priority: 'low', column: 'backlog' },
  { id: 'wod-103', title: 'AMRAP 20: 10 Pull-ups, 15 Push-ups, 20 Air Squats', priority: 'high', column: 'in-progress' },
  { id: 'wod-104', title: 'Review Snatch Video Telemetry', priority: 'medium', column: 'testing' },
  { id: 'wod-105', title: '2K Row Threshold Calibration', priority: 'medium', column: 'done' }
];

export class FitnessCrossfitProKanbanBoard {
  constructor(options = {}) {
    this.storageKey = options.storageKey || STORAGE_KEY;
    this.validColumns = COLUMNS.map((c) => c.id);
    this.tasks = this.loadBoardState(options.initialTasks);
  }

  loadBoardState(fallbackTasks = DEFAULT_TASKS) {
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(this.storageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            return parsed;
          }
        }
      } catch {
        return fallbackTasks.map((t) => ({ ...t }));
      }
    }
    return fallbackTasks.map((t) => ({ ...t }));
  }

  saveBoardState() {
    const serialized = JSON.stringify(this.tasks);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(this.storageKey, serialized);
    }
    return serialized;
  }

  addTask(title, priority = 'medium', column = 'backlog') {
    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    if (!cleanTitle) {
      throw new Error('Task title is required.');
    }

    const allowedPriorities = ['high', 'medium', 'low'];
    const normalizedPriority = allowedPriorities.includes(String(priority).toLowerCase())
      ? String(priority).toLowerCase()
      : 'medium';

    const targetColumn = this.validColumns.includes(column) ? column : 'backlog';
    const task = {
      id: `wod-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      title: cleanTitle,
      priority: normalizedPriority,
      column: targetColumn
    };

    this.tasks.push(task);
    this.saveBoardState();
    return task;
  }

  moveTask(taskId, targetColumn) {
    if (!this.validColumns.includes(targetColumn)) {
      throw new Error(`Invalid target column "${targetColumn}".`);
    }

    const task = this.tasks.find((item) => item.id === taskId);
    if (!task) {
      throw new Error(`Task "${taskId}" not found.`);
    }

    task.column = targetColumn;
    this.saveBoardState();
    return task;
  }

  deleteTask(taskId) {
    const next = this.tasks.filter((item) => item.id !== taskId);
    if (next.length === this.tasks.length) {
      return false;
    }
    this.tasks = next;
    this.saveBoardState();
    return true;
  }

  getTasksByColumn(columnId) {
    return this.tasks.filter((item) => item.column === columnId);
  }
}

if (typeof document !== 'undefined') {
  const board = new FitnessCrossfitProKanbanBoard();

  const lanesRoot = document.getElementById('kanban-lanes');
  const openModalBtn = document.getElementById('open-modal-btn');
  const closeModalBtn = document.getElementById('close-modal-btn');
  const cancelModalBtn = document.getElementById('cancel-modal-btn');
  const taskModal = document.getElementById('task-modal');
  const taskForm = document.getElementById('task-form');
  const titleInput = document.getElementById('task-title-input');
  const prioritySelect = document.getElementById('task-priority-select');
  const columnSelect = document.getElementById('task-column-select');
  const totalCountEl = document.getElementById('total-task-count');

  let draggedTaskId = null;

  const openModal = () => {
    taskModal.hidden = false;
    titleInput.value = '';
    titleInput.focus();
  };

  const closeModal = () => {
    taskModal.hidden = true;
  };

  const renderBoard = () => {
    lanesRoot.innerHTML = '';
    totalCountEl.textContent = `${board.tasks.length} tasks`;

    COLUMNS.forEach((col) => {
      const colTasks = board.getTasksByColumn(col.id);

      const lane = document.createElement('section');
      lane.className = 'kanban-lane';
      lane.dataset.column = col.id;
      lane.setAttribute('aria-label', col.label);

      const head = document.createElement('header');
      head.className = 'lane-header';

      const name = document.createElement('h2');
      name.textContent = col.label;

      const badge = document.createElement('span');
      badge.className = 'lane-count';
      badge.textContent = String(colTasks.length);

      head.append(name, badge);

      const list = document.createElement('div');
      list.className = 'lane-body';

      lane.addEventListener('dragover', (event) => {
        event.preventDefault();
        lane.classList.add('is-drag-over');
      });

      lane.addEventListener('dragleave', (event) => {
        if (!lane.contains(event.relatedTarget)) {
          lane.classList.remove('is-drag-over');
        }
      });

      lane.addEventListener('drop', (event) => {
        event.preventDefault();
        lane.classList.remove('is-drag-over');
        const taskId = event.dataTransfer.getData('text/plain') || draggedTaskId;
        if (!taskId) return;
        try {
          board.moveTask(taskId, col.id);
          renderBoard();
        } catch {
          draggedTaskId = null;
        }
      });

      colTasks.forEach((task) => {
        const card = document.createElement('article');
        card.className = 'task-card';
        card.draggable = true;
        card.dataset.taskId = task.id;

        card.addEventListener('dragstart', (event) => {
          draggedTaskId = task.id;
          event.dataTransfer.setData('text/plain', task.id);
          card.classList.add('is-dragging');
        });

        card.addEventListener('dragend', () => {
          draggedTaskId = null;
          card.classList.remove('is-dragging');
          document.querySelectorAll('.kanban-lane').forEach((el) => el.classList.remove('is-drag-over'));
        });

        const topRow = document.createElement('div');
        topRow.className = 'task-top';

        const priority = document.createElement('span');
        priority.className = `priority-tag priority-${task.priority}`;
        priority.textContent = task.priority;

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'task-delete-btn';
        removeBtn.textContent = '×';
        removeBtn.setAttribute('aria-label', `Delete ${task.title}`);
        removeBtn.addEventListener('click', () => {
          board.deleteTask(task.id);
          renderBoard();
        });

        topRow.append(priority, removeBtn);

        const title = document.createElement('p');
        title.className = 'task-title';
        title.textContent = task.title;

        const meta = document.createElement('span');
        meta.className = 'task-id';
        meta.textContent = task.id;

        card.append(topRow, title, meta);
        list.appendChild(card);
      });

      if (!colTasks.length) {
        const empty = document.createElement('div');
        empty.className = 'lane-empty';
        empty.textContent = 'Drop a workout card here';
        list.appendChild(empty);
      }

      lane.append(head, list);
      lanesRoot.appendChild(lane);
    });
  };

  openModalBtn.addEventListener('click', openModal);
  closeModalBtn.addEventListener('click', closeModal);
  cancelModalBtn.addEventListener('click', closeModal);
  taskModal.addEventListener('click', (event) => {
    if (event.target === taskModal) {
      closeModal();
    }
  });

  taskForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const title = titleInput.value.trim();
    if (!title) return;
    board.addTask(title, prioritySelect.value, columnSelect.value);
    closeModal();
    renderBoard();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !taskModal.hidden) {
      closeModal();
    }
  });

  renderBoard();
}