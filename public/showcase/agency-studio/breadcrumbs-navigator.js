/**
 * Aetheria Studio - project explorer breadcrumbs with a back stack.
 * AgencyStudioBreadcrumbNav keeps the trail (where you are in the hierarchy) and a back
 * stack (the order you visited things in). renderTrail() builds the <ol> from whatever
 * document it was given, so tests can pass a tiny fake one.
 */

export const STUDIO_TREE = {
  label: 'Studio',
  slug: '',
  about: 'Everything the studio is working on, grouped by client work, services and the team.',
  children: [
    {
      label: 'Case Studies',
      slug: 'case-studies',
      about: 'Client projects, from first workshop to launch.',
      children: [
        {
          label: 'Vortex AI',
          slug: 'vortex-ai',
          about: 'Neural interface product site with a live WebGL visualizer.',
          children: [
            { label: 'Discovery', slug: 'discovery', about: 'Stakeholder interviews, audit of the old site and the success metrics we agreed on.' },
            {
              label: 'Design System',
              slug: 'design-system',
              about: 'Shared tokens and components used by the marketing site and the app.',
              children: [
                { label: 'Tokens', slug: 'tokens', about: 'Colour, spacing, radius and motion values exported for CSS and the app.' },
                {
                  label: 'Components',
                  slug: 'components',
                  about: 'Coded components with usage notes and accessibility checks.',
                  children: [
                    { label: 'Buttons', slug: 'buttons', about: 'Primary, ghost and icon buttons with focus and disabled states.' },
                    { label: 'Data Cards', slug: 'data-cards', about: 'Metric cards for the model training dashboard.' },
                  ],
                },
              ],
            },
            { label: 'WebGL Visualizer', slug: 'webgl-visualizer', about: 'Particle scene that reacts to audio input, with a static fallback.' },
          ],
        },
        {
          label: 'Chronos Atelier',
          slug: 'chronos-atelier',
          about: 'Luxury watch maker moving from a catalogue to online sales.',
          children: [
            { label: 'Brand Identity', slug: 'brand-identity', about: 'Wordmark, serif pairing and product photo direction.' },
            { label: 'Storefront Build', slug: 'storefront-build', about: 'Product pages with a 360 degree viewer and strap configurator.' },
          ],
        },
        {
          label: 'Krypton Protocol',
          slug: 'krypton-protocol',
          about: 'Yield dashboard that needed to stay readable with dense numbers.',
          children: [
            { label: 'Dashboard UX', slug: 'dashboard-ux', about: 'Table layouts, number formatting and empty states.' },
          ],
        },
      ],
    },
    {
      label: 'Services',
      slug: 'services',
      about: 'What clients can book the studio for.',
      children: [
        { label: 'Brand Identity', slug: 'brand-identity', about: 'Naming support, logo, type and colour systems.' },
        { label: 'Web Development', slug: 'web-development', about: 'Marketing sites and web apps, built and handed over with docs.' },
        { label: '3D Motion', slug: '3d-motion', about: 'Product renders and real time scenes for the web.' },
        { label: 'Design Systems', slug: 'design-systems', about: 'Token pipelines and component libraries.' },
      ],
    },
    {
      label: 'Studio Life',
      slug: 'studio-life',
      about: 'How the team works.',
      children: [
        { label: 'Team', slug: 'team', about: 'Designers, engineers and producers, all remote first.' },
        { label: 'Process', slug: 'process', about: 'Discovery, sprint, build and launch, with a review at the end of each stage.' },
      ],
    },
  ],
};

// Crumb links may only be in-page hashes or relative paths, never javascript:, data: or other hosts.
export function isSafeHref(url) {
  const value = String(url ?? '').trim();
  return value !== '' && !value.startsWith('//') && !/^[a-z][a-z0-9+.-]*:/i.test(value);
}

// Turns "#/case-studies/vortex-ai" into the matching tree nodes, or null when a slug is unknown.
export function resolvePath(tree, hash) {
  const slugs = String(hash ?? '').replace(/^#\/?/, '').split('/').filter(Boolean);
  const nodes = [];
  let node = tree;
  for (const slug of slugs) {
    node = node.children?.find((child) => child.slug === slug);
    if (!node) return null;
    nodes.push(node);
  }
  return nodes;
}

const sameTrail = (a, b) => a.length === b.length && a.every((crumb, i) => crumb.url === b[i].url);

export class AgencyStudioBreadcrumbNav {
  constructor({ rootLabel = 'Studio', rootUrl = '#/', stackLimit = 12, doc = globalThis.document, onChange = null } = {}) {
    this.root = { segment: rootLabel, url: rootUrl };
    this.crumbs = [];
    this.stack = [];
    this.stackLimit = stackLimit;
    this.doc = doc;
    this.onChange = onChange;
  }

  get path() {
    return [this.root, ...this.crumbs];
  }

  get current() {
    return this.path.at(-1);
  }

  get depth() {
    return this.crumbs.length;
  }

  // Opens a child page. A url that is already on the trail (or the root) cuts the trail back to it.
  // Returns the new current crumb, or null when the segment or url is not usable.
  pushRoute(segment, url) {
    const label = String(segment ?? '').trim().slice(0, 48);
    const href = String(url ?? '').trim();
    if (!label || !isSafeHref(href)) return null;
    if (href === this.root.url) return this.#move([], 'push');
    const at = this.crumbs.findIndex((crumb) => crumb.url === href);
    const next = at === -1 ? [...this.crumbs, { segment: label, url: href }] : this.crumbs.slice(0, at + 1);
    return this.#move(next, 'push');
  }

  // Goes up to the parent and returns the crumb that was left, or null at the root.
  popRoute() {
    if (!this.crumbs.length) return null;
    const left = this.current;
    this.#move(this.crumbs.slice(0, -1), 'pop');
    return left;
  }

  // Jumps to a crumb by its position in path (0 is the root).
  jumpTo(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.path.length) return null;
    return this.#move(this.crumbs.slice(0, index), 'jump');
  }

  // Undoes the last move, whatever it was (push, pop or jump). Returns false when the stack is empty.
  goBack() {
    const previous = this.stack.pop();
    if (!previous) return false;
    this.crumbs = previous;
    this.#emit('back');
    return true;
  }

  // Sets the trail without touching the back stack, e.g. when restoring a deep link on load.
  restore(crumbs) {
    this.crumbs = (crumbs ?? [])
      .filter((crumb) => String(crumb?.segment ?? '').trim() && isSafeHref(crumb.url))
      .map((crumb) => ({ segment: String(crumb.segment).trim().slice(0, 48), url: String(crumb.url).trim() }));
    this.#emit('restore');
    return this.current;
  }

  // Builds <ol class="crumbs">. The root gets a home icon, the last crumb gets aria-current="page",
  // and on trails longer than three the middle crumbs are marked so narrow screens can fold them.
  renderTrail() {
    if (!this.doc) return null;
    const make = (tag, className, text) => {
      const el = this.doc.createElement(tag);
      if (className) el.className = className;
      if (text !== undefined) el.textContent = text;
      return el;
    };
    const path = this.path;
    const foldable = path.length > 3;
    const list = make('ol', 'crumbs');
    path.forEach((crumb, index) => {
      const last = index === path.length - 1;
      const middle = foldable && index > 0 && index < path.length - 2;
      const item = make('li', ['crumb', index === 0 && 'crumb-root', middle && 'is-middle', last && 'is-current'].filter(Boolean).join(' '));
      const link = make('a', 'crumb-link');
      link.setAttribute('href', crumb.url);
      link.setAttribute('data-index', String(index));
      if (index === 0) {
        const icon = make('span', 'home-icon');
        icon.setAttribute('aria-hidden', 'true');
        link.append(icon);
      }
      link.append(make('span', 'crumb-text', crumb.segment));
      if (last) link.setAttribute('aria-current', 'page');
      item.append(link);
      list.append(item);
      if (index === 0 && foldable) {
        const hidden = path.length - 3;
        const fold = make('li', 'crumb crumb-fold');
        const button = make('button', 'fold-btn', '...');
        button.setAttribute('type', 'button');
        button.setAttribute('aria-expanded', 'false');
        button.setAttribute('aria-label', `Show ${hidden} more ${hidden === 1 ? 'level' : 'levels'}`);
        fold.append(button);
        list.append(fold);
      }
    });
    return list;
  }

  #move(next, reason) {
    if (sameTrail(next, this.crumbs)) return this.current;
    this.stack = [...this.stack, this.crumbs].slice(-this.stackLimit);
    this.crumbs = next;
    this.#emit(reason);
    return this.current;
  }

  #emit(reason) {
    this.onChange?.({ reason, current: this.current, depth: this.depth, canGoBack: this.stack.length > 0 });
  }
}

function initExplorer() {
  const $ = (id) => document.getElementById(id);
  const navEl = $('crumbTrail');
  if (!navEl) return;
  const heading = $('pageTitle');
  let ready = false;

  const nodeFor = (url) => resolvePath(STUDIO_TREE, url)?.at(-1) ?? STUDIO_TREE;

  const renderStack = () => {
    const entries = nav.stack.slice().reverse();
    $('stackList').replaceChildren(...entries.map((crumbs, i) => {
      const li = document.createElement('li');
      li.textContent = [nav.root.segment, ...crumbs.map((crumb) => crumb.segment)].join(' / ');
      if (i === 0) li.className = 'is-next';
      return li;
    }));
    $('stackEmpty').hidden = entries.length > 0;
    $('stackCount').textContent = String(entries.length);
  };

  const renderPage = () => {
    const node = nodeFor(nav.current.url);
    heading.textContent = node.label;
    $('pageAbout').textContent = node.about;
    $('pageDepth').textContent = nav.depth === 0 ? 'Root' : `Depth ${nav.depth}`;
    const children = node.children ?? [];
    $('childGrid').replaceChildren(...children.map((child) => {
      const li = document.createElement('li');
      const link = document.createElement('a');
      link.className = 'tile';
      link.href = `${nav.current.url.replace(/\/$/, '')}/${child.slug}`;
      link.dataset.label = child.label;
      const name = document.createElement('strong');
      name.textContent = child.label;
      const about = document.createElement('span');
      about.textContent = child.about;
      const count = document.createElement('em');
      count.textContent = child.children ? `${child.children.length} inside` : 'Page';
      link.append(name, about, count);
      li.append(link);
      return li;
    }));
    $('leafNote').hidden = children.length > 0;
    $('backBtn').disabled = nav.stack.length === 0;
    $('upBtn').disabled = nav.depth === 0;
    renderStack();
  };

  const nav = new AgencyStudioBreadcrumbNav({
    onChange: ({ reason, current, depth }) => {
      navEl.replaceChildren(nav.renderTrail());
      renderPage();
      if (!ready) return;
      history.replaceState(null, '', current.url);
      const where = depth === 0 ? 'the studio root' : `${current.segment}, depth ${depth}`;
      $('navStatus').textContent = reason === 'back' ? `Went back to ${where}.` : `Opened ${where}.`;
      heading.focus();
    },
  });

  navEl.addEventListener('click', (event) => {
    const fold = event.target.closest('.fold-btn');
    if (fold) {
      navEl.querySelector('.crumbs')?.classList.add('is-expanded');
      fold.setAttribute('aria-expanded', 'true');
      navEl.querySelector('.is-middle a')?.focus();
      return;
    }
    const link = event.target.closest('a[data-index]');
    if (!link) return;
    event.preventDefault();
    if (link.getAttribute('aria-current') !== 'page') nav.jumpTo(Number(link.dataset.index));
  });

  $('childGrid').addEventListener('click', (event) => {
    const tile = event.target.closest('a.tile');
    if (!tile) return;
    event.preventDefault();
    nav.pushRoute(tile.dataset.label, tile.getAttribute('href'));
  });

  $('backBtn').addEventListener('click', () => nav.goBack());
  $('upBtn').addEventListener('click', () => nav.popRoute());

  const nodes = resolvePath(STUDIO_TREE, location.hash) ?? [];
  nav.restore(nodes.map((node, i) => ({
    segment: node.label,
    url: `#/${nodes.slice(0, i + 1).map((n) => n.slug).join('/')}`,
  })));
  ready = true;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initExplorer);
  else initExplorer();
}
