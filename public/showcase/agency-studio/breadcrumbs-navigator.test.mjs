import test from 'node:test';
import assert from 'node:assert/strict';
import { AgencyStudioBreadcrumbNav, STUDIO_TREE, isSafeHref, resolvePath } from './breadcrumbs-navigator.js';

// Just enough of a document for renderTrail: elements with a class, text, attributes and children.
const fakeDoc = {
  createElement(tag) {
    return {
      tag,
      className: '',
      textContent: '',
      attrs: {},
      children: [],
      setAttribute(name, value) { this.attrs[name] = value; },
      append(...nodes) { this.children.push(...nodes); },
    };
  },
};

const names = (nav) => nav.path.map((crumb) => crumb.segment);

function openVortexComponents(options = {}) {
  const nav = new AgencyStudioBreadcrumbNav({ doc: fakeDoc, ...options });
  nav.pushRoute('Case Studies', '#/case-studies');
  nav.pushRoute('Vortex AI', '#/case-studies/vortex-ai');
  nav.pushRoute('Design System', '#/case-studies/vortex-ai/design-system');
  nav.pushRoute('Components', '#/case-studies/vortex-ai/design-system/components');
  return nav;
}

test('pushRoute adds levels under the root and tracks the depth', () => {
  const nav = openVortexComponents();
  assert.deepEqual(names(nav), ['Studio', 'Case Studies', 'Vortex AI', 'Design System', 'Components']);
  assert.equal(nav.depth, 4);
  assert.equal(nav.current.url, '#/case-studies/vortex-ai/design-system/components');
});

test('pushRoute to a url already on the trail cuts back to it, and the root url resets', () => {
  const nav = openVortexComponents();
  nav.pushRoute('Vortex AI', '#/case-studies/vortex-ai');
  assert.deepEqual(names(nav), ['Studio', 'Case Studies', 'Vortex AI']);
  nav.pushRoute('Studio', '#/');
  assert.equal(nav.depth, 0);
});

test('pushRoute refuses empty labels and unsafe links', () => {
  const nav = new AgencyStudioBreadcrumbNav({ doc: null });
  for (const [segment, url] of [['  ', '#/x'], ['Bad', 'javascript:alert(1)'], ['Bad', '//evil.example'], ['Bad', 'data:text/html,x'], ['Bad', '']]) {
    assert.equal(nav.pushRoute(segment, url), null);
  }
  assert.equal(nav.depth, 0);
  assert.equal(isSafeHref('#/services'), true);
  assert.equal(isSafeHref('stepper-wizard.html'), true);
  assert.equal(isSafeHref('HTTPS://example.com'), false);
});

test('popRoute goes up one level and returns null at the root', () => {
  const nav = openVortexComponents();
  assert.equal(nav.popRoute().segment, 'Components');
  assert.equal(nav.current.segment, 'Design System');
  nav.popRoute();
  nav.popRoute();
  nav.popRoute();
  assert.equal(nav.popRoute(), null);
  assert.deepEqual(names(nav), ['Studio']);
});

test('jumpTo moves to a parent and ignores bad positions', () => {
  const nav = openVortexComponents();
  for (const bad of [-1, 5, 1.5, '2']) assert.equal(nav.jumpTo(bad), null);
  assert.equal(nav.jumpTo(1).segment, 'Case Studies');
  assert.equal(nav.depth, 1);
});

test('goBack walks the visit history, including undoing a jump and an up', () => {
  const nav = openVortexComponents();
  nav.jumpTo(1);
  nav.popRoute();
  assert.equal(nav.current.segment, 'Studio');
  assert.equal(nav.goBack(), true);
  assert.equal(nav.current.segment, 'Case Studies');
  assert.equal(nav.goBack(), true);
  assert.equal(nav.current.segment, 'Components');
  assert.equal(nav.stack.length, 4);
  while (nav.goBack());
  assert.equal(nav.current.segment, 'Studio');
  assert.equal(nav.goBack(), false);
});

test('moves that change nothing are not added to the stack, and the stack is capped', () => {
  const nav = openVortexComponents({ stackLimit: 2 });
  assert.equal(nav.stack.length, 2);
  nav.jumpTo(4);
  nav.pushRoute('Components', '#/case-studies/vortex-ai/design-system/components');
  assert.equal(nav.stack.length, 2);
  assert.deepEqual(nav.stack.at(-1).map((crumb) => crumb.segment), ['Case Studies', 'Vortex AI', 'Design System']);
});

test('restore sets the trail without adding to the stack and drops bad crumbs', () => {
  const seen = [];
  const nav = new AgencyStudioBreadcrumbNav({ doc: null, onChange: (info) => seen.push(`${info.reason}:${info.depth}`) });
  nav.restore([{ segment: 'Services', url: '#/services' }, { segment: '', url: '#/x' }, { segment: 'Evil', url: 'javascript:void 0' }]);
  assert.deepEqual(names(nav), ['Studio', 'Services']);
  assert.equal(nav.stack.length, 0);
  nav.pushRoute('3D Motion', '#/services/3d-motion');
  nav.goBack();
  assert.deepEqual(seen, ['restore:1', 'push:2', 'back:1']);
});

test('renderTrail builds an ordered list with a home icon and aria-current on the last crumb', () => {
  const nav = new AgencyStudioBreadcrumbNav({ doc: fakeDoc });
  nav.pushRoute('Services', '#/services');
  const list = nav.renderTrail();
  assert.equal(list.tag, 'ol');
  assert.equal(list.children.length, 2);
  const [root, last] = list.children.map((li) => li.children[0]);
  assert.equal(root.children[0].className, 'home-icon');
  assert.equal(root.children[0].attrs['aria-hidden'], 'true');
  assert.equal(root.attrs['aria-current'], undefined);
  assert.equal(last.attrs['aria-current'], 'page');
  assert.equal(last.attrs.href, '#/services');
  assert.equal(new AgencyStudioBreadcrumbNav({ doc: null }).renderTrail(), null);
});

test('long trails mark the middle crumbs and add a fold button after the root', () => {
  const list = openVortexComponents().renderTrail();
  const classes = list.children.map((li) => li.className);
  assert.deepEqual(classes, [
    'crumb crumb-root',
    'crumb crumb-fold',
    'crumb is-middle',
    'crumb is-middle',
    'crumb',
    'crumb is-current',
  ]);
  const fold = list.children[1].children[0];
  assert.equal(fold.attrs['aria-label'], 'Show 2 more levels');
  assert.equal(fold.attrs['aria-expanded'], 'false');
});

test('resolvePath maps a hash to tree nodes', () => {
  assert.deepEqual(resolvePath(STUDIO_TREE, '#/case-studies/vortex-ai').map((node) => node.label), ['Case Studies', 'Vortex AI']);
  assert.deepEqual(resolvePath(STUDIO_TREE, ''), []);
  assert.equal(resolvePath(STUDIO_TREE, '#/case-studies/nope'), null);
});
