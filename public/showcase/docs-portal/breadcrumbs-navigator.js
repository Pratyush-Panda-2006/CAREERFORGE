// Prisma Docs breadcrumb trail with a recent-views history. The class keeps the route stack and
// the history; renderTrail() fills an <ol> when one is given. Page wiring uses hash URLs, so the
// browser back button and plain links keep working.

export const HOME = { segment: 'Docs', url: '#/' };
export const HISTORY_LIMIT = 5;

export class DocsPortalBreadcrumbNav {
  constructor({ home = HOME, historyLimit = HISTORY_LIMIT, list = null } = {}) {
    this.stack = [{ segment: home.segment, url: home.url }];
    this.historyLimit = historyLimit;
    this.history = [];
    this.list = list;
  }

  get current() {
    return this.stack[this.stack.length - 1];
  }

  // Depth of the current page: 0 is the docs home.
  get depth() {
    return this.stack.length - 1;
  }

  // Goes one level deeper. Ignores empty values and a repeat of the current page.
  pushRoute(segment, url) {
    const label = String(segment ?? '').trim();
    const href = String(url ?? '').trim();
    if (!label || !href || href === this.current.url) return false;
    this.stack.push({ segment: label, url: href });
    this.remember();
    return true;
  }

  // Goes up one level and returns the route that was left. The home crumb is never removed.
  popRoute() {
    if (this.stack.length <= 1) return null;
    const left = this.stack.pop();
    this.remember();
    return left;
  }

  // Jumps back to the crumb at `depth` (0 = home), popping everything after it.
  goTo(depth) {
    const target = Math.max(0, Math.min(Number(depth) || 0, this.depth));
    let popped = 0;
    while (this.depth > target) {
      this.stack.pop();
      popped += 1;
    }
    if (popped) this.remember();
    return popped;
  }

  // Moves the trail to a full path of routes from the home page down (for a link or the back
  // button). Keeps the shared start, swaps the rest and adds one history entry for the page
  // you land on, not for every level in between.
  followPath(routes) {
    const path = (routes ?? []).filter((route) => route?.segment && route?.url);
    let shared = 1;
    while (shared < this.stack.length && shared < path.length && this.stack[shared].url === path[shared].url) {
      shared += 1;
    }
    const tail = path.slice(shared).map((route) => ({ segment: String(route.segment).trim(), url: String(route.url).trim() }));
    const changed = shared < this.stack.length || tail.length > 0;
    this.stack.length = shared;
    this.stack.push(...tail);
    if (changed) this.remember();
    return this.depth;
  }

  // Most recent first, one entry per page.
  remember() {
    const { segment, url } = this.current;
    const entry = { segment, url, trail: this.stack.map((crumb) => crumb.segment) };
    this.history = [entry, ...this.history.filter((item) => item.url !== url)].slice(0, this.historyLimit);
  }

  getHistory() {
    return this.history.map((entry) => ({ ...entry, trail: [...entry.trail] }));
  }

  // Returns the crumbs (the last one is the current page) and, if a list element was given,
  // rebuilds it: one <li><a> per crumb, aria-current="page" on the last.
  renderTrail() {
    const crumbs = this.stack.map((crumb, index) => ({
      ...crumb,
      depth: index,
      current: index === this.stack.length - 1,
    }));
    if (this.list) {
      const doc = this.list.ownerDocument;
      this.list.replaceChildren(...crumbs.map((crumb) => {
        const item = doc.createElement('li');
        item.className = 'bc-item';
        const link = doc.createElement('a');
        link.className = crumb.depth === 0 ? 'bc-link bc-home' : 'bc-link';
        link.href = crumb.url;
        link.textContent = crumb.segment;
        if (crumb.current) link.setAttribute('aria-current', 'page');
        item.append(link);
        return item;
      }));
    }
    return crumbs;
  }
}

// ---- Page wiring (browser only) ----

// A small slice of the Prisma docs tree, keyed by path. Parents come from the path itself.
const SITEMAP = {
  '/': { title: 'Docs', summary: 'Guides, API reference and client SDKs for the Prisma Agent Orchestrator.' },
  '/start': { title: 'Getting started', summary: 'Set up a workspace, get a key and send a first request.' },
  '/start/auth': { title: 'Authentication', summary: 'Every request carries a Bearer token in the Authorization header.' },
  '/start/auth/rotate-keys': { title: 'Rotating API keys', summary: 'Issue a new key, roll it out, then revoke the old one without downtime.' },
  '/start/rate-limits': { title: 'Rate limits', summary: 'Per-key request quotas, the rate limit headers and how to back off.' },
  '/api': { title: 'API reference', summary: 'Every REST and SSE endpoint, with request and response shapes.' },
  '/api/agents': { title: 'Agents', summary: 'Dispatch tasks to agent workers and follow them to completion.' },
  '/api/agents/dispatch': { title: 'Dispatch agent task', summary: 'POST /v1/agents/dispatch queues a task and returns 202 Accepted with a task id.' },
  '/api/agents/status': { title: 'Task status', summary: 'Poll a dispatched task by id until it reaches a final state.' },
  '/api/models': { title: 'Models', summary: 'List the models deployed across inference clusters.' },
  '/api/models/embeddings': { title: 'Vector embeddings', summary: 'Turn text into embedding vectors for retrieval pipelines.' },
  '/api/streaming': { title: 'SSE event stream', summary: 'Stream response tokens over Server-Sent Events.' },
  '/sdks': { title: 'Client SDKs', summary: 'Official client libraries that wrap the REST API.' },
  '/sdks/python': { title: 'Python', summary: 'Install with pip and call the API with typed helpers.' },
  '/sdks/node': { title: 'Node.js', summary: 'An ES module client built on fetch.' },
  '/sdks/go': { title: 'Go', summary: 'A net/http based client with context support.' },
};

const parentOf = (path) => (path === '/' ? null : path.slice(0, path.lastIndexOf('/')) || '/');
const childrenOf = (path) => Object.keys(SITEMAP).filter((key) => key !== '/' && parentOf(key) === path);

function routesFor(path) {
  const chain = [];
  for (let at = path; at !== null; at = parentOf(at)) chain.unshift({ segment: SITEMAP[at].title, url: `#${at}` });
  return chain;
}

if (typeof document !== 'undefined') {
  const nav = new DocsPortalBreadcrumbNav({ list: document.getElementById('bc-trail') });
  const title = document.getElementById('bc-title');
  const summary = document.getElementById('bc-summary');
  const depth = document.getElementById('bc-depth');
  const children = document.getElementById('bc-children');
  const childrenEmpty = document.getElementById('bc-children-empty');
  const upButton = document.getElementById('bc-up');
  const recent = document.getElementById('bc-recent');
  const recentEmpty = document.getElementById('bc-recent-empty');
  const notFound = document.getElementById('bc-not-found');

  const link = (href, text) => {
    const anchor = document.createElement('a');
    anchor.href = href;
    anchor.textContent = text;
    return anchor;
  };

  const show = ({ moveFocus }) => {
    const asked = decodeURIComponent(location.hash.slice(1)) || '/';
    const path = Object.hasOwn(SITEMAP, asked) ? asked : '/';
    notFound.hidden = path === asked;
    nav.followPath(routesFor(path));
    if (!nav.history.length) nav.remember();
    nav.renderTrail();

    const page = SITEMAP[path];
    document.title = `${page.title} | Prisma Docs - Breadcrumbs`;
    title.textContent = page.title;
    summary.textContent = page.summary;
    depth.textContent = nav.depth === 0 ? 'Docs home' : `Level ${nav.depth} of the docs tree`;

    const kids = childrenOf(path);
    children.replaceChildren(...kids.map((key) => {
      const item = document.createElement('li');
      item.append(link(`#${key}`, SITEMAP[key].title));
      const note = document.createElement('span');
      note.textContent = SITEMAP[key].summary;
      item.append(note);
      return item;
    }));
    childrenEmpty.hidden = kids.length > 0;

    const parent = parentOf(path);
    upButton.hidden = parent === null;
    if (parent !== null) upButton.querySelector('.bc-up-label').textContent = SITEMAP[parent].title;

    const others = nav.getHistory().filter((entry) => entry.url !== nav.current.url);
    recent.replaceChildren(...others.map((entry) => {
      const item = document.createElement('li');
      item.append(link(entry.url, entry.segment));
      const trail = document.createElement('span');
      trail.textContent = entry.trail.slice(0, -1).join(' / ') || 'Top level';
      item.append(trail);
      return item;
    }));
    recentEmpty.hidden = others.length > 0;

    if (moveFocus) title.focus();
  };

  // Up pops the trail first; the hash change that follows then finds nothing left to do.
  upButton.addEventListener('click', () => {
    if (nav.popRoute()) location.hash = nav.current.url.slice(1);
  });
  window.addEventListener('hashchange', () => show({ moveFocus: true }));
  show({ moveFocus: false });
}
