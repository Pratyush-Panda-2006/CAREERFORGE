import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DocsPortalBreadcrumbNav, HOME } from './breadcrumbs-navigator.js';

const API = ['API reference', '#/api'];
const AGENTS = ['Agents', '#/api/agents'];
const DISPATCH = ['Dispatch agent task', '#/api/agents/dispatch'];
const urls = (nav) => nav.stack.map((crumb) => crumb.url);
const route = (segment, url) => ({ segment, url });
const HOME_ROUTE = route(HOME.segment, HOME.url);

// Just enough of the DOM for renderTrail(): createElement, append, setAttribute, replaceChildren.
function fakeList() {
  const doc = {
    createElement: (tag) => ({
      tag,
      attrs: {},
      children: [],
      setAttribute(name, value) { this.attrs[name] = value; },
      append(...nodes) { this.children.push(...nodes); },
    }),
  };
  return { ownerDocument: doc, children: [], replaceChildren(...nodes) { this.children = nodes; } };
}

describe('DocsPortalBreadcrumbNav', () => {
  it('starts at the docs home, which popRoute never removes', () => {
    const nav = new DocsPortalBreadcrumbNav();
    assert.deepEqual(nav.stack, [HOME]);
    assert.equal(nav.depth, 0);
    assert.equal(nav.popRoute(), null);
    assert.equal(nav.depth, 0);
  });

  it('pushRoute adds levels and skips blanks and repeats of the current page', () => {
    const nav = new DocsPortalBreadcrumbNav();
    assert.equal(nav.pushRoute(...API), true);
    assert.equal(nav.pushRoute(...AGENTS), true);
    assert.equal(nav.pushRoute('Agents again', '#/api/agents'), false);
    assert.equal(nav.pushRoute('', '#/x'), false);
    assert.equal(nav.pushRoute('No url', '  '), false);
    assert.equal(nav.depth, 2);
    assert.deepEqual(nav.current, { segment: 'Agents', url: '#/api/agents' });
  });

  it('popRoute goes up one level and returns the page it left', () => {
    const nav = new DocsPortalBreadcrumbNav();
    nav.pushRoute(...API);
    nav.pushRoute(...AGENTS);
    assert.deepEqual(nav.popRoute(), { segment: 'Agents', url: '#/api/agents' });
    assert.deepEqual(urls(nav), ['#/', '#/api']);
  });

  it('goTo jumps back to a parent crumb and clamps out of range depths', () => {
    const nav = new DocsPortalBreadcrumbNav();
    [API, AGENTS, DISPATCH].forEach((route) => nav.pushRoute(...route));
    assert.equal(nav.goTo(1), 2);
    assert.deepEqual(urls(nav), ['#/', '#/api']);
    assert.equal(nav.goTo(9), 0, 'deeper than the trail does nothing');
    assert.equal(nav.goTo(-3), 1, 'negative goes home');
    assert.equal(nav.depth, 0);
  });

  it('followPath keeps the shared start and swaps the rest', () => {
    const nav = new DocsPortalBreadcrumbNav();
    nav.followPath([HOME_ROUTE, route(...API), route(...AGENTS), route(...DISPATCH)]);
    assert.deepEqual(urls(nav), ['#/', '#/api', '#/api/agents', '#/api/agents/dispatch']);
    nav.followPath([HOME_ROUTE, route(...API), route('Models', '#/api/models')]);
    assert.deepEqual(urls(nav), ['#/', '#/api', '#/api/models']);
    nav.followPath([HOME_ROUTE]);
    assert.deepEqual(urls(nav), ['#/']);
  });

  it('history keeps the newest page first, once each, up to the limit, without in-between levels', () => {
    const nav = new DocsPortalBreadcrumbNav({ historyLimit: 3 });
    nav.followPath([HOME_ROUTE, route(...API), route(...AGENTS), route(...DISPATCH)]);
    assert.deepEqual(nav.getHistory().map((h) => h.url), ['#/api/agents/dispatch'], 'one entry for a deep link');
    assert.deepEqual(nav.getHistory()[0].trail, ['Docs', 'API reference', 'Agents', 'Dispatch agent task']);
    nav.popRoute();
    nav.pushRoute('Task status', '#/api/agents/status');
    nav.popRoute();
    assert.deepEqual(nav.getHistory().map((h) => h.url), ['#/api/agents', '#/api/agents/status', '#/api/agents/dispatch']);
    nav.goTo(0);
    assert.deepEqual(nav.getHistory().map((h) => h.url), ['#/', '#/api/agents', '#/api/agents/status']);
    nav.getHistory()[0].trail.push('changed');
    assert.deepEqual(nav.history[0].trail, ['Docs'], 'getHistory returns copies');
  });

  it('renderTrail returns crumbs and builds one link per crumb with aria-current on the last', () => {
    const list = fakeList();
    const nav = new DocsPortalBreadcrumbNav({ list });
    nav.pushRoute(...API);
    nav.pushRoute('<img src=x onerror=alert(1)>', '#/api/odd');
    const crumbs = nav.renderTrail();
    assert.deepEqual(crumbs.map((c) => [c.depth, c.current]), [[0, false], [1, false], [2, true]]);
    const links = list.children.map((li) => li.children[0]);
    assert.equal(list.children.length, 3);
    assert.equal(links[0].className, 'bc-link bc-home');
    assert.equal(links[1].href, '#/api');
    assert.equal(links[2].textContent, '<img src=x onerror=alert(1)>', 'labels go in as text');
    assert.deepEqual(links.map((a) => a.attrs['aria-current'] ?? null), [null, null, 'page']);
    assert.equal(new DocsPortalBreadcrumbNav().renderTrail().length, 1, 'works without a list');
  });
});
