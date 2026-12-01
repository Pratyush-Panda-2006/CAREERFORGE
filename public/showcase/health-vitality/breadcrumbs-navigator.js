// VitalityAI health record navigator: breadcrumb trail plus a back stack of recent views.
// The class only holds state. renderTrail() turns the trail into <li> items for a
// <nav aria-label="Breadcrumb"><ol>, with aria-current="page" on the last one.

const sameCrumb = ({ segment, url }) => ({ segment, url });
const isCrumb = (crumb) => typeof crumb?.segment === 'string' && typeof crumb?.url === 'string';

export class HealthVitalityBreadcrumbNav {
  constructor({ home = { segment: 'Dashboard', url: '#/' }, historyLimit = 10, onChange = () => {} } = {}) {
    this.home = sameCrumb(home);
    this.historyLimit = historyLimit;
    this.onChange = onChange;
    this.trail = [{ ...this.home }];
    // Earlier locations, oldest first. Each entry is a whole trail so it can be reopened as it was.
    this.backStack = [];
  }

  get current() {
    return this.trail[this.trail.length - 1];
  }

  get depth() {
    return this.trail.length - 1;
  }

  // Goes one level below the current page. If the url is already on the trail
  // (a parent crumb), the trail is cut back to it instead of growing a duplicate.
  pushRoute(segment, url) {
    const name = typeof segment === 'string' ? segment.trim() : '';
    const href = typeof url === 'string' ? url.trim() : '';
    if (!name || !href) throw new TypeError('pushRoute(segment, url) needs a segment name and a url.');
    if (href === this.current.url) return this.current;
    const at = this.trail.findIndex((crumb) => crumb.url === href);
    const next = at >= 0 ? this.trail.slice(0, at + 1) : [...this.trail, { segment: name, url: href }];
    this.moveTo(next, at >= 0 ? 'jump' : 'push');
    return this.current;
  }

  // Up one level. Returns the crumb that was left, or null when already on the dashboard.
  popRoute() {
    if (this.depth === 0) return null;
    const left = this.current;
    this.moveTo(this.trail.slice(0, -1), 'pop');
    return left;
  }

  // Opens a whole trail at once (a deep link or a recent view). It has to start at home.
  openTrail(trail) {
    if (!Array.isArray(trail) || !trail.length || !trail.every(isCrumb)) return false;
    if (trail[0].url !== this.home.url) return false;
    if (trail[trail.length - 1].url === this.current.url) return false;
    this.moveTo(trail.map(sameCrumb), 'open');
    return true;
  }

  // Returns to the page viewed before this one. That is not always the parent:
  // after jumping from Sleep to Biomarkers, back goes to Sleep.
  goBack() {
    const previous = this.backStack.pop();
    if (!previous) return false;
    this.trail = previous;
    this.onChange({ action: 'back', current: this.current, trail: this.trail });
    return true;
  }

  peekBack() {
    const previous = this.backStack[this.backStack.length - 1];
    return previous ? previous[previous.length - 1] : null;
  }

  // Pages from the back stack, newest first, each listed once, not counting the page you are on.
  recentViews(limit = 5) {
    const seen = new Set([this.current.url]);
    const views = [];
    for (let i = this.backStack.length - 1; i >= 0 && views.length < limit; i -= 1) {
      const trail = this.backStack[i];
      const page = trail[trail.length - 1];
      if (seen.has(page.url)) continue;
      seen.add(page.url);
      views.push({ ...page, trail: trail.map(sameCrumb) });
    }
    return views;
  }

  clearHistory() {
    this.backStack = [];
    this.onChange({ action: 'clear', current: this.current, trail: this.trail });
  }

  moveTo(trail, action) {
    this.backStack = [...this.backStack, this.trail].slice(-this.historyLimit);
    this.trail = trail;
    this.onChange({ action, current: this.current, trail: this.trail });
  }

  // Fills `list` (an <ol>) when one is passed, and always returns the plain crumb model.
  renderTrail(list) {
    const last = this.trail.length - 1;
    const model = this.trail.map((crumb, index) => ({
      ...crumb, index, isHome: index === 0, isCurrent: index === last,
    }));
    if (!list) return model;

    const doc = list.ownerDocument;
    list.replaceChildren(...model.map((crumb) => {
      const item = doc.createElement('li');
      item.className = 'bc-item';
      const el = doc.createElement(crumb.isCurrent ? 'span' : 'a');
      el.className = crumb.isCurrent ? 'bc-pill' : 'bc-link';
      if (crumb.isCurrent) {
        el.setAttribute('aria-current', 'page');
      } else {
        el.setAttribute('href', crumb.url);
        el.addEventListener('click', (event) => {
          event.preventDefault();
          this.pushRoute(crumb.segment, crumb.url);
        });
      }
      const label = doc.createElement('span');
      label.textContent = crumb.segment;
      if (crumb.isHome) {
        el.classList.add('bc-home');
        label.className = 'bc-home-label';
        el.append(homeIcon(doc));
      }
      el.append(label);
      item.append(el);
      return item;
    }));
    return model;
  }
}

function homeIcon(doc) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = doc.createElementNS(ns, 'path');
  // A house with a small heart for a door.
  path.setAttribute('d', 'M3 11 12 3.5 21 11M5.5 9v11h13V9M12 17.5l-2.4-2.3a1.5 1.5 0 0 1 2.4-1.8 1.5 1.5 0 0 1 2.4 1.8Z');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.8');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

// Sections of the demo health record. Urls come from the ids, e.g. #/sleep/sleep-stages.
export const RECORD_TREE = {
  id: '',
  name: 'Dashboard',
  info: 'Your longevity overview: biomarkers, sleep, activity and nutrition in one place.',
  children: [
    {
      id: 'biomarkers',
      name: 'Biomarkers',
      info: 'Lab results grouped by what they tell you about.',
      children: [
        {
          id: 'metabolic-panel',
          name: 'Metabolic panel',
          info: 'Markers of how your body handles sugar and fat.',
          children: [
            { id: 'fasting-glucose', name: 'Fasting glucose', info: 'Blood sugar after at least 8 hours without food.' },
            { id: 'hba1c', name: 'HbA1c', info: 'Average blood sugar over roughly the last two to three months.' },
            { id: 'lipid-profile', name: 'Lipid profile', info: 'Total, LDL and HDL cholesterol plus triglycerides.' },
          ],
        },
        {
          id: 'inflammation',
          name: 'Inflammation',
          info: 'Markers that rise with ongoing, low level inflammation.',
          children: [
            { id: 'hs-crp', name: 'hs-CRP', info: 'High sensitivity C-reactive protein, a general inflammation marker.' },
          ],
        },
      ],
    },
    {
      id: 'sleep',
      name: 'Sleep',
      info: 'How long and how well you sleep, night by night.',
      children: [
        {
          id: 'sleep-stages',
          name: 'Sleep stages',
          info: 'Time spent in light, deep and REM sleep.',
          children: [
            { id: 'deep-sleep', name: 'Deep sleep', info: 'The slow wave stage, mostly in the first half of the night.' },
            { id: 'rem-sleep', name: 'REM sleep', info: 'The dreaming stage, longer in the early morning cycles.' },
          ],
        },
        { id: 'sleep-schedule', name: 'Sleep schedule', info: 'Bedtime and wake time consistency across the week.' },
      ],
    },
    {
      id: 'activity',
      name: 'Activity',
      info: 'Movement through the day and in workouts.',
      children: [
        { id: 'heart-rate-zones', name: 'Heart rate zones', info: 'Minutes spent in each training zone this week.' },
        { id: 'daily-steps', name: 'Daily steps', info: 'Step count per day with a 7 day average.' },
      ],
    },
    {
      id: 'nutrition',
      name: 'Nutrition',
      info: 'What you eat and drink.',
      children: [
        { id: 'hydration', name: 'Hydration', info: 'Glasses of water logged per day.' },
        { id: 'meal-plan', name: 'Meal plan', info: 'This week\'s planned meals and protein target.' },
      ],
    },
  ],
};

export const childUrl = (url, id) => `${url}${url.endsWith('/') ? '' : '/'}${id}`;

// url -> { node, trail } for every section, so a hash can be turned back into a full trail.
export function indexTree(tree) {
  const index = new Map();
  const walk = (node, parentTrail, url) => {
    const trail = [...parentTrail, { segment: node.name, url }];
    index.set(url, { node, trail });
    (node.children ?? []).forEach((child) => walk(child, trail, childUrl(url, child.id)));
  };
  walk(tree, [], '#/');
  return index;
}

function mount(root) {
  const $ = (id) => root.querySelector(`#${id}`);
  const index = indexTree(RECORD_TREE);
  const trailList = $('bc-trail');
  const title = $('bc-title');
  const sections = $('bc-sections');
  const upButton = $('bc-up');
  const backButton = $('bc-back-view');
  const recentList = $('bc-recent');
  let ready = false;

  const nav = new HealthVitalityBreadcrumbNav({
    home: { segment: RECORD_TREE.name, url: '#/' },
    onChange: ({ action }) => {
      render();
      // The control that was used may have been re-rendered away, so focus goes to the new title.
      if (ready && action !== 'clear') title.focus();
    },
  });

  const button = (className, ...content) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = className;
    el.append(...content);
    return el;
  };

  function render() {
    $('bc-status').textContent = '';
    const { url } = nav.current;
    const { node } = index.get(url);
    nav.renderTrail(trailList);
    title.textContent = node.name;
    $('bc-info').textContent = node.info;
    $('bc-depth').textContent = nav.depth === 0 ? 'Home' : `Level ${nav.depth} of 3`;
    upButton.disabled = nav.depth === 0;

    const previous = nav.peekBack();
    backButton.disabled = !previous;
    backButton.textContent = previous ? `Back to ${previous.segment}` : 'Back';

    const kids = node.children ?? [];
    $('bc-sections-label').hidden = kids.length === 0;
    $('bc-leaf').hidden = kids.length > 0;
    sections.replaceChildren(...kids.map((child) => {
      const li = document.createElement('li');
      const open = button('bc-section', child.name);
      open.addEventListener('click', () => nav.pushRoute(child.name, childUrl(url, child.id)));
      li.append(open);
      return li;
    }));

    const views = nav.recentViews();
    $('bc-recent-empty').hidden = views.length > 0;
    recentList.replaceChildren(...views.map((view) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'bc-recent-name';
      name.textContent = view.segment;
      const path = document.createElement('span');
      path.className = 'bc-recent-path';
      // The leading space keeps the button's accessible name from running the two parts together.
      const parents = view.trail.slice(0, -1).map((crumb) => crumb.segment);
      path.textContent = parents.length ? ` in ${parents.join(' / ')}` : ' start page';
      const open = button('bc-recent-btn', name, path);
      open.addEventListener('click', () => nav.openTrail(view.trail));
      li.append(open);
      return li;
    }));

    // Keep the address bar in step without adding a browser history entry per click.
    if (window.location.hash !== url) history.replaceState(null, '', url);
  }

  upButton.addEventListener('click', () => nav.popRoute());
  backButton.addEventListener('click', () => nav.goBack());
  $('bc-clear').addEventListener('click', () => {
    nav.clearHistory();
    $('bc-status').textContent = 'Recent views cleared.';
  });

  // Deep links and hand-edited urls. An unknown section leaves you where you are.
  const openFromHash = () => {
    const entry = index.get(window.location.hash || '#/');
    if (entry) return nav.openTrail(entry.trail);
    history.replaceState(null, '', nav.current.url);
    return false;
  };
  window.addEventListener('hashchange', openFromHash);
  openFromHash();
  // A deep link is the first page of the visit, so there is nothing to go back to yet.
  // clearHistory() also does the first render.
  nav.clearHistory();
  ready = true;
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-breadcrumbs]');
  if (root) mount(root);
}
