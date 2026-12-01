// Investigation breadcrumbs for the Sentinel SOC console: a trail of where the analyst
// drilled in (incident > host > process ...) plus a stack of recently viewed nodes.

const UNSAFE_URL = /^\s*(?:javascript|data|vbscript):/i;

// Short tag shown in front of a crumb so the trail says what kind of node each level is.
export const KIND_TAGS = {
  incident: 'INC',
  host: 'HOST',
  process: 'PROC',
  connection: 'CONN',
  user: 'USER',
  alert: 'ALERT',
  ip: 'IP',
};

function makeCrumb(segment, url, kind) {
  const name = typeof segment === 'string' ? segment.trim() : '';
  const href = typeof url === 'string' ? url.trim() : '';
  if (!name || !href || UNSAFE_URL.test(href)) return null;
  return { segment: name, url: href, kind: typeof kind === 'string' ? kind : '' };
}

export class CybersecuritySentinelBreadcrumbNav {
  constructor({ home = { segment: 'Console', url: '#/' }, list = null, historySize = 6, compactAfter = 4 } = {}) {
    this.home = makeCrumb(home.segment, home.url, 'home');
    if (!this.home) throw new TypeError('The home crumb needs a name and a safe url.');
    this.list = list;
    this.historySize = historySize;
    this.compactAfter = compactAfter;
    this.compact = false;
    this.expanded = false;
    this.trail = [this.home];
    this.history = [];
    this.remember();
  }

  get current() {
    return this.trail[this.trail.length - 1];
  }

  // Drills one level deeper. If the url is already on the trail, the trail is cut back to
  // it instead, so a node never appears twice. Returns the new current crumb, or null for
  // a blank name, a blank url or a javascript:/data: url.
  pushRoute(segment, url, kind = '') {
    const crumb = makeCrumb(segment, url, kind);
    if (!crumb) return null;
    const at = this.trail.findIndex((item) => item.url === crumb.url);
    if (at >= 0) this.trail = this.trail.slice(0, at + 1);
    else this.trail.push(crumb);
    this.changed();
    return this.current;
  }

  // Goes up one level. Returns the crumb that was left, or null when already at home.
  popRoute() {
    if (this.trail.length === 1) return null;
    const left = this.trail.pop();
    this.changed();
    return left;
  }

  // Pops until the crumb with this url is current. Returns how many levels were removed
  // (0 when the url is not on the trail or is already current).
  popTo(url) {
    const at = this.trail.findIndex((item) => item.url === url);
    if (at < 0 || at === this.trail.length - 1) return 0;
    const removed = this.trail.length - 1 - at;
    this.trail = this.trail.slice(0, at + 1);
    this.changed();
    return removed;
  }

  // Swaps in a whole new path, for jumps to another branch (recent views, browser back).
  // Home always stays first and bad entries are dropped.
  replaceTrail(crumbs) {
    const rest = (Array.isArray(crumbs) ? crumbs : [])
      .map((item) => makeCrumb(item?.segment, item?.url, item?.kind))
      .filter((item) => item && item.url !== this.home.url);
    this.trail = [this.home, ...rest];
    this.changed();
    return this.current;
  }

  // Narrow screens collapse the middle of a long trail into a "more" button.
  setCompact(on) {
    this.compact = Boolean(on);
    return this.renderTrail();
  }

  expand() {
    this.expanded = true;
    return this.renderTrail();
  }

  clearHistory() {
    this.history = this.history.filter((entry) => entry.url === this.current.url);
  }

  changed() {
    this.expanded = false;
    this.remember();
    this.renderTrail();
  }

  // Newest first, one entry per node, with the path so it can be reopened later.
  remember() {
    const page = this.current;
    const entry = { ...page, path: this.trail.map((item) => ({ ...item })) };
    this.history = [entry, ...this.history.filter((item) => item.url !== page.url)].slice(0, this.historySize);
  }

  // Works out what the trail should show and draws it into `list` when one is attached.
  // Returns the items: { type: 'crumb', ... } or { type: 'more', hidden } for the collapsed part.
  renderTrail() {
    const last = this.trail.length - 1;
    let items = this.trail.map((crumb, index) => ({ type: 'crumb', ...crumb, index, current: index === last }));
    if (this.compact && !this.expanded && this.trail.length > this.compactAfter) {
      const hidden = this.trail.length - 3;
      items = [items[0], { type: 'more', hidden }, ...items.slice(-2)];
    }
    if (this.list) this.draw(items);
    return items;
  }

  draw(items) {
    const doc = this.list.ownerDocument;
    const nodes = items.map((item) => {
      const li = doc.createElement('li');
      if (item.type === 'more') {
        const more = doc.createElement('button');
        more.type = 'button';
        more.className = 'crumb-more';
        more.dataset.more = 'true';
        more.setAttribute('aria-label', `Show ${item.hidden} hidden ${item.hidden === 1 ? 'level' : 'levels'}`);
        more.textContent = '…';
        li.append(more);
        return li;
      }
      const node = doc.createElement(item.current ? 'span' : 'a');
      node.className = item.current ? 'crumb is-current' : 'crumb';
      if (item.current) node.setAttribute('aria-current', 'page');
      else node.setAttribute('href', item.url);
      if (item.index === 0) {
        const icon = doc.createElement('span');
        icon.className = 'home-icon';
        icon.setAttribute('aria-hidden', 'true');
        node.append(icon);
      }
      if (KIND_TAGS[item.kind]) {
        const tag = doc.createElement('span');
        tag.className = `kind kind-${item.kind}`;
        tag.textContent = KIND_TAGS[item.kind];
        node.append(tag, ' ');
      }
      node.append(item.segment);
      li.append(node);
      return li;
    });
    this.list.replaceChildren(...nodes);
  }
}

// Sample investigation tree. Every incident, host, user and address here is made up
// (203.0.113.x is the documentation range).
const TREE = {
  segment: 'Console', about: 'Sample SOC console. Pick an area to start drilling in.',
  children: [
    { segment: 'Incidents', slug: 'incidents', about: 'Open investigations, newest first.', children: [
      { segment: 'INC-2048 Ransomware precursor', slug: 'inc-2048', kind: 'incident', about: 'Encoded PowerShell and SMB fan-out from a finance workstation. Severity: high.', children: [
        { segment: 'WS-FIN-114', slug: 'ws-fin-114', kind: 'host', about: 'Finance workstation, isolated from the network while the incident is open.', children: [
          { segment: 'powershell.exe (PID 4312)', slug: 'pid-4312', kind: 'process', about: 'Started by winword.exe with an encoded command line.', children: [
            { segment: '10.0.4.22:445', slug: 'conn-445', kind: 'connection', about: 'SMB connection to a file server, 38 attempts in two minutes.' },
          ] },
          { segment: 'j.rivera', slug: 'j-rivera', kind: 'user', about: 'Signed in on the host when the alert fired. Password reset requested.' },
        ] },
        { segment: 'Encoded command rule', slug: 'encoded-cmd', kind: 'alert', about: 'Fires on PowerShell with -EncodedCommand under an Office parent process.' },
      ] },
      { segment: 'INC-2051 Impossible travel', slug: 'inc-2051', kind: 'incident', about: 'Two sign-ins about 9,000 km apart within 40 minutes. Severity: medium.', children: [
        { segment: 'a.chen', slug: 'a-chen', kind: 'user', about: 'One MFA prompt was approved from the second location.', children: [
          { segment: '203.0.113.77', slug: 'ip-203-0-113-77', kind: 'ip', about: 'Source of the second sign-in.' },
        ] },
      ] },
    ] },
    { segment: 'Assets', slug: 'assets', about: 'Hosts grouped by role.', children: [
      { segment: 'Servers', slug: 'servers', children: [
        { segment: 'db-prod-02', slug: 'db-prod-02', kind: 'host', about: 'Primary database server. Last patched six days ago.' },
      ] },
      { segment: 'Endpoints', slug: 'endpoints', children: [
        { segment: 'WS-FIN-114', slug: 'ws-fin-114', kind: 'host', about: 'The same workstation as in INC-2048, reached from the asset tree.' },
      ] },
    ] },
    { segment: 'Threat intel', slug: 'intel', about: 'Indicators the team is watching.', children: [
      { segment: 'IOC watchlist', slug: 'iocs', children: [
        { segment: '203.0.113.77', slug: '203-0-113-77', kind: 'ip', about: 'Flagged for password spraying in a sample feed.' },
      ] },
    ] },
  ],
};

function mount() {
  const $ = (id) => document.getElementById(id);
  const nodes = new Map();
  const walk = (node, parent) => {
    const url = parent ? `${parent.url === '#/' ? '#' : parent.url}/${node.slug}` : '#/';
    const entry = { segment: node.segment, url, kind: node.kind ?? '', about: node.about, parent: parent?.url ?? null, children: [] };
    nodes.set(url, entry);
    entry.children = (node.children ?? []).map((child) => walk(child, entry));
    return entry;
  };
  walk(TREE, null);

  const pathTo = (url) => {
    const path = [];
    for (let node = nodes.get(url); node; node = nodes.get(node.parent)) path.unshift({ segment: node.segment, url: node.url, kind: node.kind });
    return path;
  };

  const nav = new CybersecuritySentinelBreadcrumbNav({ list: $('trail') });
  const narrow = window.matchMedia('(max-width: 560px)');
  const status = $('nav-status');

  const link = (url, text) => {
    const a = document.createElement('a');
    a.href = url;
    a.textContent = text;
    return a;
  };

  const paint = () => {
    const node = nodes.get(nav.current.url);
    $('node-title').textContent = node.segment;
    $('node-kind').textContent = KIND_TAGS[node.kind] ?? 'AREA';
    $('node-about').textContent = node.about ?? `Sample entry for ${node.segment}.`;
    $('depth').textContent = `Depth ${nav.trail.length - 1}`;
    $('children-block').hidden = node.children.length === 0;
    $('children').replaceChildren(...node.children.map((child) => {
      const li = document.createElement('li');
      const a = link(child.url, child.segment);
      if (KIND_TAGS[child.kind]) {
        const tag = document.createElement('span');
        tag.className = `kind kind-${child.kind}`;
        tag.textContent = KIND_TAGS[child.kind];
        a.prepend(tag, ' ');
      }
      li.append(a);
      return li;
    }));
    const up = nodes.get(node.parent);
    $('up-level').disabled = !up;
    $('up-level').textContent = up ? `Up to ${up.segment}` : 'At the top level';
    const recent = nav.history.filter((entry) => entry.url !== nav.current.url);
    $('recent-empty').hidden = recent.length > 0;
    $('clear-recent').disabled = recent.length === 0;
    $('recent').replaceChildren(...recent.map((entry) => {
      const li = document.createElement('li');
      li.append(link(entry.url, entry.path.map((crumb) => crumb.segment).join(' / ')));
      return li;
    }));
  };

  // Every in-page link is a plain hash link, so browser back and forward keep working.
  const open = (url, { focus = true } = {}) => {
    let target = url;
    status.textContent = '';
    if (!nodes.has(target)) {
      status.textContent = 'That node does not exist, so you are back at the console.';
      target = '#/';
      history.replaceState(null, '', target);
    }
    const node = nodes.get(target);
    if (target === nav.current.url) {
      nav.renderTrail();
    } else if (nav.trail.some((crumb) => crumb.url === target)) {
      nav.popTo(target);
    } else if (node.parent === nav.current.url) {
      nav.pushRoute(node.segment, node.url, node.kind);
    } else {
      nav.replaceTrail(pathTo(target));
    }
    paint();
    if (focus) $('node-title').focus();
  };

  $('trail').addEventListener('click', (event) => {
    if (!event.target.closest('[data-more]')) return;
    nav.expand();
    // Focus the first crumb that was hidden, so keyboard users land where the new links are.
    $('trail').querySelectorAll('a.crumb')[1]?.focus();
  });
  $('up-level').addEventListener('click', () => {
    const parent = nodes.get(nav.current.url).parent;
    if (parent) window.location.hash = parent;
  });
  $('clear-recent').addEventListener('click', () => {
    nav.clearHistory();
    paint();
    status.textContent = 'Recent views cleared.';
    $('node-title').focus();
  });
  narrow.addEventListener('change', (event) => nav.setCompact(event.matches));
  window.addEventListener('hashchange', () => open(window.location.hash || '#/'));

  nav.setCompact(narrow.matches);
  open(window.location.hash || '#/', { focus: false });
}

if (typeof document !== 'undefined') mount();
