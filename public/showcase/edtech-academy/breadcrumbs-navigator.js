// Synapse Academy course breadcrumbs: Academy > path > course > week > lesson or lab, plus a
// short "recently viewed" history. On narrow screens a deep trail folds its middle levels into
// a "..." button. EdtechAcademyBreadcrumbNav only touches the DOM in renderTrail() when it was
// given a list element, so the tests run it in Node with a tiny fake document.

export const HOME = Object.freeze({ segment: 'Academy', url: '#/' });
export const HISTORY_SIZE = 5;
export const COLLAPSE_FROM = 5;

const tidy = (value) => String(value ?? '').trim();

export class EdtechAcademyBreadcrumbNav {
  constructor({ home = HOME, historySize = HISTORY_SIZE, collapseFrom = COLLAPSE_FROM, list = null } = {}) {
    this.routes = [{ segment: tidy(home.segment), url: tidy(home.url) }];
    this.history = [];
    this.historySize = historySize;
    this.collapseFrom = collapseFrom;
    this.list = list;
    this.compact = false; // the page sets this from a media query
    this.expanded = false;
  }

  get current() {
    return this.routes[this.routes.length - 1];
  }

  get depth() {
    return this.routes.length - 1;
  }

  // Opens one level deeper. False for a blank segment/url or the page you are already on.
  pushRoute(segment, url) {
    const route = { segment: tidy(segment), url: tidy(url) };
    if (!route.segment || !route.url || route.url === this.current.url) return false;
    this.routes.push(route);
    this.moved();
    return true;
  }

  // Goes up one level and returns the route it left. The Academy home always stays.
  popRoute() {
    if (this.routes.length === 1) return null;
    const left = this.routes.pop();
    this.moved();
    return left;
  }

  // Goes straight back to the crumb at `level` (0 = Academy). Returns how many levels closed.
  goToLevel(level) {
    const target = Math.min(Math.max(Math.trunc(Number(level)) || 0, 0), this.depth);
    const closed = this.depth - target;
    if (closed > 0) {
      this.routes.length = target + 1;
      this.moved();
    }
    return closed;
  }

  // Matches the trail to a full path from the home route down (for deep links, reloads and the
  // back button). The shared start stays, only the page you land on goes into the history.
  setTrail(path) {
    const next = (Array.isArray(path) ? path : [])
      .map((route) => ({ segment: tidy(route?.segment), url: tidy(route?.url) }))
      .filter((route) => route.segment && route.url);
    let same = 1;
    while (same < this.routes.length && same < next.length && this.routes[same].url === next[same].url) same += 1;
    if (same === this.routes.length && same >= next.length) return false;
    this.routes = [...this.routes.slice(0, same), ...next.slice(same)];
    this.moved();
    return true;
  }

  // Every move folds the trail again and puts the new page on top of the history.
  moved() {
    this.expanded = false;
    const { segment, url } = this.current;
    const entry = { segment, url, path: this.routes.slice(0, -1).map((route) => route.segment) };
    this.history = [entry, ...this.history.filter((item) => item.url !== url)].slice(0, this.historySize);
  }

  getHistory() {
    return this.history.map((entry) => ({ ...entry, path: [...entry.path] }));
  }

  // How many middle crumbs are folded away right now (0 when the full trail shows).
  hiddenCount() {
    if (!this.compact || this.expanded || this.routes.length < this.collapseFrom) return 0;
    return this.routes.length - 3;
  }

  expand() {
    if (this.hiddenCount() === 0) return false;
    this.expanded = true;
    return true;
  }

  // Returns what the trail shows: crumbs, plus one { kind: 'more' } item in place of the folded
  // levels. With a list element it also rebuilds the <ol>; the "..." button unfolds the trail
  // and moves focus to the first crumb it revealed.
  renderTrail() {
    const crumbs = this.routes.map((route, index) => ({
      kind: 'crumb',
      segment: route.segment,
      url: route.url,
      depth: index,
      current: index === this.depth,
    }));
    const hidden = this.hiddenCount();
    const items = hidden ? [crumbs[0], { kind: 'more', count: hidden }, ...crumbs.slice(1 + hidden)] : crumbs;
    if (!this.list) return items;

    const doc = this.list.ownerDocument;
    this.list.replaceChildren(...items.map((item) => {
      const li = doc.createElement('li');
      li.className = 'ea-crumb';
      if (item.kind === 'more') {
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = 'ea-more';
        button.textContent = '...';
        button.setAttribute('aria-expanded', 'false');
        button.setAttribute('aria-label', `Show ${item.count} hidden levels`);
        button.addEventListener('click', () => {
          if (!this.expand()) return;
          this.renderTrail();
          this.list.children[1]?.querySelector?.('a')?.focus();
        });
        li.append(button);
        return li;
      }
      const link = doc.createElement('a');
      link.className = item.depth === 0 ? 'ea-crumb-link ea-crumb-home' : 'ea-crumb-link';
      link.href = item.url;
      if (item.depth === 0) {
        const icon = doc.createElement('span');
        icon.className = 'ea-home-icon';
        icon.setAttribute('aria-hidden', 'true');
        link.append(icon);
      }
      const text = doc.createElement('span');
      text.textContent = item.segment;
      link.append(text);
      if (item.current) link.setAttribute('aria-current', 'page');
      li.append(link);
      return li;
    }));
    return items;
  }
}

// ---- Page wiring (browser only) ----

// Two learning paths from the catalog, each with one course cut down to a few weeks. Slugs build
// the hash path, e.g. #/ai-infra/llm-inference/week-3/lab-3-2.
export const CATALOG = {
  title: 'Course catalog',
  kind: 'Catalog',
  detail: '2 learning paths',
  summary: 'Project based learning paths on LLM serving and systems programming. Pick a path to see its courses.',
  items: [
    {
      slug: 'ai-infra',
      title: 'AI Infrastructure path',
      kind: 'Path',
      detail: '1 course',
      summary: 'Everything between a trained model and a fast, cheap API: batching, memory and quantization.',
      items: [
        {
          slug: 'llm-inference',
          title: 'LLM Inference Architecture',
          kind: 'Course',
          detail: '12 weeks, Advanced',
          summary: 'Serving large models fast and cheap with vLLM, TensorRT and quantization.',
          items: [
            {
              slug: 'week-1',
              title: 'Week 1: Prefill, decode and batching',
              kind: 'Week',
              detail: '2 lessons',
              summary: 'Why the first token is slow and the rest are quick, and how batching keeps the GPU busy.',
              items: [
                { slug: 'lesson-1-1', title: 'Lesson 1.1: Prefill vs decode', kind: 'Lesson', detail: '35 min', summary: 'Prefill runs the whole prompt in one pass and is compute bound. Decode makes one token per step and is memory bound.' },
                { slug: 'lesson-1-2', title: 'Lesson 1.2: Continuous batching', kind: 'Lesson', detail: '40 min', summary: 'New requests join the running batch between decode steps instead of waiting for the slowest request to finish.' },
              ],
            },
            {
              slug: 'week-3',
              title: 'Week 3: PagedAttention',
              kind: 'Week',
              detail: '1 lesson, 1 lab',
              summary: 'How vLLM keeps the KV cache in fixed size blocks so memory is not lost to padding.',
              items: [
                { slug: 'lesson-3-1', title: 'Lesson 3.1: Why the KV cache fragments', kind: 'Lesson', detail: '30 min', summary: 'Reserving the max length for every request leaves most of that memory unused. Blocks are handed out as a sequence grows instead.' },
                { slug: 'lab-3-2', title: 'Lab 3.2: Block table allocator', kind: 'Lab', detail: 'Graded', summary: 'Write a block table that maps logical token blocks to physical blocks and frees them when a request ends.' },
              ],
            },
            {
              slug: 'week-6',
              title: 'Week 6: Quantization',
              kind: 'Week',
              detail: '1 lesson',
              summary: 'Shrinking weights to INT8 or FP8 and measuring what it costs in accuracy.',
              items: [
                { slug: 'lesson-6-1', title: 'Lesson 6.1: Weight-only INT8', kind: 'Lesson', detail: '45 min', summary: 'Store weights as 8-bit integers with a scale per channel and turn them back into floats inside the matmul.' },
              ],
            },
          ],
        },
      ],
    },
    {
      slug: 'systems',
      title: 'Systems Programming path',
      kind: 'Path',
      detail: '1 course',
      summary: 'Low level Linux work in Rust and C, from kernel hooks to user space.',
      items: [
        {
          slug: 'rust-ebpf',
          title: 'Rust Kernel & eBPF Deep Dive',
          kind: 'Course',
          detail: '8 weeks, Intermediate',
          summary: 'Zero-copy packet filtering with XDP and AF_XDP, from the kernel hook up to Rust user space.',
          items: [
            {
              slug: 'week-2',
              title: 'Week 2: XDP basics',
              kind: 'Week',
              detail: '1 lab',
              summary: 'Attach a program at the driver hook and decide what happens to each packet before the kernel stack sees it.',
              items: [
                { slug: 'lab-2-1', title: 'Lab 2.1: Drop UDP on one port', kind: 'Lab', detail: 'Graded', summary: 'Parse the Ethernet, IP and UDP headers with bounds checks and return XDP_DROP for one destination port.' },
              ],
            },
            {
              slug: 'week-5',
              title: 'Week 5: AF_XDP sockets',
              kind: 'Week',
              detail: 'Reading',
              summary: 'Hand packets to user space through shared memory rings without copying them.',
            },
          ],
        },
      ],
    },
  ],
};

// Follows the hash path through the catalog. Returns the entries from the catalog down (each
// with its url) and the first slug that matched nothing, or null.
export function lookupPath(hash, catalog = CATALOG) {
  const slugs = String(hash ?? '').replace(/^#?\/?/, '').split('/').filter(Boolean);
  const found = [{ entry: catalog, url: '#/' }];
  for (const slug of slugs) {
    const parent = found[found.length - 1];
    const entry = (parent.entry.items ?? []).find((item) => item.slug === slug);
    if (!entry) return { found, unknown: slug };
    found.push({ entry, url: parent.url === '#/' ? `#/${slug}` : `${parent.url}/${slug}` });
  }
  return { found, unknown: null };
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const nav = new EdtechAcademyBreadcrumbNav({ list: $('ea-trail') });
  const narrow = window.matchMedia('(max-width: 560px)');
  nav.compact = narrow.matches;

  const anchor = (href, text) => {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = text;
    return a;
  };

  const render = (moveFocus) => {
    const { found, unknown } = lookupPath(decodeURIComponent(location.hash));
    const here = found[found.length - 1];
    nav.setTrail(found.map((item, index) => ({ segment: index === 0 ? HOME.segment : item.entry.title, url: item.url })));
    if (nav.history.length === 0) nav.moved();
    nav.renderTrail();

    $('ea-missing').hidden = unknown === null;
    if (unknown !== null) $('ea-missing').textContent = `There is no "${unknown}" here, so this is ${here.entry.title} instead.`;
    document.title = `${here.entry.title} | Synapse Academy - Course Breadcrumbs`;
    $('ea-kind').textContent = here.entry.kind;
    $('ea-detail').textContent = here.entry.detail ?? '';
    $('ea-title').textContent = here.entry.title;
    $('ea-summary').textContent = here.entry.summary;

    const items = here.entry.items ?? [];
    $('ea-children').replaceChildren(...items.map((item) => {
      const li = document.createElement('li');
      const href = here.url === '#/' ? `#/${item.slug}` : `${here.url}/${item.slug}`;
      const link = anchor(href, item.title);
      link.addEventListener('click', () => nav.pushRoute(item.title, href));
      const meta = document.createElement('span');
      meta.className = 'ea-child-meta';
      meta.textContent = `${item.kind}, ${item.detail}`;
      const note = document.createElement('span');
      note.className = 'ea-child-note';
      note.textContent = item.summary;
      li.append(link, meta, note);
      return li;
    }));
    $('ea-children-title').hidden = items.length === 0;
    $('ea-leaf').hidden = items.length > 0;

    $('ea-up').hidden = nav.depth === 0;
    if (nav.depth > 0) $('ea-up-label').textContent = nav.routes[nav.depth - 1].segment;

    const earlier = nav.getHistory().filter((entry) => entry.url !== nav.current.url);
    $('ea-history').replaceChildren(...earlier.map((entry) => {
      const li = document.createElement('li');
      const where = document.createElement('span');
      where.textContent = entry.path.join(' / ') || 'Start page';
      li.append(anchor(entry.url, entry.segment), where);
      return li;
    }));
    $('ea-history-empty').hidden = earlier.length > 0;

    if (moveFocus) $('ea-title').focus();
  };

  $('ea-up').addEventListener('click', () => {
    if (nav.popRoute()) location.hash = nav.current.url.slice(1);
  });
  narrow.addEventListener('change', () => {
    nav.compact = narrow.matches;
    nav.renderTrail();
  });
  window.addEventListener('hashchange', () => render(true));
  render(false);
}
