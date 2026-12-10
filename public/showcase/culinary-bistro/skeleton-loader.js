export class CulinaryBistroSkeletonLoader {
  constructor(container = null) {
    this.container = container;
    this.loading = false;
  }

  showSkeleton(count = 3) {
    this.loading = true;
    if (!this.container) return;
    this.container.innerHTML = Array.from({ length: count })
      .map(
        () =>
          '<article class="card"><div class="shimmer sk-title"></div><div class="shimmer sk-line"></div><div class="shimmer sk-line short"></div></article>'
      )
      .join('');
  }

  hydrateContent(items = []) {
    this.loading = false;
    if (!this.container) return;
    this.container.innerHTML = items
      .map((item) => `<article class="card"><h3>${item.title}</h3><p>${item.subtitle}</p></article>`)
      .join('');
  }

  async simulateFetch(delayMs = 800) {
    this.showSkeleton(3);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    const items = [
      { title: 'Culinary Bistro Item A', subtitle: 'Hydrated live record #1' },
      { title: 'Culinary Bistro Item B', subtitle: 'Hydrated live record #2' },
      { title: 'Culinary Bistro Item C', subtitle: 'Hydrated live record #3' }
    ];
    this.hydrateContent(items);
    return items;
  }
}

if (typeof document !== 'undefined') {
  const loader = new CulinaryBistroSkeletonLoader(document.getElementById('sk-grid'));
  loader.showSkeleton(3);
  document.getElementById('sk-fetch')?.addEventListener('click', () => loader.simulateFetch(800));
  document.getElementById('sk-reset')?.addEventListener('click', () => loader.showSkeleton(3));
}
