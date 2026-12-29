:root {
    --bg: #0f0e0c;
    --surface: #171512;
    --surface - elevated: #201d18;
    --border: #332e25;
    --text: #fafaf9;
    --muted: #d6d3d1;
    --gold: #eab308;
    --gold - bright: #facc15;
    --emerald: #22c55e;
    --sky: #38bdf8;
    --rose: #f43f5e;
    --amber: #f59e0b;
    --radius: 12px;
    --mono: ui - monospace, SFMono - Regular, Menlo, Monaco, Consolas, monospace;
    --sans: system - ui, -apple - system, BlinkMacSystemFont, "Segoe UI", sans - serif;
}

* {
    box- sizing: border - box;
}

body {
    margin: 0;
    min - height: 100vh;
    background: radial - gradient(circle at top left, #241f14 0 %, var(--bg) 52 %);
    color: var(--text);
    font - family: var(--sans);
    line - height: 1.5;
}

.tpc - app {
    max - width: 1280px;
    margin: 0 auto;
    padding: 24px 20px 48px;
}

.tpc - header {
    display: flex;
    flex - wrap: wrap;
    justify - content: space - between;
    align - items: flex - end;
    gap: 16px;
    padding - bottom: 18px;
    margin - bottom: 20px;
    border - bottom: 1px solid var(--border);
}

.domain - tag {
    display: inline - block;
    font - size: 0.72rem;
    font - weight: 700;
    letter - spacing: 0.08em;
    text - transform: uppercase;
    color: var(--gold - bright);
    background: rgba(234, 179, 8, 0.14);
    border: 1px solid rgba(234, 179, 8, 0.4);
    border - radius: 999px;
    padding: 3px 10px;
    margin - bottom: 8px;
}

.tpc - header h1 {
    margin: 0 0 6px;
    font - size: 1.75rem;
    letter - spacing: -0.02em;
}

.tpc - header p {
    margin: 0;
    max - width: 620px;
    color: var(--muted);
    font - size: 0.94rem;
}

.phase - flow {
    display: flex;
    align - items: center;
    gap: 8px;
    flex - wrap: wrap;
}

.phase - step {
    font - family: var(--mono);
    font - size: 0.75rem;
    font - weight: 600;
    padding: 6px 10px;
    border - radius: 8px;
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--muted);
}

.phase - step.is - active {
    background: rgba(234, 179, 8, 0.18);
    border - color: var(--gold - bright);
    color: var(--gold - bright);
}

.phase - arrow {
    color: var(--gold);
    font - weight: 700;
}

.control - panel {
    display: grid;
    grid - template - columns: minmax(0, 1.35fr) minmax(0, 1fr);
    gap: 16px;
    margin - bottom: 16px;
}

.payload - card,
.actions - card,
.wal - panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border - radius: var(--radius);
    padding: 16px;
}

.payload - card h2,
.actions - card h2,
.wal - header h2 {
    margin: 0 0 12px;
    font - size: 0.96rem;
}

.field - group {
    display: flex;
    flex - direction: column;
    gap: 4px;
    margin - bottom: 10px;
}

.field - group: last - child {
    margin - bottom: 0;
}

.field - group label {
    font - size: 0.78rem;
    color: var(--muted);
}

.field - group input,
.field - group textarea {
    width: 100 %;
    padding: 8px 10px;
    background: var(--bg);
    color: var(--text);
    border: 1px solid var(--border);
    border - radius: 8px;
    font - family: var(--mono);
    font - size: 0.82rem;
    resize: vertical;
}

.field - group input: focus - visible,
.field - group textarea: focus - visible,
.btn: focus - visible,
.vote - btn: focus - visible {
    outline: 2px solid var(--gold - bright);
    outline - offset: 2px;
}

.action - grid {
    display: grid;
    grid - template - columns: 1fr 1fr;
    gap: 10px;
    margin - bottom: 10px;
}

.btn {
    width: 100 %;
    padding: 9px 12px;
    border - radius: 8px;
    border: 1px solid transparent;
    font - size: 0.85rem;
    font - weight: 700;
    cursor: pointer;
    transition: transform 0.12s ease, opacity 0.15s ease;
}

.btn: hover: not(: disabled) {
    transform: translateY(-1px);
}

.btn:disabled {
    opacity: 0.4;
    cursor: not - allowed;
}

.btn - gold {
    background: var(--gold);
    color: #141108;
}

.btn - secondary {
    background: var(--surface - elevated);
    color: var(--text);
    border - color: rgba(234, 179, 8, 0.45);
}

.btn - emerald {
    background: rgba(34, 197, 94, 0.2);
    color: #86efac;
    border - color: rgba(34, 197, 94, 0.55);
}

.btn - danger {
    background: rgba(244, 63, 94, 0.18);
    color: #fda4af;
    border - color: rgba(244, 63, 94, 0.5);
}

.btn - recover {
    background: rgba(56, 189, 248, 0.18);
    color: #bae6fd;
    border - color: rgba(56, 189, 248, 0.55);
}

.status - banner {
    margin - bottom: 16px;
    padding: 10px 14px;
    border - radius: 10px;
    font - family: var(--mono);
    font - size: 0.82rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border - left: 4px solid var(--gold);
    color: #fef3c7;
}

.status - banner[data - tone="success"] {
    border - left - color: var(--emerald);
    color: #dcfce7;
}

.status - banner[data - tone="warn"] {
    border - left - color: var(--amber);
    color: #fef3c7;
}

.status - banner[data - tone="danger"] {
    border - left - color: var(--rose);
    color: #ffe4e6;
}

.topology - grid {
    display: grid;
    grid - template - columns: minmax(0, 1.45fr) minmax(320px, 1fr);
    gap: 16px;
    align - items: start;
}

.state - card {
    padding: 16px;
    border - radius: var(--radius);
    background: var(--surface - elevated);
    border: 1.5px solid var(--border);
    transition: border - color 0.2s ease, box - shadow 0.2s ease;
}

.state - card[data - state="INIT"] {
    border - color: #78716c;
}

.state - card[data - state="PREPARED"] {
    border - color: var(--gold);
    box - shadow: 0 0 0 1px rgba(234, 179, 8, 0.2), 0 8px 24px rgba(234, 179, 8, 0.08);
}

.state - card[data - state="COMMITTED"] {
    border - color: var(--emerald);
    box - shadow: 0 0 0 1px rgba(34, 197, 94, 0.2), 0 8px 24px rgba(34, 197, 94, 0.08);
}

.state - card[data - state="ABORTED"] {
    border - color: var(--rose);
    box - shadow: 0 0 0 1px rgba(244, 63, 94, 0.2), 0 8px 24px rgba(244, 63, 94, 0.08);
}

.coordinator - card.is - crashed {
    border - color: var(--rose);
    background: linear - gradient(135deg, rgba(244, 63, 94, 0.16), var(--surface - elevated));
}

.card - top {
    display: flex;
    justify - content: space - between;
    align - items: flex - start;
    gap: 10px;
}

.card - role {
    font - size: 0.7rem;
    text - transform: uppercase;
    letter - spacing: 0.07em;
    color: var(--gold - bright);
}

.state - card h2,
.state - card h3 {
    margin: 2px 0 0;
    font - size: 1.05rem;
}

.shard - id {
    font - family: var(--mono);
    font - size: 0.72rem;
    color: var(--muted);
}

.tx - meta {
    margin: 10px 0 0;
    font - family: var(--mono);
    font - size: 0.8rem;
    color: var(--muted);
}

.state - badge {
    font - family: var(--mono);
    font - size: 0.72rem;
    font - weight: 800;
    padding: 4px 8px;
    border - radius: 999px;
    background: rgba(120, 113, 108, 0.25);
    color: var(--text);
}

.state - card[data - state="PREPARED"] .state - badge {
    background: rgba(234, 179, 8, 0.2);
    color: var(--gold - bright);
}

.state - card[data - state="COMMITTED"] .state - badge {
    background: rgba(34, 197, 94, 0.2);
    color: #86efac;
}

.state - card[data - state="ABORTED"] .state - badge {
    background: rgba(244, 63, 94, 0.2);
    color: #fda4af;
}

.transition - connector {
    display: flex;
    align - items: center;
    gap: 10px;
    margin: 14px 0;
    color: var(--gold);
    font - family: var(--mono);
    font - size: 0.72rem;
    font - weight: 700;
}

.connector - line {
    flex: 1;
    height: 1px;
    background: linear - gradient(90deg, transparent, rgba(234, 179, 8, 0.5), transparent);
}

.connector - arrow {
    padding: 3px 10px;
    border - radius: 999px;
    border: 1px solid rgba(234, 179, 8, 0.35);
    background: rgba(234, 179, 8, 0.1);
}

.participant - grid {
    display: grid;
    grid - template - columns: repeat(auto - fit, minmax(210px, 1fr));
    gap: 12px;
}

.vote - toggles {
    display: grid;
    grid - template - columns: repeat(3, 1fr);
    gap: 6px;
    margin - top: 12px;
}

.vote - btn {
    padding: 6px 4px;
    border - radius: 6px;
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--muted);
    font - family: var(--mono);
    font - size: 0.68rem;
    font - weight: 700;
    cursor: pointer;
}

.vote - btn.is - selected[data - vote - type="READY"] {
    background: rgba(34, 197, 94, 0.2);
    border - color: var(--emerald);
    color: #86efac;
}

.vote - btn.is - selected[data - vote - type="ABORT"] {
    background: rgba(244, 63, 94, 0.2);
    border - color: var(--rose);
    color: #fda4af;
}

.vote - btn.is - selected[data - vote - type="TIMEOUT"] {
    background: rgba(245, 158, 11, 0.2);
    border - color: var(--amber);
    color: #fde68a;
}

.wal - header {
    display: flex;
    justify - content: space - between;
    align - items: baseline;
    margin - bottom: 12px;
}

.wal - header h2 {
    margin: 0;
}

.wal - hint {
    font - size: 0.74rem;
    color: var(--muted);
}

.wal - timeline {
    display: flex;
    flex - direction: column;
    gap: 10px;
    max - height: 460px;
    overflow - y: auto;
}

.wal - empty {
    padding: 12px;
    border - radius: 8px;
    border: 1px dashed var(--border);
    font - size: 0.82rem;
    color: var(--muted);
}

.wal - entry {
    display: grid;
    grid - template - columns: 64px 1fr;
    gap: 10px;
    padding: 10px;
    border - radius: 8px;
    background: var(--surface - elevated);
    border: 1px solid var(--border);
    border - left: 3px solid var(--gold);
}

.wal - entry[data - phase="CRASH"] {
    border - left - color: var(--rose);
}

.wal - entry[data - phase="RECOVERY"] {
    border - left - color: var(--sky);
}

.wal - entry[data - phase="COMPLETE"] {
    border - left - color: var(--emerald);
}

.wal - lsn {
    font - family: var(--mono);
    font - size: 0.72rem;
    font - weight: 700;
    color: var(--gold - bright);
}

.wal - head {
    display: flex;
    align - items: center;
    gap: 8px;
    flex - wrap: wrap;
    margin - bottom: 3px;
}

.wal - phase {
    font - family: var(--mono);
    font - size: 0.72rem;
    font - weight: 800;
}

.wal - decision {
    font - family: var(--mono);
    font - size: 0.68rem;
    padding: 1px 6px;
    border - radius: 999px;
    background: rgba(234, 179, 8, 0.16);
    color: var(--gold - bright);
}

.wal - time {
    margin - left: auto;
    font - family: var(--mono);
    font - size: 0.68rem;
    color: var(--muted);
}

.wal - detail {
    font - size: 0.78rem;
    color: var(--muted);
}

@media(max - width: 960px) {
  .control - panel,
  .topology - grid {
        grid - template - columns: 1fr;
    }
}