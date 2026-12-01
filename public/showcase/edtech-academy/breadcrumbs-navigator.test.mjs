import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EdtechAcademyBreadcrumbNav, HOME, lookupPath } from './breadcrumbs-navigator.js';

const PATH = ['AI Infrastructure path', '#/ai-infra'];
const COURSE = ['LLM Inference Architecture', '#/ai-infra/llm-inference'];
const WEEK = ['Week 3: PagedAttention', '#/ai-infra/llm-inference/week-3'];
const LAB = ['Lab 3.2: Block table allocator', '#/ai-infra/llm-inference/week-3/lab-3-2'];
const r = ([segment, url]) => ({ segment, url });
const urls = (nav) => nav.routes.map((route) => route.url);
const historyUrls = (nav) => nav.getHistory().map((entry) => entry.url);
const deep = () => [{ ...HOME }, r(PATH), r(COURSE), r(WEEK), r(LAB)];

// Just enough DOM for renderTrail(): elements with children, attributes, listeners, focus.
function fakeList() {
  const make = (tag) => ({
    tag,
    attrs: {},
    children: [],
    listeners: {},
    focused: false,
    setAttribute(name, value) { this.attrs[name] = value; },
    append(...nodes) { this.children.push(...nodes); },
    addEventListener(type, fn) { this.listeners[type] = fn; },
    querySelector(selector) { return this.children.find((child) => child.tag === selector) ?? null; },
    focus() { this.focused = true; },
  });
  return { ownerDocument: { createElement: make }, children: [], replaceChildren(...nodes) { this.children = nodes; } };
}

describe('EdtechAcademyBreadcrumbNav', () => {
  it('starts at the Academy home, which popRoute never removes', () => {
    const nav = new EdtechAcademyBreadcrumbNav();
    assert.deepEqual(nav.routes, [{ ...HOME }]);
    assert.equal(nav.popRoute(), null);
    assert.equal(nav.depth, 0);
    assert.deepEqual(nav.getHistory(), []);
  });

  it('pushRoute opens a level and refuses blanks or the page you are on', () => {
    const nav = new EdtechAcademyBreadcrumbNav();
    assert.equal(nav.pushRoute(...COURSE), true);
    assert.equal(nav.pushRoute(` ${WEEK[0]} `, ` ${WEEK[1]} `), true);
    assert.equal(nav.pushRoute('Same week', WEEK[1]), false);
    assert.equal(nav.pushRoute('', '#/x'), false);
    assert.equal(nav.pushRoute('No link', ''), false);
    assert.deepEqual(nav.current, r(WEEK), 'values are trimmed');
    assert.equal(nav.depth, 2);
  });

  it('popRoute closes one level and returns it; goToLevel jumps and clamps', () => {
    const nav = new EdtechAcademyBreadcrumbNav();
    [COURSE, WEEK, LAB].forEach((route) => nav.pushRoute(...route));
    assert.deepEqual(nav.popRoute(), r(LAB));
    assert.deepEqual(urls(nav), ['#/', '#/ai-infra/llm-inference', '#/ai-infra/llm-inference/week-3']);
    assert.equal(nav.goToLevel(5), 0, 'past the end does nothing');
    assert.equal(nav.goToLevel(1), 1);
    assert.equal(nav.goToLevel(-2), 1, 'negative means home');
    assert.equal(nav.goToLevel('nope'), 0);
    assert.equal(nav.depth, 0);
  });

  it('setTrail keeps the shared start, replaces the rest and says if it changed', () => {
    const nav = new EdtechAcademyBreadcrumbNav();
    assert.equal(nav.setTrail([{ ...HOME }, r(COURSE), r(WEEK), r(LAB)]), true);
    assert.equal(nav.setTrail([{ ...HOME }, r(COURSE), r(WEEK), r(LAB)]), false);
    assert.equal(nav.setTrail([{ ...HOME }, r(COURSE), { segment: 'Week 6: Quantization', url: '#/ai-infra/llm-inference/week-6' }]), true);
    assert.deepEqual(urls(nav), ['#/', '#/ai-infra/llm-inference', '#/ai-infra/llm-inference/week-6']);
    assert.equal(nav.setTrail([{ ...HOME }, { segment: ' ', url: '#/x' }, undefined]), true);
    assert.deepEqual(urls(nav), ['#/']);
  });

  it('history is newest first, one entry per page, capped, and only logs where you land', () => {
    const nav = new EdtechAcademyBreadcrumbNav({ historySize: 3 });
    nav.setTrail([{ ...HOME }, r(COURSE), r(WEEK), r(LAB)]);
    assert.deepEqual(historyUrls(nav), [LAB[1]]);
    assert.deepEqual(nav.getHistory()[0].path, ['Academy', 'LLM Inference Architecture', 'Week 3: PagedAttention']);
    nav.popRoute();
    nav.pushRoute('Lesson 3.1: Why the KV cache fragments', '#/ai-infra/llm-inference/week-3/lesson-3-1');
    nav.popRoute();
    assert.deepEqual(historyUrls(nav), [WEEK[1], '#/ai-infra/llm-inference/week-3/lesson-3-1', LAB[1]]);
    nav.goToLevel(0);
    assert.deepEqual(historyUrls(nav), ['#/', WEEK[1], '#/ai-infra/llm-inference/week-3/lesson-3-1']);
    nav.getHistory()[1].path.push('edited');
    assert.deepEqual(nav.history[1].path, ['Academy', 'LLM Inference Architecture'], 'getHistory returns copies');
  });

  it('folds the middle of a deep trail only when compact, and expand() unfolds it until the next move', () => {
    const nav = new EdtechAcademyBreadcrumbNav();
    nav.setTrail(deep());
    assert.equal(nav.hiddenCount(), 0, 'wide screens show everything');
    nav.compact = true;
    assert.equal(nav.hiddenCount(), 2);
    assert.deepEqual(nav.renderTrail().map((item) => item.kind === 'more' ? `more:${item.count}` : item.depth), [0, 'more:2', 3, 4]);
    assert.equal(nav.expand(), true);
    assert.equal(nav.renderTrail().length, 5);
    assert.equal(nav.expand(), false, 'nothing left to unfold');
    nav.popRoute();
    assert.equal(nav.hiddenCount(), 0, 'a 4 level trail stays whole');
    nav.pushRoute(...LAB);
    assert.equal(nav.hiddenCount(), 2, 'moving folds it again');
  });

  it('renderTrail builds links with the cap icon, aria-current on the last, and a working "..." button', () => {
    const list = fakeList();
    const nav = new EdtechAcademyBreadcrumbNav({ list });
    nav.setTrail(deep());
    nav.routes[2].segment = '<script>alert(1)</script>';
    nav.renderTrail();
    let links = list.children.map((li) => li.children[0]);
    assert.equal(links.length, 5);
    assert.equal(links[0].className, 'ea-crumb-link ea-crumb-home');
    assert.equal(links[0].children[0].attrs['aria-hidden'], 'true');
    assert.equal(links[2].children[0].textContent, '<script>alert(1)</script>', 'labels are text, not markup');
    assert.deepEqual(links.map((a) => a.attrs['aria-current'] ?? null), [null, null, null, null, 'page']);

    nav.compact = true;
    nav.renderTrail();
    const more = list.children[1].children[0];
    assert.equal(more.tag, 'button');
    assert.equal(more.attrs['aria-expanded'], 'false');
    assert.equal(more.attrs['aria-label'], 'Show 2 hidden levels');
    more.listeners.click();
    links = list.children.map((li) => li.children[0]);
    assert.equal(links.length, 5, 'all levels are back');
    assert.ok(links.every((a) => a.tag === 'a'));
    assert.equal(links[1].focused, true, 'focus goes to the first revealed crumb');
    assert.equal(new EdtechAcademyBreadcrumbNav().renderTrail().length, 1, 'works without a list');
  });
});

describe('lookupPath', () => {
  it('follows slugs through the catalog and builds the urls', () => {
    const { found, unknown } = lookupPath('#/ai-infra/llm-inference/week-3/lab-3-2');
    assert.equal(unknown, null);
    assert.deepEqual(found.map((item) => item.url), ['#/', '#/ai-infra', '#/ai-infra/llm-inference', '#/ai-infra/llm-inference/week-3', '#/ai-infra/llm-inference/week-3/lab-3-2']);
    assert.deepEqual(found.map((item) => item.entry.kind), ['Catalog', 'Path', 'Course', 'Week', 'Lab']);
    assert.equal(lookupPath('#/systems/rust-ebpf/').found.length, 3, 'a trailing slash is fine');
    assert.equal(lookupPath('').found.length, 1);
  });

  it('stops at the last match and reports the unknown slug', () => {
    const { found, unknown } = lookupPath('#/systems/rust-ebpf/week-9/lab');
    assert.equal(unknown, 'week-9');
    assert.equal(found[found.length - 1].entry.title, 'Rust Kernel & eBPF Deep Dive');
  });
});
