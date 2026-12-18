import fs from 'fs';
import path from 'path';

const projects = [
  { slug: 'ecommerce-store', name: 'E-Commerce Store' },
  { slug: 'agency-studio', name: 'Agency Studio' },
  { slug: 'festival-hub', name: 'Festival Hub' },
  { slug: 'saas-launchpad', name: 'SaaS Launchpad' },
  { slug: 'developer-portfolio', name: 'Developer Portfolio' },
  { slug: 'docs-portal', name: 'Docs Portal' },
  { slug: 'culinary-bistro', name: 'Culinary Bistro' },
  { slug: 'real-estate-luxe', name: 'Real Estate Luxe' },
  { slug: 'fintech-vault', name: 'Fintech Vault' },
  { slug: 'gaming-esports-hub', name: 'Gaming Esports Hub' },
  { slug: 'health-vitality', name: 'Health Vitality' },
  { slug: 'travel-odyssey', name: 'Travel Odyssey' },
  { slug: 'edtech-academy', name: 'Edtech Academy' },
  { slug: 'podcast-audio-stream', name: 'Podcast Audio Stream' },
  { slug: 'nonprofit-impact', name: 'Nonprofit Impact' },
  { slug: 'automotive-hypercar', name: 'Automotive Hypercar' },
  { slug: 'ai-voice-studio', name: 'AI Voice Studio' },
  { slug: 'cybersecurity-sentinel', name: 'Cybersecurity Sentinel' },
  { slug: 'luxury-realms', name: 'Luxury Realms' },
  { slug: 'crypto-exchange-pro', name: 'Crypto Exchange Pro' },
  { slug: 'aerospace-orbiter', name: 'Aerospace Orbiter' },
  { slug: 'quantum-forge', name: 'Quantum Forge' },
  { slug: 'biotech-genomics', name: 'Biotech Genomics' },
  { slug: 'smart-iot-nexus', name: 'Smart IoT Nexus' },
  { slug: 'defi-yield-matrix', name: 'DeFi Yield Matrix' },
  { slug: 'virtual-museum-3d', name: 'Virtual Museum 3D' },
  { slug: 'renewable-microgrid', name: 'Renewable Microgrid' },
  { slug: 'vr-metaverse-hub', name: 'VR Metaverse Hub' },
  { slug: 'supply-chain-logistics', name: 'Supply Chain Logistics' },
  { slug: 'robotics-automata', name: 'Robotics Automata' },
  { slug: 'neurotech-interface', name: 'Neurotech Interface' },
  { slug: 'weather-radar-atlas', name: 'Weather Radar Atlas' },
  { slug: 'streaming-cinema-hub', name: 'Streaming Cinema Hub' },
  { slug: 'fitness-crossfit-pro', name: 'Fitness Crossfit Pro' },
  { slug: 'charity-microloans', name: 'Charity Microloans' },
  { slug: 'drone-delivery-skyway', name: 'Drone Delivery Skyway' },
  { slug: 'music-daw-studio', name: 'Music DAW Studio' },
  { slug: 'pet-adoption-haven', name: 'Pet Adoption Haven' },
  { slug: 'legal-smart-contracts', name: 'Legal Smart Contracts' },
  { slug: 'agritech-precision-farming', name: 'Agritech Precision Farming' }
];

function toPascal(str) {
  return str.split('-').map(s => s.charAt(0).toUpperCase() + s.slice(1)).join('');
}

// Level 1 Templates (3 Points - Beginner / Quick-Wins)
const level1Templates = [
  {
    featureFile: "back-button-history",
    level: "level1",
    points: "3 Points",
    labels: ["nsoc26", "level1", "enhancement", "good-first-issue"],
    theme: "Browser History Back-Navigation Pill & Fallback Route Guard",
    desc: (p) => `Build a standalone smart back-navigation button for ${p.name} that inspects referrer/history stack depth and navigates back cleanly or falls back to a safe default route when opened directly.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/back-button-history.html\` with a back-navigation pill button, simulated route history stack, and fallback destination preview.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/back-button-history.css\` styling the glassmorphic back pill, directional arrow hover slide, and disabled/fallback state badges.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/back-button-history.js\` implementing class \`${toPascal(p.slug)}BackGuard\` with \`canGoBack()\`, \`navigateBack(fallbackUrl)\`, and \`getHistoryDepth()\`.`
    ]
  },
  {
    featureFile: "dark-light-toggle",
    level: "level1",
    points: "3 Points",
    labels: ["nsoc26", "level1", "enhancement", "good-first-issue"],
    theme: "Persistent Theme Contrast Toggle & System Preference Sync",
    desc: (p) => `Build an isolated dark/light/system theme switcher widget for ${p.name} that syncs with \`prefers-color-scheme\`, persists user overrides in \`localStorage\`, and smoothly animates sun/moon iconography.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/dark-light-toggle.html\` with a 3-way theme selector (Dark, Light, System) and live preview surface card.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/dark-light-toggle.css\` defining CSS custom properties for dark/light tokens and smooth icon rotation transitions.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/dark-light-toggle.js\` implementing class \`${toPascal(p.slug)}ThemeToggle\` with \`setTheme(mode)\`, \`resolveEffectiveTheme()\`, and \`listenSystemChanges()\`.`
    ]
  },
  {
    featureFile: "badge-counter",
    level: "level1",
    points: "3 Points",
    labels: ["nsoc26", "level1", "enhancement", "good-first-issue"],
    theme: "Animated Unread Notification Counter & Cap Formatter",
    desc: (p) => `Build a reusable notification badge counter widget for ${p.name} supporting increment/decrement/clear actions, configurable overflow cap formatting (e.g. \`99+\`), and pop-in scale animations.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/badge-counter.html\` with icon container, unread pill badge, increment/reset controls, and cap threshold selector.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/badge-counter.css\` styling the floating notification pill, pulse keyframe, and zero-count hidden state.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/badge-counter.js\` implementing class \`${toPascal(p.slug)}BadgeCounter\` with \`setCount(n)\`, \`increment(step)\`, \`formatBadge(count, cap)\`, and \`clear()\`.`
    ]
  },
  {
    featureFile: "empty-state-card",
    level: "level1",
    points: "3 Points",
    labels: ["nsoc26", "level1", "enhancement", "good-first-issue"],
    theme: "Reusable Empty State Illustration Card & Quick-Action Reset",
    desc: (p) => `Build an accessible empty-state placeholder card for ${p.name} with custom inline SVG artwork, contextual helper copy, and quick-action buttons to clear active filters or seed sample items.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/empty-state-card.html\` with inline SVG illustration, heading/description slots, and reset-filters / create-item action buttons.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/empty-state-card.css\` styling centered glassmorphic empty-state cards, subtle floating SVG motion, and responsive button layout.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/empty-state-card.js\` implementing class \`${toPascal(p.slug)}EmptyState\` with \`render(config)\`, \`onReset(callback)\`, and \`toggleEmpty(isEmpty)\`.`
    ]
  },
  {
    featureFile: "tooltip-popover",
    level: "level1",
    points: "3 Points",
    labels: ["nsoc26", "level1", "enhancement", "good-first-issue"],
    theme: "Accessible Hover/Focus Tooltip Popover & Boundary Flipper",
    desc: (p) => `Build a lightweight ARIA tooltip popover module for ${p.name} that activates on hover or keyboard focus, supports Escape dismissal, and automatically flips placement when near viewport edges.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/tooltip-popover.html\` with trigger buttons near top/bottom/left/right edges and an accessible \`role="tooltip"\` popover element.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/tooltip-popover.css\` styling directional arrow carets, glassmorphic tooltip surfaces, and fade/translate reveal animations.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/tooltip-popover.js\` implementing class \`${toPascal(p.slug)}Tooltip\` with \`computePlacement(triggerRect, tooltipRect, viewport)\`, \`show(trigger)\`, and \`hide()\`.`
    ]
  }
];

// Level 2 Templates (5 Points - Intermediate / UI, Interactive Tools & Visualizers)
const level2Templates = [
  {
    featureFile: "infinite-feed",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "IntersectionObserver Infinite Scroll Feed & Back-to-Top Anchor",
    desc: (p) => `Build an isolated infinite scroll feed module for ${p.name} using IntersectionObserver sentinel detection, paginated mock API batching, deduplication, and error/retry state recovery.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/infinite-feed.html\` with feed list container, bottom sentinel element, loading spinner, and simulate-error retry button.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/infinite-feed.css\` styling feed item cards, loading skeleton footer, and sticky item-count indicator.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/infinite-feed.js\` implementing class \`${toPascal(p.slug)}InfiniteFeed\` with \`loadNextPage()\`, \`appendItems(items)\`, \`handleError(err)\`, and \`observeSentinel()\`.`
    ]
  },
  {
    featureFile: "color-picker-wheel",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Interactive HSL/Hex/RGB Color Picker & Palette Swatch Exporter",
    desc: (p) => `Build a zero-dependency interactive color picker for ${p.name} with canvas saturation/lightness picker, hue slider, bidirectional Hex/RGB/HSL conversion, and one-click CSS variable palette export.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/color-picker-wheel.html\` with 2D saturation-lightness canvas, hue range slider, Hex/RGB/HSL inputs, and saved swatch strip.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/color-picker-wheel.css\` styling the checkerboard alpha/preview swatch, custom slider thumbs, and monospace value copy pills.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/color-picker-wheel.js\` implementing class \`${toPascal(p.slug)}ColorPicker\` with \`hslToRgb(h, s, l)\`, \`rgbToHex(r, g, b)\`, \`hexToRgb(hex)\`, and \`exportCssVars()\`.`
    ]
  },
  {
    featureFile: "markdown-previewer",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Live Split-Pane Markdown Parser & Sanitized HTML Previewer",
    desc: (p) => `Build an isolated split-pane Markdown editor and live HTML previewer for ${p.name} supporting headings, lists, blockquotes, fenced code blocks, inline links, and XSS-safe HTML escaping.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/markdown-previewer.html\` with formatting toolbar buttons, raw Markdown textarea, and live rendered preview pane.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/markdown-previewer.css\` styling side-by-side split panes, rendered typography, code block highlights, and responsive tab toggle.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/markdown-previewer.js\` implementing class \`${toPascal(p.slug)}MarkdownParser\` with \`escapeHtml(raw)\`, \`parseMarkdown(source)\`, and \`insertSnippet(syntax)\`.`
    ]
  },
  {
    featureFile: "sortable-table",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Multi-Column Sortable Data Table & CSV Export Toolbar",
    desc: (p) => `Build a client-side sortable and filterable data table for ${p.name} supporting numeric/date/string comparators, multi-column sort indicators, pagination, and RFC-4180 compliant CSV download.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/sortable-table.html\` with search filter input, sortable column headers, paginated table body, and Export CSV button.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/sortable-table.css\` styling sticky table headers, active sort direction arrows, zebra/hover rows, and pagination controls.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/sortable-table.js\` implementing class \`${toPascal(p.slug)}DataTable\` with \`sortBy(column, direction)\`, \`filterRows(query)\`, \`getPage(pageNum)\`, and \`toCsv()\`.`
    ]
  },
  {
    featureFile: "countdown-timer",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Precision Event Countdown Timer & Timezone Selector",
    desc: (p) => `Build a drift-compensated event countdown timer for ${p.name} displaying Days/Hours/Minutes/Seconds flip-cards, target timezone selection via \`Intl.DateTimeFormat\`, and completion callback states.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/countdown-timer.html\` with 4-unit digital countdown display, target datetime input, timezone dropdown, and start/reset buttons.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/countdown-timer.css\` styling segmented digit cards, colon pulse separators, and expired-event celebration banner.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/countdown-timer.js\` implementing class \`${toPascal(p.slug)}Countdown\` with \`computeRemaining(targetMs, nowMs)\`, \`formatInTimezone(date, tz)\`, and \`start(targetIso)\`.`
    ]
  }
];

// Level 3 Templates (10 Points - Advanced / Algorithms, State Machines, Cryptography & Engines)
const level3Templates = [
  {
    featureFile: "segment-tree-rmq",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Segment Tree Range Minimum/Sum Query & Lazy Propagation Engine",
    desc: (p) => `Build an in-memory Segment Tree data structure for ${p.name} supporting O(log n) range sum/min/max queries, range updates with lazy propagation, and interactive binary tree node visualization.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/segment-tree-rmq.html\` with array initializer, range query [L, R] inputs, range-add update controls, and tree node level visualizer.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/segment-tree-rmq.css\` styling tree node cards, lazy pending tag badges, and highlighted query traversal paths.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/segment-tree-rmq.js\` implementing class \`${toPascal(p.slug)}SegmentTree\` with \`build(arr)\`, \`rangeUpdate(l, r, delta)\`, \`querySum(l, r)\`, and \`queryMin(l, r)\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/segment-tree-rmq.test.mjs\` testing point/range updates, lazy propagation correctness, boundary indices, and parity against brute-force arrays using node:test.`
    ]
  },
  {
    featureFile: "aho-corasick-matcher",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Aho-Corasick Multi-Pattern String Search Automaton & Highlighter",
    desc: (p) => `Build an Aho-Corasick multi-pattern string matching automaton for ${p.name} constructing a trie with BFS failure links and dictionary-suffix links to locate all occurrences of hundreds of keywords in a single O(n + m + z) pass.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/aho-corasick-matcher.html\` with keyword dictionary editor, target text area, highlighted match output, and failure-link stats panel.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/aho-corasick-matcher.css\` styling color-coded keyword match highlights, pattern frequency chips, and automaton state summary cards.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/aho-corasick-matcher.js\` implementing class \`${toPascal(p.slug)}AhoCorasick\` with \`addPattern(pattern)\`, \`buildFailureLinks()\`, and \`search(text)\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/aho-corasick-matcher.test.mjs\` testing overlapping patterns, prefix/suffix matches, empty pattern guards, and large text multi-match accuracy using node:test.`
    ]
  },
  {
    featureFile: "paxos-quorum",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Single-Decree Paxos Prepare/Promise/Accept Consensus Simulator",
    desc: (p) => `Build a single-decree Paxos consensus simulator for ${p.name} modeling Proposers and Acceptors, Phase 1a/1b (Prepare/Promise) and Phase 2a/2b (Accept/Accepted) message flows, competing proposals, and quorum safety guarantees.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/paxos-quorum.html\` with Proposer/Acceptor cluster grid, competing proposal triggers, node offline toggles, and RPC message timeline log.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/paxos-quorum.css\` styling Proposer/Acceptor state cards, quorum progress meters, and Phase 1/Phase 2 message badges.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/paxos-quorum.js\` implementing class \`${toPascal(p.slug)}PaxosCluster\` with \`prepare(proposerId, n, value)\`, \`receivePromise(acceptorId, promise)\`, \`proposeAccept()\`, and \`getChosenValue()\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/paxos-quorum.test.mjs\` testing majority quorum acceptance, higher proposal preemption, previously accepted value adoption, and split-quorum safety using node:test.`
    ]
  },
  {
    featureFile: "lsm-memtable",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Log-Structured Merge-Tree (LSM) MemTable, WAL & SSTable Compactor",
    desc: (p) => `Build an in-memory Log-Structured Merge-Tree (LSM) storage engine simulator for ${p.name} featuring an append-only Write-Ahead Log (WAL), sorted MemTable flushes, immutable SSTable levels, tombstones, and leveled compaction.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/lsm-memtable.html\` with key/value put & delete inputs, WAL log viewer, MemTable flush trigger, and SSTable compaction visualizer.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/lsm-memtable.css\` styling WAL entries, sorted MemTable rows, tombstone badges, and SSTable level tiers.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/lsm-memtable.js\` implementing class \`${toPascal(p.slug)}LsmEngine\` with \`put(key, val)\`, \`delete(key)\`, \`get(key)\`, \`flushMemTable()\`, and \`compactSSTables()\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/lsm-memtable.test.mjs\` testing newest-wins read precedence across MemTable/SSTables, tombstone deletion masking, WAL recovery, and compaction deduplication using node:test.`
    ]
  },
  {
    featureFile: "quadtree-spatial",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "2D Quadtree Spatial Partitioning & Nearest-Neighbor Range Query Engine",
    desc: (p) => `Build a 2D Quadtree spatial index engine for ${p.name} supporting configurable node capacity, recursive quadrant subdivision, bounding-box range queries, circular radius queries, and interactive canvas visualization.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/quadtree-spatial.html\` with interactive 2D canvas, click-to-insert points, draggable query rectangle/circle, and brute-force vs Quadtree node-visit counter.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/quadtree-spatial.css\` styling canvas border glow, quadrant grid overlays, and spatial query telemetry badges.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/quadtree-spatial.js\` implementing class \`${toPascal(p.slug)}Quadtree\` with \`insert(point)\`, \`queryRange(rect)\`, \`queryRadius(cx, cy, r)\`, and \`subdivide()\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/quadtree-spatial.test.mjs\` testing recursive subdivision beyond capacity, out-of-bounds rejection, rectangular range accuracy, and circular radius filtering using node:test.`
    ]
  }
];

// Generate exactly 500 Issues across 40 projects:
// - 160 Level 1 tasks (4 per project x 40 = 160)
// - 170 Level 2 tasks (5 for first 10 projects + 4 for remaining 30 = 170)
// - 170 Level 3 tasks (5 for projects 10..19 + 4 for remaining 30 = 170)
// Total = 500 issues (IDs 2501-3000), 0 duplicate (project, featureFile) pairs!

const allIssues = [];
let issueCounter = 2501;

for (let pIdx = 0; pIdx < projects.length; pIdx++) {
  const p = projects[pIdx];
  const assignedTemplates = [];

  const l1Count = 4;
  const l2Count = pIdx < 10 ? 5 : 4;
  const l3Count = (pIdx >= 10 && pIdx < 20) ? 5 : 4;

  for (let i = 0; i < l1Count; i++) {
    assignedTemplates.push(level1Templates[(pIdx + i) % level1Templates.length]);
  }
  for (let i = 0; i < l2Count; i++) {
    assignedTemplates.push(level2Templates[(pIdx + i) % level2Templates.length]);
  }
  for (let i = 0; i < l3Count; i++) {
    assignedTemplates.push(level3Templates[(pIdx + i) % level3Templates.length]);
  }

  for (const t of assignedTemplates) {
    const issueNum = issueCounter++;
    const filesList = t.level === "level3"
      ? `\`${t.featureFile}.html\`, \`${t.featureFile}.css\`, \`${t.featureFile}.js\`, \`${t.featureFile}.test.mjs\``
      : `\`${t.featureFile}.html\`, \`${t.featureFile}.css\`, \`${t.featureFile}.js\``;

    allIssues.push({
      id: issueNum,
      project: p.slug,
      projectName: p.name,
      level: t.level,
      points: t.points,
      labels: t.labels,
      title: `[${p.slug}] Implement ${t.theme.toLowerCase()} in dedicated modular files`,
      description: t.desc(p),
      featureFile: t.featureFile,
      suggestions: t.guide(p),
      zeroConflictGuarantee: `Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (${filesList}). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!`
    });
  }
}

const countL1 = allIssues.filter(i => i.level === 'level1').length;
const countL2 = allIssues.filter(i => i.level === 'level2').length;
const countL3 = allIssues.filter(i => i.level === 'level3').length;
const uniquePairs = new Set(allIssues.map(i => `${i.project}/${i.featureFile}`));

if (uniquePairs.size !== allIssues.length) {
  throw new Error(`Duplicate (project, featureFile) detected! Expected ${allIssues.length}, got ${uniquePairs.size}`);
}

console.log(`Generated ${allIssues.length} conflict-free issues successfully (IDs 2501-3000)!`);
console.log(`Distribution: Level 1 (${countL1}), Level 2 (${countL2}), Level 3 (${countL3})`);
console.log(`Unique (project, featureFile) pairs verified: ${uniquePairs.size}/${allIssues.length}`);

// Build scripts/create-batch22-issues.mjs
const scriptCode = `import { execSync } from "child_process";

const isDryRun = process.argv.includes("--dry-run");

let token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
if (!token && !isDryRun) {
  try {
    token = execSync("gh auth token", { encoding: "utf-8" }).trim();
  } catch {
    console.warn("⚠️ Could not retrieve token via \`gh auth token\`. Falling back to dry-run mode.");
    console.warn("   To publish issues to GitHub, ensure GITHUB_TOKEN is set or run \`gh auth login\`.");
  }
}

const repoEnv = process.env.GITHUB_REPOSITORY || "Pratyush-Panda-2006/CAREERFORGE";
const [owner, repo] = repoEnv.split("/");

export const issues = ${JSON.stringify(allIssues, null, 2)};

async function createGithubIssue(item, body) {
  const url = \`https://api.github.com/repos/\${owner}/\${repo}/issues\`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "CAREERFORGE-Batch22-Publisher",
      "X-GitHub-Api-Version": "2022-11-28",
      Authorization: \`Bearer \${token}\`
    },
    body: JSON.stringify({
      title: item.title,
      body,
      labels: item.labels
    })
  });

  if (!res.ok) {
    const errorText = await res.text();
    const err = new Error(\`HTTP \${res.status}: \${errorText}\`);
    err.status = res.status;
    throw err;
  }

  return res.json();
}

function formatBody(item) {
  const guide = item.suggestions.map((s, idx) => (idx + 1) + '. ' + s).join('\\n');
  const levelTitle = item.level === 'level1'
    ? 'Level 1 (Beginner / Quick-Wins)'
    : item.level === 'level2'
      ? 'Level 2 (Intermediate / UI & Tools)'
      : 'Level 3 (Advanced / Core Engine)';
  return '### 🌸 Nexus Spring of Code 2026 (NSoC \\'26) — Issue Specification\\n\\n' +
    '**Target Showcase Directory:** \`public/showcase/' + item.project + '/\`\\n' +
    '**Difficulty Tier:** **' + levelTitle + '**\\n' +
    '**Award Value:** **' + item.points + '**\\n\\n' +
    '---\\n\\n' +
    '### 🛡️ Zero-Merge-Conflict Guarantee\\n' +
    item.zeroConflictGuarantee + '\\n\\n' +
    '---\\n\\n' +
    '### 📋 Task Overview\\n' +
    item.description + '\\n\\n' +
    '---\\n\\n' +
    '### 🛠️ Step-by-Step Implementation Guide\\n' +
    guide + '\\n\\n' +
    '---\\n\\n' +
    '### 🚨 Strict Contribution Guardrails\\n' +
    '- **Scope Restriction:** All code changes **MUST** reside exclusively inside \`public/showcase/' + item.project + '/\`.\\n' +
    '- **Zero Conflicts:** Create your feature strictly in the designated isolated files specified above without modifying shared files (index.html, styles.css, script.js).\\n' +
    '- **Protected Core:** Never modify, reformat, or alter files in \`src/\`, \`package.json\`, \`.github/\`, or top-level configs.\\n' +
    '- **PR Description Keyword:** Ensure your PR description includes a closing keyword referencing this issue (e.g. \`Closes #<issue-id>\` or \`Fixes #<issue-id>\`).\\n' +
    '- **Claiming:** Reply with \`/claim\` to be assigned (3-day timer).\\n\\n' +
    'Happy Coding! 🚀';
}

async function run() {
  console.log(\`\\n======================================================\`);
  console.log(\`🚀 CAREERFORGE Batch 22 Issue Publisher (NSoC 2026)\`);
  console.log(\`   Total Issues in Batch: \${issues.length} (160 Level 1, 170 Level 2, 170 Level 3)\`);
  console.log(\`   Mode: \${isDryRun || !token ? "DRY-RUN (Preview Only)" : "LIVE PUBLISH"}\`);
  console.log(\`======================================================\\n\`);

  for (let i = 0; i < issues.length; i++) {
    const item = issues[i];
    const body = formatBody(item);

    if (isDryRun || !token) {
      console.log(\`[DRY-RUN] [\${i + 1}/\${issues.length}] \${item.title}\`);
      console.log(\`          Labels: \${item.labels.join(", ")} | Points: \${item.points} | Level: \${item.level}\`);
      console.log(\`          Path: public/showcase/\${item.project}/\`);
      console.log(\`------------------------------------------------------\`);
    } else {
      let success = false;
      let retries = 0;
      while (!success && retries < 4) {
        try {
          const created = await createGithubIssue(item, body);
          console.log(\`✅ [\${i + 1}/\${issues.length}] Created Issue #\${created.number}: \${item.title}\`);
          success = true;
          await new Promise((r) => setTimeout(r, 1200));
        } catch (err) {
          retries++;
          console.error(\`⚠️ Attempt \${retries} failed for "\${item.title}": \${err.message}\`);
          if (err.status === 403 || err.status === 429) {
            console.log("⏳ Secondary rate limit detected, sleeping for 30 seconds before retry...");
            await new Promise((r) => setTimeout(r, 30000));
          } else {
            await new Promise((r) => setTimeout(r, 3000));
          }
        }
      }
    }
  }

  console.log(\`\\n✨ Batch 22 Processing Completed (\${issues.length} Issues Processed)!\\n\`);
}

run();
`;

fs.writeFileSync(path.resolve('scripts', 'create-batch22-issues.mjs'), scriptCode, 'utf-8');
console.log('Successfully written scripts/create-batch22-issues.mjs!');
