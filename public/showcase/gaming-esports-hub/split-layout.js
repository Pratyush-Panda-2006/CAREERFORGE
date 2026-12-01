// Resizable two-pane dock for Vortex Arena match review. The split pane class keeps the ratio,
// orientation and collapsed pane, and only touches the DOM when given a container and a handle,
// so all of it can be tested in Node.

export const STORAGE_KEY = 'vortex-arena-split-layout';
export const ORIENTATIONS = ['horizontal', 'vertical'];
export const SNAP_POINTS = [25, 100 / 3, 50, 200 / 3, 75];

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const twoDecimals = (value) => Math.round(value * 100) / 100;

// Percent of the container (0 to 100) that sits before the pointer. "horizontal" means the
// panes are side by side, so only x matters; stacked panes use y.
export function pointerToRatio(clientX, clientY, rect, orientation = 'horizontal') {
  const sideBySide = orientation === 'horizontal';
  const length = sideBySide ? rect.width : rect.height;
  if (!(length > 0)) return 50;
  return ((sideBySide ? clientX - rect.left : clientY - rect.top) / length) * 100;
}

// Moves a value onto the nearest snap point when it is within `threshold` percent of one.
export function snapToPoint(value, points = SNAP_POINTS, threshold = 3) {
  let closest = value;
  let best = threshold;
  for (const point of points) {
    const gap = Math.abs(point - value);
    if (gap <= best) {
      closest = point;
      best = gap;
    }
  }
  return closest;
}

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class GamingEsportsHubSplitPane {
  constructor(container = null, options = {}) {
    this.container = container;
    this.handle = null;
    this.min = options.min ?? 20;
    this.max = options.max ?? 80;
    this.step = options.step ?? 5;
    this.bigStep = options.bigStep ?? 10;
    this.snapPoints = options.snapPoints ?? SNAP_POINTS;
    this.snapThreshold = options.snapThreshold ?? 3;
    this.names = options.names ?? ['First pane', 'Second pane'];
    this.storage = options.storage === undefined ? browserStorage() : options.storage;
    this.storageKey = options.storageKey ?? STORAGE_KEY;
    this.onChange = options.onChange ?? null;
    this.ratio = clamp(options.ratio ?? 50, this.min, this.max);
    this.orientation = ORIENTATIONS.includes(options.orientation) ? options.orientation : 'horizontal';
    this.collapsed = null;
    // On narrow screens the panes always stack, whatever orientation is saved.
    this.compact = false;
    this.dragging = false;
  }

  get activeOrientation() {
    return this.compact ? 'vertical' : this.orientation;
  }

  // Size of the first pane as drawn: a collapsed pane counts as 0 or 100.
  get visibleRatio() {
    if (this.collapsed === 'first') return 0;
    if (this.collapsed === 'second') return 100;
    return this.ratio;
  }

  // Sets the first pane's share. Values outside min/max are clamped and any collapsed pane opens again.
  setRatio(percentage, { snap = false } = {}) {
    const value = Number(percentage);
    if (percentage === null || percentage === '' || !Number.isFinite(value)) return this.ratio;
    let next = clamp(value, this.min, this.max);
    if (snap) next = clamp(snapToPoint(next, this.snapPoints, this.snapThreshold), this.min, this.max);
    this.ratio = twoDecimals(next);
    this.collapsed = null;
    this.render();
    return this.ratio;
  }

  // Collapsing the pane that is already collapsed opens it again at the previous ratio.
  collapse(which) {
    if (which !== 'first' && which !== 'second') return this.collapsed;
    this.collapsed = this.collapsed === which ? null : which;
    this.render();
    return this.collapsed;
  }

  toggleOrientation() {
    this.orientation = this.orientation === 'horizontal' ? 'vertical' : 'horizontal';
    this.render();
    return this.orientation;
  }

  setCompact(compact) {
    this.compact = Boolean(compact);
    this.render();
  }

  reset() {
    this.ratio = 50;
    this.collapsed = null;
    this.render();
  }

  // Keys from the WAI-ARIA window splitter pattern. Returns true when the key was handled.
  handleKey(key, { shift = false } = {}) {
    const amount = shift ? this.bigStep : this.step;
    if (key === 'ArrowLeft' || key === 'ArrowUp') this.setRatio(this.visibleRatio - amount);
    else if (key === 'ArrowRight' || key === 'ArrowDown') this.setRatio(this.visibleRatio + amount);
    else if (key === 'Home') this.setRatio(this.min);
    else if (key === 'End') this.setRatio(this.max);
    else if (key === 'Enter') this.collapse(this.collapsed ?? 'first');
    else return false;
    return true;
  }

  // Turns `handle` into the splitter: pointer drag with snapping, keyboard steps and double click reset.
  initDrag(handle) {
    this.handle = handle;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('tabindex', '0');
    handle.setAttribute('aria-valuemin', '0');
    handle.setAttribute('aria-valuemax', '100');

    const stop = () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.container?.classList.remove('is-dragging');
      this.saveLayoutState();
    };

    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !this.container) return;
      event.preventDefault();
      handle.setPointerCapture?.(event.pointerId);
      handle.focus?.();
      this.dragging = true;
      this.container.classList.add('is-dragging');
    });
    handle.addEventListener('pointermove', (event) => {
      if (!this.dragging) return;
      const rect = this.container.getBoundingClientRect();
      // Shift turns snapping off for fine control.
      this.setRatio(pointerToRatio(event.clientX, event.clientY, rect, this.activeOrientation), { snap: !event.shiftKey });
    });
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
    handle.addEventListener('lostpointercapture', stop);
    handle.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (!this.handleKey(event.key, { shift: event.shiftKey })) return;
      event.preventDefault();
      this.saveLayoutState();
    });
    handle.addEventListener('dblclick', () => {
      this.reset();
      this.saveLayoutState();
    });
    this.render();
    return this;
  }

  saveLayoutState() {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify({ ratio: this.ratio, orientation: this.orientation, collapsed: this.collapsed }));
      return true;
    } catch {
      return false;
    }
  }

  // Restores a saved layout. Values that are missing or invalid keep their current setting.
  loadLayoutState() {
    if (!this.storage) return false;
    let saved;
    try {
      saved = JSON.parse(this.storage.getItem(this.storageKey));
    } catch {
      return false;
    }
    if (!saved || typeof saved !== 'object') return false;
    if (Number.isFinite(saved.ratio)) this.ratio = twoDecimals(clamp(saved.ratio, this.min, this.max));
    if (ORIENTATIONS.includes(saved.orientation)) this.orientation = saved.orientation;
    this.collapsed = saved.collapsed === 'first' || saved.collapsed === 'second' ? saved.collapsed : null;
    this.render();
    return true;
  }

  render() {
    const shown = this.visibleRatio;
    if (this.container) {
      this.container.style.setProperty('--split-ratio', String(shown));
      this.container.dataset.orientation = this.activeOrientation;
      this.container.dataset.collapsed = this.collapsed ?? 'none';
      // A collapsed pane is taken out of the tab order and the accessibility tree.
      this.container.querySelectorAll('[data-pane]').forEach((pane) => {
        pane.inert = pane.dataset.pane === this.collapsed;
      });
    }
    if (this.handle) {
      const first = Math.round(shown);
      this.handle.setAttribute('aria-valuenow', String(first));
      this.handle.setAttribute('aria-valuetext', `${this.names[0]} ${first}%, ${this.names[1]} ${100 - first}%`);
      // Side by side panes are split by an upright bar, so the separator is vertical.
      this.handle.setAttribute('aria-orientation', this.activeOrientation === 'horizontal' ? 'vertical' : 'horizontal');
    }
    this.onChange?.(this);
  }
}

// Sample map for the dock. Made up for the demo, not taken from a real match.
export const TEAMS = { cyber: 'Team Cyber', phantom: 'Phantom Squad' };
export const SAMPLE_ROUNDS = [
  { winner: 'phantom', how: 'Elimination', mvp: 'Wraith', bank: { cyber: 800, phantom: 800 } },
  { winner: 'phantom', how: 'Spike detonated', mvp: 'Wraith', bank: { cyber: 1900, phantom: 4100 } },
  { winner: 'cyber', how: 'Elimination', mvp: 'Kairo', bank: { cyber: 2400, phantom: 5200 } },
  { winner: 'cyber', how: 'Spike defused', mvp: 'Nyx', bank: { cyber: 4600, phantom: 2100 } },
  { winner: 'cyber', how: 'Elimination', mvp: 'Kairo', bank: { cyber: 5900, phantom: 3300 } },
  { winner: 'phantom', how: 'Time ran out', mvp: 'Halo', bank: { cyber: 6100, phantom: 2600 } },
  { winner: 'cyber', how: 'Elimination', mvp: 'Rook', bank: { cyber: 3800, phantom: 4900 } },
  { winner: 'cyber', how: 'Spike detonated', mvp: 'Kairo', bank: { cyber: 5400, phantom: 2200 } },
  { winner: 'phantom', how: 'Spike defused', mvp: 'Halo', bank: { cyber: 6700, phantom: 3600 } },
  { winner: 'cyber', how: 'Elimination', mvp: 'Nyx', bank: { cyber: 3500, phantom: 5300 } },
  { winner: 'cyber', how: 'Elimination', mvp: 'Kairo', bank: { cyber: 5800, phantom: 1900 } },
  { winner: 'phantom', how: 'Spike detonated', mvp: 'Wraith', bank: { cyber: 6200, phantom: 4000 } },
];

// Everything the breakdown pane shows for one round: the running score, the winner's streak
// and the credit gap between the teams at the start of the round.
export function summarizeRound(rounds, index) {
  if (!Array.isArray(rounds) || !Number.isInteger(index) || index < 0 || index >= rounds.length) return null;
  const round = rounds[index];
  const score = { cyber: 0, phantom: 0 };
  for (const played of rounds.slice(0, index + 1)) score[played.winner] += 1;
  let streak = 0;
  for (let i = index; i >= 0 && rounds[i].winner === round.winner; i -= 1) streak += 1;
  return {
    number: index + 1,
    winner: round.winner,
    how: round.how,
    mvp: round.mvp,
    score,
    streak,
    bank: { ...round.bank },
    bankGap: round.bank.cyber - round.bank.phantom,
  };
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const narrow = globalThis.matchMedia('(max-width: 640px)');
  const say = (text) => {
    $('status').textContent = text;
  };

  const sync = (split) => {
    const first = Math.round(split.visibleRatio);
    $('readout').textContent = `${first} / ${100 - first}`;
    $('orientation').setAttribute('aria-checked', String(split.activeOrientation === 'vertical'));
    $('orientation').disabled = split.compact;
    $('narrow-note').hidden = !split.compact;
    $('toggle-first').setAttribute('aria-pressed', String(split.collapsed === 'first'));
    $('toggle-second').setAttribute('aria-pressed', String(split.collapsed === 'second'));
  };

  const split = new GamingEsportsHubSplitPane($('split'), { names: ['Round timeline', 'Round breakdown'], onChange: sync });
  split.loadLayoutState();
  split.setCompact(narrow.matches);
  split.initDrag($('gutter'));
  narrow.addEventListener('change', () => split.setCompact(narrow.matches));

  $('orientation').addEventListener('click', () => {
    split.toggleOrientation();
    split.saveLayoutState();
    say(split.orientation === 'vertical' ? 'Panes stacked.' : 'Panes side by side.');
  });
  $('reset').addEventListener('click', () => {
    split.reset();
    split.saveLayoutState();
    say('Split reset to 50 / 50.');
  });
  [['toggle-first', 'first', 'Timeline'], ['toggle-second', 'second', 'Breakdown']].forEach(([id, which, name]) => {
    $(id).addEventListener('click', () => {
      const collapsed = split.collapse(which);
      split.saveLayoutState();
      say(collapsed === which ? `${name} pane hidden.` : `${name} pane shown.`);
    });
  });

  const credits = (value) => `${value.toLocaleString('en-US')} credits`;
  let selected = SAMPLE_ROUNDS.length - 1;

  const showRound = (index, announce = false) => {
    const info = summarizeRound(SAMPLE_ROUNDS, index);
    if (!info) return;
    selected = index;
    // Only the selected round sits in the tab order; arrow keys move between the others.
    document.querySelectorAll('#rounds button').forEach((button, i) => {
      button.setAttribute('aria-pressed', String(i === index));
      button.tabIndex = i === index ? 0 : -1;
    });
    $('round-title').textContent = `Round ${info.number}`;
    $('score-cyber').textContent = String(info.score.cyber);
    $('score-phantom').textContent = String(info.score.phantom);
    $('round-winner').textContent = TEAMS[info.winner];
    $('round-how').textContent = info.how;
    $('round-mvp').textContent = info.mvp;
    const other = info.winner === 'cyber' ? 'phantom' : 'cyber';
    let streak = `${info.streak} rounds in a row`;
    if (info.number === 1) streak = 'Opening round';
    else if (info.streak === 1) streak = `Took it back from ${TEAMS[other]}`;
    $('round-streak').textContent = streak;
    const most = Math.max(info.bank.cyber, info.bank.phantom, 1);
    for (const side of ['cyber', 'phantom']) {
      $(`bank-${side}`).textContent = credits(info.bank[side]);
      $(`bar-${side}`).style.width = `${(info.bank[side] / most) * 100}%`;
    }
    const gap = Math.abs(info.bankGap);
    $('bank-gap').textContent = gap === 0 ? 'Even economy.' : `${TEAMS[info.bankGap > 0 ? 'cyber' : 'phantom']} had ${credits(gap)} more.`;
    document.querySelectorAll('#flow li').forEach((cell, i) => {
      cell.classList.toggle('current', i === index);
      cell.classList.toggle('future', i > index);
    });
    if (announce) say(`Round ${info.number}: ${TEAMS[info.winner]}. Score ${info.score.cyber} - ${info.score.phantom}.`);
  };

  $('rounds').replaceChildren(...SAMPLE_ROUNDS.map((round, i) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.winner = round.winner;
    const number = document.createElement('span');
    number.className = 'round-no';
    number.textContent = `R${i + 1}`;
    const text = document.createElement('span');
    text.textContent = `${TEAMS[round.winner]}, ${round.how.toLowerCase()}`;
    button.append(number, text);
    button.addEventListener('click', () => showRound(i, true));
    item.append(button);
    return item;
  }));

  $('flow').replaceChildren(...SAMPLE_ROUNDS.map((round, i) => {
    const cell = document.createElement('li');
    cell.dataset.winner = round.winner;
    cell.title = `Round ${i + 1}: ${TEAMS[round.winner]}`;
    return cell;
  }));

  // Up and Down step through the rounds, Home and End jump to the first and last one.
  $('rounds').addEventListener('keydown', (event) => {
    const buttons = [...document.querySelectorAll('#rounds button')];
    const current = buttons.indexOf(document.activeElement);
    const moves = { ArrowDown: current + 1, ArrowUp: current - 1, Home: 0, End: buttons.length - 1 };
    if (current === -1 || !(event.key in moves)) return;
    event.preventDefault();
    const next = clamp(moves[event.key], 0, buttons.length - 1);
    buttons[next].focus();
    showRound(next, true);
  });

  showRound(selected);
}
