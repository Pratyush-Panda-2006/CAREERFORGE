// Breadcrumb trail and recently viewed stack for a CloudPulse console demo.
// Pages live in the URL hash (#/workspaces/production/...), so links, reloads and the browser
// Back button all work without a server.

const HOME_ICON = 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z';

export class SaasLaunchpadBreadcrumbNav {
  constructor({ home = { segment: 'Home', url: '#/' }, historyLimit = 6, maxVisible = 4 } = {}) {
    this.trail = [{ segment: home.segment, url: home.url }];
    this.history = [];
    this.historyLimit = historyLimit;
    this.maxVisible = maxVisible;
    this.expanded = false;
    this.quiet = false;
    this.record();
  }

  get current() {
    return this.trail[this.trail.length - 1];
  }

  // Adds a level below the current page. A url that is already on the trail jumps back to it
  // instead of adding it twice.
  pushRoute(segment, url) {
    const label = String(segment ?? '').trim();
    const href = String(url ?? '').trim();
    if (!label || !href) throw new TypeError('pushRoute needs a segment name and a url.');
    const at = this.trail.findIndex((crumb) => crumb.url === href);
    if (at >= 0) this.trail = this.trail.slice(0, at + 1);
    else this.trail = [...this.trail, { segment: label, url: href }];
    this.expanded = false;
    this.record();
    return this.current;
  }

  // Goes up one level and returns the page that was left. Home cannot be popped.
  popRoute() {
    if (this.trail.length === 1) return null;
    const left = this.current;
    this.trail = this.trail.slice(0, -1);
    this.expanded = false;
    this.record();
    return left;
  }

  // Moves to a full path (levels below home) with the fewest pops and pushes, and counts
  // it as one visit in the history.
  navigateTo(crumbs) {
    this.quiet = true;
    try {
      let shared = 0;
      while (shared < crumbs.length && this.trail[shared + 1]?.url === crumbs[shared].url) shared += 1;
      while (this.trail.length > shared + 1) this.popRoute();
      crumbs.slice(shared).forEach((crumb) => this.pushRoute(crumb.segment, crumb.url));
    } finally {
      this.quiet = false;
    }
    this.record();
    return this.current;
  }

  // Newest first, each page listed once.
  record() {
    if (this.quiet) return;
    const page = this.current;
    this.history = [page, ...this.history.filter((entry) => entry.url !== page.url)].slice(0, this.historyLimit);
  }

  // Pages viewed before the current one, newest first.
  getRecent() {
    return this.history.filter((entry) => entry.url !== this.current.url);
  }

  // Long trails keep home and the last two levels and fold the middle into one button.
  getTrailItems() {
    const last = this.trail.length - 1;
    const items = this.trail.map((crumb, index) => ({ type: 'crumb', ...crumb, index, current: index === last }));
    if (this.expanded || this.trail.length <= this.maxVisible) return items;
    const hidden = items.slice(1, -2);
    return [items[0], { type: 'more', hidden }, ...items.slice(-2)];
  }

  // Returns the items it drew. With a list element it also rebuilds the <li> elements.
  renderTrail(list = null) {
    const items = this.getTrailItems();
    if (!list) return items;
    const doc = list.ownerDocument;
    list.replaceChildren(...items.map((item) => {
      const li = doc.createElement('li');
      if (item.type === 'more') {
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = 'crumb-more';
        button.textContent = '...';
        button.setAttribute('aria-label', `Show ${item.hidden.length} hidden levels: ${item.hidden.map((h) => h.segment).join(', ')}`);
        button.addEventListener('click', () => {
          this.expanded = true;
          this.renderTrail(list);
          list.querySelectorAll('a')[1]?.focus();
        });
        li.append(button);
        return li;
      }
      const link = doc.createElement('a');
      link.href = item.url;
      link.className = item.current ? 'crumb crumb-current' : 'crumb';
      if (item.current) link.setAttribute('aria-current', 'page');
      if (item.index === 0) {
        link.classList.add('crumb-home');
        link.append(homeIcon(doc));
        const text = doc.createElement('span');
        text.className = 'home-text';
        text.textContent = item.segment;
        link.append(text);
      } else {
        link.textContent = item.segment;
      }
      li.append(link);
      return li;
    }));
    return items;
  }
}

function homeIcon(doc) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = doc.createElementNS(ns, 'path');
  path.setAttribute('d', HOME_ICON);
  svg.append(path);
  return svg;
}

// The demo console. Each page describes what it would hold; there is no live data here.
export const SITE = {
  label: 'Home',
  about: 'Start here to move through the console. Every level you open is added to the trail above.',
  children: {
    workspaces: {
      label: 'Workspaces',
      about: 'Each workspace keeps its own clusters, services and alert rules.',
      children: {
        production: {
          label: 'Production',
          about: 'The workspace that serves live traffic.',
          children: {
            services: {
              label: 'Services',
              about: 'Model endpoints running in this workspace.',
              children: {
                'inference-gateway': {
                  label: 'inference-gateway',
                  about: 'Routes prompts to the model pool.',
                  children: {
                    latency: { label: 'Latency', about: 'Where the response time charts for this service would sit.' },
                    tokens: { label: 'Token usage', about: 'Where prompt and completion token counts would sit.' },
                  },
                },
                'embeddings-api': {
                  label: 'embeddings-api',
                  about: 'Turns documents into vectors for search.',
                  children: { latency: { label: 'Latency', about: 'Where the response time charts for this service would sit.' } },
                },
              },
            },
            alerts: { label: 'Alert rules', about: 'Thresholds that page the on-call engineer.' },
          },
        },
        staging: {
          label: 'Staging',
          about: 'A copy of production for testing releases.',
          children: { services: { label: 'Services', about: 'Model endpoints running in staging.' } },
        },
      },
    },
    billing: {
      label: 'Billing',
      about: 'Plan, usage limits and invoices.',
      children: { invoices: { label: 'Invoices', about: 'Where monthly invoices would be listed.' } },
    },
    settings: {
      label: 'Settings',
      about: 'Team members, API keys and single sign-on.',
      children: { 'api-keys': { label: 'API keys', about: 'Where keys would be created and revoked.' } },
    },
  },
};

// Turns "#/workspaces/production" into crumbs below home. Unknown parts are dropped and
// reported, so a mistyped link still lands on the closest real page.
export function resolvePath(hash, site = SITE) {
  const parts = String(hash ?? '').replace(/^#\/?/, '').split('/').filter(Boolean);
  const crumbs = [];
  let node = site;
  for (const part of parts) {
    let slug = part;
    try {
      slug = decodeURIComponent(part);
    } catch {
      // A broken escape such as "%E0" is just an unknown page.
    }
    const next = Object.hasOwn(node.children ?? {}, slug) ? node.children[slug] : null;
    if (!next) return { crumbs, node, unknown: true };
    crumbs.push({ segment: next.label, url: `#/${parts.slice(0, crumbs.length + 1).join('/')}` });
    node = next;
  }
  return { crumbs, node, unknown: false };
}

function mount(doc, win) {
  const $ = (id) => doc.getElementById(id);
  const nav = new SaasLaunchpadBreadcrumbNav();
  const list = $('crumb-list');
  const title = $('page-title');
  const about = $('page-about');
  const level = $('page-level');
  const children = $('child-links');
  const childBlock = $('child-block');
  const up = $('up-level');
  const recent = $('recent-list');
  const recentEmpty = $('recent-empty');
  const status = $('nav-status');

  function link(text, href) {
    const a = doc.createElement('a');
    a.href = href;
    a.textContent = text;
    return a;
  }

  function render() {
    nav.renderTrail(list);
    const { node } = resolvePath(nav.current.url);
    title.textContent = nav.current.segment;
    about.textContent = node.about;
    level.textContent = `Level ${nav.trail.length} of the console`;
    up.disabled = nav.trail.length === 1;

    const kids = Object.entries(node.children ?? {});
    childBlock.hidden = kids.length === 0;
    children.replaceChildren(...kids.map(([slug, child]) => {
      const li = doc.createElement('li');
      li.append(link(child.label, `${nav.current.url.replace(/\/$/, '')}/${encodeURIComponent(slug)}`));
      return li;
    }));

    const items = nav.getRecent();
    recentEmpty.hidden = items.length > 0;
    recent.replaceChildren(...items.map((entry) => {
      const li = doc.createElement('li');
      li.append(link(entry.segment, entry.url));
      return li;
    }));
  }

  function syncFromHash(moveFocus) {
    const { crumbs, unknown } = resolvePath(win.location.hash);
    nav.navigateTo(crumbs);
    if (unknown) win.history.replaceState(null, '', nav.current.url);
    render();
    if (unknown) status.textContent = `That page is not in this demo. Showing ${nav.current.segment} instead.`;
    else if (moveFocus) status.textContent = `${nav.current.segment}, level ${nav.trail.length}.`;
    if (moveFocus) title.focus();
  }

  up.addEventListener('click', () => {
    nav.popRoute();
    win.location.hash = nav.current.url;
  });
  win.addEventListener('hashchange', () => syncFromHash(true));
  syncFromHash(false);
}

if (typeof document !== 'undefined') {
  mount(document, window);
}
