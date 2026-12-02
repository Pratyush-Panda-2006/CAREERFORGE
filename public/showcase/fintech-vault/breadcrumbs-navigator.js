// Breadcrumb trail and recent-view history for ApexVault. The class keeps the trail
// and history as plain data; renderTrail only needs a list element to draw into.

const cleanCrumb = (segment, url) => {
  const name = String(segment ?? '').trim();
  const href = String(url ?? '').trim();
  return name && href ? { segment: name, url: href } : null;
};

export class FintechVaultBreadcrumbNav {
  constructor({ home = { segment: 'Home', url: '#/' }, historyLimit = 6 } = {}) {
    this.home = cleanCrumb(home.segment, home.url);
    if (!this.home) throw new TypeError('The home crumb needs a segment and a url.');
    this.historyLimit = historyLimit;
    this.trail = [this.home];
    this.history = [];
    this.visit();
  }

  get current() {
    return this.trail[this.trail.length - 1];
  }

  // Adds a level below the current page. A url that is already on the trail jumps
  // back to it instead, so the same page never shows up twice.
  pushRoute(segment, url) {
    const crumb = cleanCrumb(segment, url);
    if (!crumb) return null;
    const existing = this.trail.findIndex((item) => item.url === crumb.url);
    this.trail = existing >= 0 ? this.trail.slice(0, existing + 1) : [...this.trail, crumb];
    this.visit();
    return this.current;
  }

  // Goes up one level and returns the crumb that was left, or null at the home page.
  popRoute() {
    if (this.trail.length === 1) return null;
    const left = this.current;
    this.trail = this.trail.slice(0, -1);
    this.visit();
    return left;
  }

  // Replaces the whole trail, for jumps to an unrelated branch (history list, browser back).
  // The home crumb always stays first.
  restore(crumbs) {
    const rest = (Array.isArray(crumbs) ? crumbs : [])
      .map((item) => cleanCrumb(item?.segment, item?.url))
      .filter((item) => item && item.url !== this.home.url);
    this.trail = [this.home, ...rest];
    this.visit();
    return this.current;
  }

  // Newest first, each page once. Keeps a copy of the trail so a page can be reopened later.
  visit() {
    const page = this.current;
    const entry = { ...page, trail: this.trail.map((item) => ({ ...item })) };
    this.history = [entry, ...this.history.filter((item) => item.url !== page.url)].slice(0, this.historyLimit);
  }

  // Draws the trail as list items: links for the parents, and the current page as
  // plain text with aria-current="page". Chevrons come from CSS so they are not read out.
  renderTrail(list) {
    const doc = list.ownerDocument;
    const items = this.trail.map((crumb, index) => {
      const item = doc.createElement('li');
      const isCurrent = index === this.trail.length - 1;
      const node = doc.createElement(isCurrent ? 'span' : 'a');
      if (isCurrent) {
        node.setAttribute('aria-current', 'page');
        node.className = 'crumb current';
      } else {
        node.setAttribute('href', crumb.url);
        node.className = 'crumb';
      }
      if (index === 0) {
        const icon = doc.createElement('span');
        icon.className = 'home-icon';
        icon.setAttribute('aria-hidden', 'true');
        node.append(icon);
      }
      node.append(crumb.segment);
      item.append(node);
      return item;
    });
    list.replaceChildren(...items);
    return items.length;
  }
}

if (typeof document !== 'undefined') {
  const SITE = {
    segment: 'Home', about: 'Your vault at a glance. Pick a section to go deeper.',
    children: [
      { segment: 'Accounts', slug: 'accounts', about: 'Cash accounts held in the vault.', children: [
        { segment: 'Everyday checking', slug: 'checking', about: 'Balance, statements and bills for the checking account.', children: [
          { segment: 'Statements', slug: 'statements', about: 'Monthly statements, newest first.', children: [
            { segment: 'November 2026', slug: '2026-11' },
            { segment: 'October 2026', slug: '2026-10' },
          ] },
          { segment: 'Scheduled payments', slug: 'scheduled' },
        ] },
        { segment: 'Savings vault', slug: 'savings', about: 'Goal based savings stashes.', children: [
          { segment: 'Emergency fund goal', slug: 'emergency-fund' },
        ] },
      ] },
      { segment: 'Investments', slug: 'investments', about: 'Projections and recurring investment plans.', children: [
        { segment: 'Growth simulator', slug: 'growth' },
        { segment: 'DCA plans', slug: 'dca', about: 'Dollar cost averaging plans.', children: [
          { segment: 'Monthly index plan', slug: 'monthly-index' },
        ] },
      ] },
      { segment: 'Cards', slug: 'cards', about: 'Physical and virtual cards.', children: [
        { segment: 'Virtual card', slug: 'virtual', about: 'Card details and controls.', children: [
          { segment: 'Spending limits', slug: 'limits' },
        ] },
      ] },
      { segment: 'Settings', slug: 'settings', about: 'Profile and security settings.', children: [
        { segment: 'Security', slug: 'security', about: 'Sign in and device protection.', children: [
          { segment: 'Two-factor login', slug: 'two-factor' },
        ] },
      ] },
    ],
  };

  // Flattens the site map into url -> { segment, url, about, parent, children }.
  const pages = new Map();
  const index = (node, parent) => {
    const url = !parent ? '#/' : parent.url === '#/' ? `#/${node.slug}` : `${parent.url}/${node.slug}`;
    const page = { segment: node.segment, url, about: node.about, parent: parent?.url ?? null, children: [] };
    pages.set(url, page);
    page.children = (node.children ?? []).map((child) => index(child, page));
    return page;
  };
  index(SITE, null);

  const pathTo = (url) => {
    const path = [];
    for (let page = pages.get(url); page; page = pages.get(page.parent)) path.unshift({ segment: page.segment, url: page.url });
    return path;
  };

  const $ = (id) => document.getElementById(id);
  const nav = new FintechVaultBreadcrumbNav({ home: { segment: 'Home', url: '#/' } });

  const render = () => {
    const page = pages.get(nav.current.url);
    nav.renderTrail($('bc-trail'));
    $('bc-title').textContent = page.segment;
    $('bc-about').textContent = page.about ?? `Demo page for ${page.segment}. Use the trail above to go back up.`;
    $('bc-children-block').hidden = !page.children.length;
    $('bc-children').replaceChildren(...page.children.map((child) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = child.url;
      link.textContent = child.segment;
      item.append(link);
      return item;
    }));
    const parent = pages.get(page.parent);
    $('bc-up').disabled = !parent;
    $('bc-up').textContent = parent ? `Up to ${parent.segment}` : 'Already at Home';
    const recent = nav.history.filter((entry) => entry.url !== nav.current.url);
    $('bc-recent-empty').hidden = recent.length > 0;
    $('bc-recent').replaceChildren(...recent.map((entry) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = entry.url;
      link.textContent = entry.trail.map((crumb) => crumb.segment).join(' / ');
      item.append(link);
      return item;
    }));
  };

  // Every link on the page is a plain hash link, so browser back and forward work too.
  const go = (url, { focus = true } = {}) => {
    let target = url;
    $('bc-status').textContent = '';
    if (!pages.has(target)) {
      $('bc-status').textContent = 'That page does not exist, so you are back at Home.';
      target = '#/';
      window.history.replaceState(null, '', target);
    }
    const page = pages.get(target);
    if (target === nav.current.url) {
      // Already here.
    } else if (target === nav.trail.at(-2)?.url) {
      nav.popRoute();
    } else if (page.parent === nav.current.url || nav.trail.some((crumb) => crumb.url === target)) {
      nav.pushRoute(page.segment, page.url);
    } else {
      nav.restore(pathTo(target));
    }
    render();
    if (focus) $('bc-title').focus();
  };

  $('bc-up').addEventListener('click', () => {
    const parent = pages.get(nav.current.url).parent;
    if (parent) window.location.hash = parent;
  });
  window.addEventListener('hashchange', () => go(window.location.hash || '#/'));
  go(window.location.hash || '#/', { focus: false });
}
