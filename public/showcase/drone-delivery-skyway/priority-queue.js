const PRIORITY_RANK = {
    urgent: 1,
    high: 2,
    normal: 3,
    low: 4,
};

const PRIORITY_LABEL = {
    1: 'Urgent',
    2: 'High',
    3: 'Normal',
    4: 'Low',
};

function normalizePriority(priority) {
    if (typeof priority === 'number' && Number.isFinite(priority)) {
        return Math.min(4, Math.max(1, Math.round(priority)));
    }
    const key = String(priority || 'normal').trim().toLowerCase();
    return PRIORITY_RANK[key] ?? 3;
}

function escapeHtml(value) {
    return String(value)
        .replaceAll('&', '&')
        .replaceAll('<', '<')
        .replaceAll('>', '>')
        .replaceAll('"', '"')
        .replaceAll("'", ''');
}

export class DroneDeliverySkywayPriorityQueue {
    constructor(maxCapacity = 24) {
        this.maxCapacity = maxCapacity;
        this.heap = [];
        this.sequence = 0;
        this.timerId = null;
    }

    get size() {
        return this.heap.length;
    }

    isEmpty() {
        return this.heap.length === 0;
    }

    compare(a, b) {
        if (a.rank !== b.rank) return a.rank - b.rank;
        return a.seq - b.seq;
    }

    enqueue(item, priority = 'Normal') {
        const rank = normalizePriority(priority);
        const entry = {
            id: `flight-${++this.sequence}`,
            item,
            priority: PRIORITY_LABEL[rank],
            rank,
            seq: this.sequence,
            enqueuedAt: Date.now(),
        };

        this.heap.push(entry);
        this.bubbleUp(this.heap.length - 1);
        return entry;
    }

    dequeue() {
        if (this.heap.length === 0) return null;
        const top = this.heap[0];
        const last = this.heap.pop();
        if (this.heap.length > 0) {
            this.heap[0] = last;
            this.sinkDown(0);
        }
        return top;
    }

    peek() {
        return this.heap.length > 0 ? this.heap[0] : null;
    }

    toSortedArray() {
        return [...this.heap].sort((a, b) => this.compare(a, b));
    }

    bubbleUp(index) {
        let idx = index;
        while (idx > 0) {
            const parentIdx = Math.floor((idx - 1) / 2);
            if (this.compare(this.heap[idx], this.heap[parentIdx]) >= 0) break;
            [this.heap[idx], this.heap[parentIdx]] = [this.heap[parentIdx], this.heap[idx]];
            idx = parentIdx;
        }
    }

    sinkDown(index) {
        let idx = index;
        const length = this.heap.length;
        while (true) {
            const left = 2 * idx + 1;
            const right = 2 * idx + 2;
            let smallest = idx;

            if (left < length && this.compare(this.heap[left], this.heap[smallest]) < 0) {
                smallest = left;
            }
            if (right < length && this.compare(this.heap[right], this.heap[smallest]) < 0) {
                smallest = right;
            }
            if (smallest === idx) break;
            [this.heap[idx], this.heap[smallest]] = [this.heap[smallest], this.heap[idx]];
            idx = smallest;
        }
    }

    stopDispatcher() {
        if (this.timerId !== null) {
            clearInterval(this.timerId);
            this.timerId = null;
        }
    }

    startDispatcher(rateLimitMs = 1000, handler = () => { }) {
        this.stopDispatcher();
        const intervalMs = Math.max(20, Number(rateLimitMs) || 1000);

        this.timerId = setInterval(() => {
            const next = this.dequeue();
            if (next) {
                handler(next);
            }
        }, intervalMs);

        return () => this.stopDispatcher();
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const formEl = document.getElementById('enqueue-form');
        const payloadInputEl = document.getElementById('task-payload');
        const prioritySelectEl = document.getElementById('task-priority');
        const rateSliderEl = document.getElementById('dispatch-rate');
        const rateValueEl = document.getElementById('rate-value');
        const depthCountEl = document.getElementById('queue-depth-count');
        const depthFillEl = document.getElementById('queue-depth-fill');
        const nextUpEl = document.getElementById('next-up-badge');
        const pendingListEl = document.getElementById('pending-queue-list');
        const processedFeedEl = document.getElementById('processed-feed');
        const toggleBtnEl = document.getElementById('toggle-dispatcher-btn');

        if (!formEl || !pendingListEl || !processedFeedEl) return;

        const queue = new DroneDeliverySkywayPriorityQueue(20);
        let dispatcherRunning = true;

        const seedTasks = [
            { item: 'MED-EVAC: Insulin Cold-Chain -> Sector 7', priority: 'Urgent' },
            { item: 'EXPRESS: Pharmacy Parcel #482 -> Hub B', priority: 'High' },
            { item: 'RETAIL: Electronics Box #910 -> Zone 3', priority: 'Normal' },
            { item: 'FLEET: Battery Swap Ferry -> Pad 02', priority: 'Low' },
        ];
        seedTasks.forEach((task) => queue.enqueue(task.item, task.priority));

        function renderQueue() {
            const depth = queue.size;
            const pct = Math.min(100, Math.round((depth / queue.maxCapacity) * 100));
            if (depthCountEl) depthCountEl.textContent = `${depth} / ${queue.maxCapacity}`;
            if (depthFillEl) {
                depthFillEl.style.width = `${pct}%`;
                depthFillEl.dataset.load = pct >= 75 ? 'high' : pct >= 40 ? 'medium' : 'low';
            }

            const top = queue.peek();
            if (nextUpEl) {
                nextUpEl.textContent = top ? `${top.priority}: ${top.item}` : 'Skyway Idle';
            }

            const sorted = queue.toSortedArray();
            if (sorted.length === 0) {
                pendingListEl.innerHTML = '<li class="empty-state">No drone dispatches waiting in skyway queue.</li>';
                return;
            }

            pendingListEl.innerHTML = sorted
                .map(
                    (entry) => `
          <li class="queue-item">
            <span class="priority-badge priority-badge--${entry.priority.toLowerCase()}">${entry.priority}</span>
            <span class="queue-item__payload">${escapeHtml(entry.item)}</span>
            <span class="queue-item__seq">#${entry.seq}</span>
          </li>`
                )
                .join('');
        }

        function appendProcessedCard(entry) {
            const card = document.createElement('li');
            card.className = 'feed-card feed-card--enter';
            const timeStr = new Date().toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
            });

            card.innerHTML = `
        <div class="feed-card__top">
          <span class="priority-badge priority-badge--${entry.priority.toLowerCase()}">${entry.priority}</span>
          <time>${timeStr}</time>
        </div>
        <p class="feed-card__payload">${escapeHtml(entry.item)}</p>
      `;

            processedFeedEl.prepend(card);
            while (processedFeedEl.children.length > 10) {
                processedFeedEl.removeChild(processedFeedEl.lastChild);
            }
            renderQueue();
        }

        function syncDispatcher() {
            const rate = Number(rateSliderEl?.value || 1200);
            if (rateValueEl) rateValueEl.textContent = `${rate} ms`;
            if (dispatcherRunning) {
                queue.startDispatcher(rate, appendProcessedCard);
            } else {
                queue.stopDispatcher();
            }
            if (toggleBtnEl) {
                toggleBtnEl.textContent = dispatcherRunning ? 'Pause Dispatcher' : 'Resume Dispatcher';
            }
        }

        formEl.addEventListener('submit', (event) => {
            event.preventDefault();
            const payload = payloadInputEl?.value.trim();
            const priority = prioritySelectEl?.value || 'Normal';
            if (!payload) return;

            queue.enqueue(payload, priority);
            if (payloadInputEl) payloadInputEl.value = '';
            renderQueue();
        });

        rateSliderEl?.addEventListener('input', syncDispatcher);

        toggleBtnEl?.addEventListener('click', () => {
            dispatcherRunning = !dispatcherRunning;
            syncDispatcher();
        });

        renderQueue();
        syncDispatcher();
    });
}