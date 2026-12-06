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
    featureFile: "scroll-to-top",
    level: "level1",
    points: "3 Points",
    labels: ["nsoc26", "level1", "enhancement", "good-first-issue"],
    theme: "Floating Scroll-to-Top Button & Smooth Progress Ring",
    desc: (p) => `Build a standalone floating scroll-to-top button with a circular SVG scroll-percentage ring for ${p.name} that reveals after scrolling past a threshold and smoothly scrolls back to the top.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/scroll-to-top.html\` with a sample scrollable viewport, floating action button, and circular SVG progress ring.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/scroll-to-top.css\` styling the glassmorphic floating button, smooth fade-in transition, and stroke-dashoffset ring animation.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/scroll-to-top.js\` implementing class \`${toPascal(p.slug)}ScrollTop\` with \`updateProgress(scrollY, maxScroll)\`, \`scrollToTop()\`, and \`bindEvents()\`.`
    ]
  },
  {
    featureFile: "skeleton-loader",
    level: "level1",
    points: "3 Points",
    labels: ["nsoc26", "level1", "enhancement", "good-first-issue"],
    theme: "Shimmer Skeleton Placeholder & Async Loading State",
    desc: (p) => `Build a reusable shimmer skeleton loading placeholder module for ${p.name} that simulates async data fetching and smoothly cross-fades from animated skeleton cards to loaded content.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/skeleton-loader.html\` with toggleable loading/loaded state controls, skeleton card placeholders, and hydrated content cards.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/skeleton-loader.css\` featuring linear-gradient shimmer keyframe animations and dark-mode surface tokens.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/skeleton-loader.js\` implementing class \`${toPascal(p.slug)}SkeletonLoader\` with \`showSkeleton()\`, \`hydrateContent(items)\`, and \`simulateFetch(delayMs)\`.`
    ]
  },
  {
    featureFile: "character-counter",
    level: "level1",
    points: "3 Points",
    labels: ["nsoc26", "level1", "enhancement", "good-first-issue"],
    theme: "Live Input Character Counter & Word Limit Indicator",
    desc: (p) => `Build an accessible live character, word, and remaining-quota counter widget for ${p.name} with dynamic warning thresholds (safe, approaching limit, exceeded) and clipboard clear/copy actions.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/character-counter.html\` with a textarea input, character/word/line counter badges, and limit progress bar.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/character-counter.css\` styling threshold color states (emerald, amber, rose) and clean counter pills.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/character-counter.js\` implementing class \`${toPascal(p.slug)}CharCounter\` with \`analyzeText(text)\`, \`getRemaining(maxChars)\`, and \`getStatusLevel()\`.`
    ]
  },
  {
    featureFile: "toast-banner",
    level: "level1",
    points: "3 Points",
    labels: ["nsoc26", "level1", "enhancement", "good-first-issue"],
    theme: "Dismissible Toast Notification Banner & Queue Stack",
    desc: (p) => `Build an isolated toast notification stack for ${p.name} supporting Info, Success, Warning, and Error variants, auto-dismiss countdown bars, and manual close buttons.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/toast-banner.html\` with variant trigger buttons and a fixed-corner toast stack container.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/toast-banner.css\` styling slide-in/fade-out transitions, variant accent borders, and shrinking timer bars.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/toast-banner.js\` implementing class \`${toPascal(p.slug)}ToastManager\` with \`showToast(message, variant, durationMs)\`, \`dismissToast(id)\`, and \`clearAll()\`.`
    ]
  },
  {
    featureFile: "accordion-faq",
    level: "level1",
    points: "3 Points",
    labels: ["nsoc26", "level1", "enhancement", "good-first-issue"],
    theme: "Accessible Expandable Accordion & Keyboard Toggle List",
    desc: (p) => `Build an ARIA-compliant expandable accordion component for ${p.name} supporting single-open or multi-open modes, smooth height transitions, and ArrowUp/ArrowDown keyboard navigation.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/accordion-faq.html\` with accordion item headers, chevron icons, collapsible panels, and expand-all/collapse-all controls.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/accordion-faq.css\` styling smooth max-height/grid-template-rows transitions, focus-visible rings, and rotating chevrons.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/accordion-faq.js\` implementing class \`${toPascal(p.slug)}Accordion\` with \`toggleItem(index)\`, \`expandAll()\`, \`collapseAll()\`, and \`handleKeyNavigation(event)\`.`
    ]
  }
];

// Level 2 Templates (5 Points - Intermediate / UI, Interactive Tools & Visualizers)
const level2Templates = [
  {
    featureFile: "virtual-scroller",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Windowed Virtual List Scroller for Large Datasets",
    desc: (p) => `Build a high-performance windowed virtual list scroller for ${p.name} capable of rendering 50,000+ rows smoothly by recycling DOM nodes within the visible viewport plus overscan buffer.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/virtual-scroller.html\` with dataset size selector (1k/10k/50k), jump-to-index input, rendered DOM node counter, and virtual viewport container.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/virtual-scroller.css\` styling the spacer container, recycled row positioning, and live performance telemetry bar.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/virtual-scroller.js\` implementing class \`${toPascal(p.slug)}VirtualScroller\` with \`setItems(items)\`, \`calculateVisibleRange(scrollTop)\`, \`renderWindow()\`, and \`scrollToIndex(idx)\`.`
    ]
  },
  {
    featureFile: "image-comparator",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Interactive Before/After Split Image & Viewport Slider",
    desc: (p) => `Build an interactive before/after comparison slider for ${p.name} supporting pointer drag, touch gestures, keyboard arrow stepping, and percentage readout between two layered visual views.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/image-comparator.html\` with layered before/after comparison panels, draggable divider handle, and quick-snap preset buttons (25%, 50%, 75%).`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/image-comparator.css\` styling clip-path layering, glowing divider handle, and smooth snap transitions.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/image-comparator.js\` implementing class \`${toPascal(p.slug)}Comparator\` with \`setSplitPercent(pct)\`, \`handlePointerMove(clientX)\`, and \`bindKeyboardControls()\`.`
    ]
  },
  {
    featureFile: "keyboard-mapper",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Custom Keybinding Recorder & Conflict Detector Panel",
    desc: (p) => `Build an interactive keybinding customization panel for ${p.name} that captures modifier+key combinations in real time, detects shortcut collisions across actions, and persists custom profiles.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/keyboard-mapper.html\` with action binding table, live key capture modal, conflict warning banner, and reset-to-defaults button.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/keyboard-mapper.css\` styling kbd keycap pills, recording pulse borders, and collision alert badges.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/keyboard-mapper.js\` implementing class \`${toPascal(p.slug)}KeyMapper\` with \`formatCombo(keyboardEvent)\`, \`assignBinding(actionId, combo)\`, \`detectConflicts(combo)\`, and \`resetDefaults()\`.`
    ]
  },
  {
    featureFile: "date-range-picker",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Interactive Calendar Date Range Selector & Presets",
    desc: (p) => `Build a zero-dependency calendar date range picker for ${p.name} supporting month navigation, hover range highlighting, quick presets (Last 7 Days, Last 30 Days, This Quarter), and ISO range formatting.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/date-range-picker.html\` with calendar month grid, prev/next month controls, preset sidebar, and selected ISO range readout.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/date-range-picker.css\` styling start/end date caps, in-range highlight strips, and today indicator rings.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/date-range-picker.js\` implementing class \`${toPascal(p.slug)}DateRangePicker\` with \`renderMonth(year, month)\`, \`selectDate(date)\`, \`applyPreset(presetKey)\`, and \`getSelectedRange()\`.`
    ]
  },
  {
    featureFile: "sparkline-monitor",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Real-Time SVG Sparkline Stream & Anomaly Highlighter",
    desc: (p) => `Build a real-time SVG sparkline telemetry monitor for ${p.name} that ingests sliding-window numeric samples, renders smooth polyline/area charts, computes z-score anomalies, and flags outlier spikes.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/sparkline-monitor.html\` with live stream pause/resume toggle, spike injection button, SVG sparkline container, and min/max/avg/anomaly stats.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/sparkline-monitor.css\` styling SVG gradient area fills, pulsing anomaly marker dots, and dark glass telemetry cards.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/sparkline-monitor.js\` implementing class \`${toPascal(p.slug)}SparklineMonitor\` with \`pushSample(value)\`, \`detectAnomalies(thresholdZ)\`, \`buildSvgPath(width, height)\`, and \`getSummaryStats()\`.`
    ]
  }
];

// Level 3 Templates (10 Points - Advanced / Algorithms, State Machines, Cryptography & Engines)
const level3Templates = [
  {
    featureFile: "dag-scheduler",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Topological DAG Task Dependency Scheduler & Cycle Detector",
    desc: (p) => `Build a Directed Acyclic Graph (DAG) task dependency engine for ${p.name} implementing Kahn's topological sort, DFS cycle detection, critical-path computation, and parallel execution wave scheduling.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/dag-scheduler.html\` with task node/edge editor, cycle detection status badge, topological wave timeline, and execution simulator.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/dag-scheduler.css\` styling dependency wave columns, critical-path node highlights, and cycle error states.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/dag-scheduler.js\` implementing class \`${toPascal(p.slug)}DagScheduler\` with \`addTask(id, duration, deps)\`, \`detectCycle()\`, \`topologicalSort()\`, and \`computeExecutionWaves()\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/dag-scheduler.test.mjs\` testing valid topological ordering, cycle rejection, diamond dependencies, and parallel wave grouping using node:test.`
    ]
  },
  {
    featureFile: "consistent-hashing",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Consistent Hashing Ring with Virtual Nodes & Rebalance Visualizer",
    desc: (p) => `Build an isolated consistent hashing ring engine for ${p.name} supporting configurable virtual node replication, FNV-1a/Murmur-style 32-bit hashing, binary search clockwise lookup, and minimal key-rebalance metrics on node add/remove.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/consistent-hashing.html\` with circular hash ring SVG visualizer, add/remove node controls, virtual-node count slider, and key distribution table.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/consistent-hashing.css\` styling the ring arc, color-coded node markers, and key migration percentage badges.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/consistent-hashing.js\` implementing class \`${toPascal(p.slug)}HashRing\` with \`addNode(nodeId, vnodes)\`, \`removeNode(nodeId)\`, \`getNodeForKey(key)\`, and \`measureDistribution(keys)\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/consistent-hashing.test.mjs\` testing deterministic key routing, minimal key movement when nodes join/leave, and balanced virtual node spread using node:test.`
    ]
  },
  {
    featureFile: "skip-list-index",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Probabilistic Skip List Ordered Index & Search Visualizer",
    desc: (p) => `Build an in-memory probabilistic Skip List ordered index for ${p.name} supporting O(log n) search, insertion, deletion, and range queries across multi-level forward pointer towers with step-by-step traversal visualization.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/skip-list-index.html\` with insert/delete/range-query controls, multi-level tower grid visualizer, and hop-count comparison readout.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/skip-list-index.css\` styling multi-tier node towers, highlighted search traversal paths, and level connector lines.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/skip-list-index.js\` implementing class \`${toPascal(p.slug)}SkipList\` with \`insert(key, value)\`, \`search(key)\`, \`delete(key)\`, and \`rangeQuery(minKey, maxKey)\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/skip-list-index.test.mjs\` verifying sorted order invariants, update-on-duplicate-key, deletion integrity, and inclusive range queries using node:test.`
    ]
  },
  {
    featureFile: "bplus-tree-store",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "In-Memory B+ Tree Range Query Index & Node Split Visualizer",
    desc: (p) => `Build an in-memory B+ Tree storage index engine for ${p.name} with configurable branching order, automatic internal/leaf node splitting, linked leaf sibling pointers, and fast range scans.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/bplus-tree-store.html\` with order selector, key insert/search/range-scan controls, hierarchical tree node visualizer, and leaf-chain inspector.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/bplus-tree-store.css\` styling internal vs leaf node boxes, split highlight animations, and sibling leaf chain arrows.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/bplus-tree-store.js\` implementing class \`${toPascal(p.slug)}BPlusTree\` with \`insert(key, value)\`, \`find(key)\`, \`rangeScan(startKey, endKey)\`, and \`getTreeLevels()\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/bplus-tree-store.test.mjs\` testing multi-level node splits, key lookup accuracy across 1,000+ insertions, and ordered leaf-chain range scans using node:test.`
    ]
  },
  {
    featureFile: "mvcc-transactions",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Multi-Version Concurrency Control (MVCC) Snapshot Isolation Engine",
    desc: (p) => `Build an isolated Multi-Version Concurrency Control (MVCC) transactional key-value store for ${p.name} supporting monotonic transaction IDs, versioned record chains, snapshot isolation reads, and write-write conflict detection on commit.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/mvcc-transactions.html\` with concurrent transaction panels (Txn A & Txn B), read/write/commit/abort buttons, and version chain timeline table.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/mvcc-transactions.css\` styling transaction state badges (Active, Committed, Aborted), version tuple cards, and conflict alerts.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/mvcc-transactions.js\` implementing class \`${toPascal(p.slug)}MvccStore\` with \`begin()\`, \`read(txnId, key)\`, \`write(txnId, key, value)\`, \`commit(txnId)\`, and \`rollback(txnId)\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/mvcc-transactions.test.mjs\` testing snapshot isolation (non-repeatable read prevention), dirty read prevention, write-write conflict abort, and garbage collection of old versions using node:test.`
    ]
  }
];

// Generate exactly 500 Issues across 40 projects:
// - 160 Level 1 tasks (4 per project x 40 = 160)
// - 170 Level 2 tasks (5 for first 10 projects + 4 for remaining 30 = 170)
// - 170 Level 3 tasks (5 for projects 10..19 + 4 for remaining 30 = 170)
// Total = 500 issues (IDs 2001-2500), 0 duplicate (project, featureFile) pairs!

const allIssues = [];
let issueCounter = 2001;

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

console.log(`Generated ${allIssues.length} conflict-free issues successfully (IDs 2001-2500)!`);
console.log(`Distribution: Level 1 (${countL1}), Level 2 (${countL2}), Level 3 (${countL3})`);
console.log(`Unique (project, featureFile) pairs verified: ${uniquePairs.size}/${allIssues.length}`);

// Build scripts/create-batch21-issues.mjs
const scriptCode = `import { execSync } from "child_process";

// Allow dry-run mode for local validation and previewing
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

/**
 * Native fetch helper for publishing issues with rate limiting & error handling
 */
async function createGithubIssue(item, body) {
  const url = \`https://api.github.com/repos/\${owner}/\${repo}/issues\`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "CAREERFORGE-Batch21-Publisher",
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
  console.log(\`🚀 CAREERFORGE Batch 21 Issue Publisher (NSoC 2026)\`);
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

  console.log(\`\\n✨ Batch 21 Processing Completed (\${issues.length} Issues Processed)!\\n\`);
}

run();
`;

fs.writeFileSync(path.resolve('scripts', 'create-batch21-issues.mjs'), scriptCode, 'utf-8');
console.log('Successfully written scripts/create-batch21-issues.mjs!');
