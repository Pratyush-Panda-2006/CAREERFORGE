export const TYPES = ['text', 'code', 'link', 'account'];

export class StreamingCinemaHubClipboardVault {
  constructor(limit = 25) {
    this.limit = limit;
    this.items = [];
    this.nextId = 1;
  }

  detectType(text) {
    const value = text.trim();
    if (/^[A-Z]{2}\d{2}(\s?[A-Z0-9]{2,4}){3,8}$/.test(value)) return 'account';
    if (/^https?:\/\/\S+$/i.test(value)) return 'link';
    if (/[{};]\s*$|^\s*(const|let|function|import|SELECT)\b/m.test(value)) return 'code';
    return 'text';
  }

  // Newest first. Copying the same text again moves it to the top.
  pushItem(text, type) {
    const value = String(text);
    if (!value.trim()) return null;
    const item = { id: this.nextId, text: value, type: TYPES.includes(type) ? type : this.detectType(value) };
    this.nextId += 1;
    this.items = [item, ...this.items.filter((old) => old.text !== value)].slice(0, this.limit);
    return item;
  }

  filterItems(query = '', type = 'all') {
    const needle = String(query).trim().toLowerCase();
    return this.items.filter((item) => (type === 'all' || item.type === type) && item.text.toLowerCase().includes(needle));
  }

  async copyToClipboard(id, clipboard = globalThis.navigator?.clipboard) {
    const item = this.items.find((entry) => entry.id === id);
    if (!item || !clipboard) return false;
    try {
      await clipboard.writeText(item.text);
      return true;
    } catch {
      return false;
    }
  }

  clear() {
    this.items = [];
  }
}

if (typeof document !== 'undefined') {
  const vault = new StreamingCinemaHubClipboardVault();
  const $ = (id) => document.getElementById(id);
  let activeType = 'all';

  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  };

  const render = () => {
    const searchEl = $('search');
    const items = vault.filterItems(searchEl ? searchEl.value : '', activeType);
    if ($('count')) $('count').textContent = vault.items.length;
    const historyList = $('history');
    if (!historyList) return;
    historyList.replaceChildren(...items.map((item) => {
      const card = element('li', '', item.type);
      const button = element('button', 'Copy');
      button.type = 'button';
      button.addEventListener('click', async () => {
        const copied = await vault.copyToClipboard(item.id);
        if ($('status')) $('status').textContent = copied ? 'Copied to the clipboard.' : 'The browser blocked clipboard access.';
      });
      card.append(element('span', item.type), element('pre', item.text), button);
      return card;
    }));
    if (!items.length) {
      historyList.append(element('li', vault.items.length ? 'Nothing matches filter.' : 'Copy something on this page to populate history.'));
    }
  };

  document.addEventListener('copy', (event) => {
    const drawer = $('drawer');
    if (drawer && drawer.contains(event.target)) return;
    const field = event.target;
    const text = field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement
      ? field.value.slice(field.selectionStart, field.selectionEnd)
      : document.getSelection().toString();
    if (vault.pushItem(text)) render();
  });

  const toggle = (open) => {
    const drawer = $('drawer');
    const trigger = $('trigger');
    if (!drawer || !trigger) return;
    drawer.classList.toggle('open', open);
    drawer.inert = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (open && $('search')) $('search').focus();
    else trigger.focus();
  };

  if ($('trigger')) $('trigger').addEventListener('click', () => toggle(true));
  if ($('close')) $('close').addEventListener('click', () => toggle(false));
  if ($('drawer')) $('drawer').addEventListener('keydown', (event) => { if (event.key === 'Escape') toggle(false); });
  if ($('search')) $('search').addEventListener('input', render);
  if ($('clear')) $('clear').addEventListener('click', () => { vault.clear(); render(); });

  document.querySelectorAll('.chips button').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.chips button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      btn.setAttribute('aria-pressed', 'true');
      activeType = btn.dataset.type;
      render();
    });
  });
}
