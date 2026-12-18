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

// Level 2 Templates (5 Points - Intermediate / UI, Interactive Tools & Visualizers)
const level2Templates = [
  {
    featureFile: "json-tree-viewer",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Collapsible JSON Tree Explorer & Path Copy Inspector",
    desc: (p) => `Build an isolated collapsible JSON tree explorer for ${p.name} supporting nested object/array expansion, expand-all/collapse-all controls, key search highlighting, and one-click JSONPath copying.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/json-tree-viewer.html\` with JSON input textarea, search filter input, expand/collapse toolbar, and tree output container.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/json-tree-viewer.css\` styling type-colored primitives (strings, numbers, booleans, null), indentation guides, and copy-path pills.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/json-tree-viewer.js\` implementing class \`${toPascal(p.slug)}JsonTree\` with \`parseAndRender(jsonStr)\`, \`toggleNode(path)\`, \`filterKeys(query)\`, and \`getJsonPath(node)\`.`
    ]
  },
  {
    featureFile: "drag-list-sorter",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Accessible Drag-and-Drop Reorderable List & Keyboard Mover",
    desc: (p) => `Build an accessible reorderable list module for ${p.name} supporting HTML5 pointer drag-and-drop, keyboard Alt+ArrowUp/ArrowDown item reordering, live ARIA announcements, and order persistence.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/drag-list-sorter.html\` with draggable list items, grip handles, up/down keyboard move buttons, and serialized order readout.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/drag-list-sorter.css\` styling active drag ghost states, drop-target indicator lines, and focus-visible rings.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/drag-list-sorter.js\` implementing class \`${toPascal(p.slug)}SortableList\` with \`moveItem(fromIdx, toIdx)\`, \`getOrder()\`, and \`bindDragAndKeyboard()\`.`
    ]
  },
  {
    featureFile: "password-strength",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Entropy-Based Password Strength Meter & Crack-Time Estimator",
    desc: (p) => `Build a client-side password entropy analyzer for ${p.name} computing Shannon/charset entropy bits, detecting common sequential/repeated patterns, and estimating offline brute-force crack times.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/password-strength.html\` with password input (show/hide toggle), segmented strength bar, entropy bit badge, and checklist criteria.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/password-strength.css\` styling 5-tier strength color transitions (rose to emerald) and requirement check icons.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/password-strength.js\` implementing class \`${toPascal(p.slug)}PasswordMeter\` with \`computeEntropyBits(pwd)\`, \`detectWeakPatterns(pwd)\`, and \`estimateCrackTime(bits)\`.`
    ]
  },
  {
    featureFile: "regex-tester-live",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Live Regular Expression Flag Tester & Capture-Group Visualizer",
    desc: (p) => `Build an interactive regex playground for ${p.name} supporting pattern & flag toggles (g, i, m, s, u), safe match highlighting, numbered capture-group inspection, and invalid syntax error reporting.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/regex-tester-live.html\` with pattern input, flag checkboxes, test string editor, highlighted match output, and capture group table.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/regex-tester-live.css\` styling alternating match highlight colors, capture group pills, and syntax error banners.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/regex-tester-live.js\` implementing class \`${toPascal(p.slug)}RegexTester\` with \`compilePattern(pattern, flags)\`, \`findMatches(text)\`, and \`highlightMatches(text, matches)\`.`
    ]
  },
  {
    featureFile: "stopwatch-lap-timer",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "High-Precision Lap Stopwatch & Split Delta Analyzer",
    desc: (p) => `Build a \`performance.now()\` high-precision stopwatch for ${p.name} with millisecond readout, lap recording, fastest/slowest lap highlighting, split delta calculation, and JSON/CSV lap export.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/stopwatch-lap-timer.html\` with tabular digital timer display, Start/Pause/Lap/Reset buttons, and scrollable lap split table.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/stopwatch-lap-timer.css\` styling tabular-nums monospace digits, fastest (emerald) and slowest (rose) lap badges, and responsive controls.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/stopwatch-lap-timer.js\` implementing class \`${toPascal(p.slug)}LapStopwatch\` with \`start()\`, \`pause()\`, \`recordLap()\`, \`reset()\`, and \`getLapStats()\`.`
    ]
  },
  {
    featureFile: "tag-input-chips",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Multi-Tag Autocomplete Chip Input & Duplicate Guard",
    desc: (p) => `Build an isolated multi-tag chip input widget for ${p.name} supporting comma/Enter tokenization, backspace chip deletion, case-insensitive duplicate prevention, and keyboard-navigable autocomplete suggestions.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/tag-input-chips.html\` with chip container, inline text input, autocomplete dropdown list, and max-tag counter badge.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/tag-input-chips.css\` styling removable tag pills, focus-within container glow, and dropdown highlight states.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/tag-input-chips.js\` implementing class \`${toPascal(p.slug)}TagInput\` with \`addTag(label)\`, \`removeTag(index)\`, \`filterSuggestions(query)\`, and \`getTags()\`.`
    ]
  },
  {
    featureFile: "csv-preview-grid",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Client-Side CSV Delimiter Parser & Column Type Inspector",
    desc: (p) => `Build a client-side RFC-4180 CSV parser and preview grid for ${p.name} supporting quoted fields, auto-detected delimiters (comma/tab/semicolon), per-column type inference (number/date/boolean/string), and summary stats.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/csv-preview-grid.html\` with raw CSV paste/sample loader, delimiter selector, inferred column-type badges, and preview table.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/csv-preview-grid.css\` styling type badges, scrollable grid headers, and malformed-row warning highlights.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/csv-preview-grid.js\` implementing class \`${toPascal(p.slug)}CsvParser\` with \`parseCsv(raw, delimiter)\`, \`inferColumnTypes(rows)\`, and \`detectDelimiter(sample)\`.`
    ]
  }
];

// Level 3 Templates (10 Points - Advanced / Algorithms, State Machines, Cryptography & Engines)
const level3Templates = [
  {
    featureFile: "dijkstra-router",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Weighted Graph Dijkstra Shortest-Path & Step-by-Step Visualizer",
    desc: (p) => `Build a weighted directed/undirected graph shortest-path routing engine for ${p.name} implementing Dijkstra's algorithm with a binary min-priority queue, path reconstruction, and interactive SVG node/edge visualization.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/dijkstra-router.html\` with interactive SVG graph canvas, source/target node selectors, edge weight editor, and shortest-path distance table.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/dijkstra-router.css\` styling graph vertices, weighted edge labels, visited frontier nodes, and glowing shortest-path highlights.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/dijkstra-router.js\` implementing class \`${toPascal(p.slug)}DijkstraRouter\` with \`addEdge(u, v, weight)\`, \`findShortestPath(start, end)\`, and \`getStepTrace(start)\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/dijkstra-router.test.mjs\` testing optimal weighted paths vs hop count, unreachable node Infinity handling, negative-weight guard, and path reconstruction using node:test.`
    ]
  },
  {
    featureFile: "fenwick-bit-tree",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Fenwick Tree (Binary Indexed Tree) Prefix Sum & Point Update Engine",
    desc: (p) => `Build an in-memory Fenwick Tree (Binary Indexed Tree) engine for ${p.name} supporting O(log n) point updates, prefix sum queries, range sum queries, and lowbit index responsibility visualization.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/fenwick-bit-tree.html\` with array initializer, point-add update inputs, range sum [L, R] query controls, and BIT array responsibility visualizer.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/fenwick-bit-tree.css\` styling BIT index cells, bitmask range bars, and active update/query path highlights.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/fenwick-bit-tree.js\` implementing class \`${toPascal(p.slug)}FenwickTree\` with \`build(arr)\`, \`update(index, delta)\`, \`prefixSum(index)\`, and \`rangeSum(l, r)\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/fenwick-bit-tree.test.mjs\` testing 1-based indexing invariants, sequential point updates, range sums, and parity against naive prefix sums using node:test.`
    ]
  },
  {
    featureFile: "suffix-array-lcp",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Suffix Array & Kasai LCP Substring Search Engine",
    desc: (p) => `Build a Suffix Array and Kasai Longest Common Prefix (LCP) index engine for ${p.name} supporting O(m log n) binary-search substring matching, longest repeated substring discovery, and distinct substring counting.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/suffix-array-lcp.html\` with corpus text input, pattern search box, sorted suffix/LCP table, and longest repeated substring card.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/suffix-array-lcp.css\` styling suffix index rows, LCP bar indicators, and matched substring range highlights.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/suffix-array-lcp.js\` implementing class \`${toPascal(p.slug)}SuffixIndex\` with \`buildSuffixArray(text)\`, \`buildLcpArray()\`, \`search(pattern)\`, and \`longestRepeatedSubstring()\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/suffix-array-lcp.test.mjs\` testing lexicographical suffix ordering, Kasai LCP correctness, multi-occurrence binary search, and distinct substring count using node:test.`
    ]
  },
  {
    featureFile: "rope-text-buffer",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Rope Binary-Tree Text Editor Buffer for O(log n) Split & Concat",
    desc: (p) => `Build a Rope binary-tree text buffer engine for ${p.name} storing leaf string chunks and subtree weight metadata to execute O(log n) character indexing, split, concatenation, insert, and delete operations on large documents.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/rope-text-buffer.html\` with insert/delete at index controls, live text output, and binary rope node weight tree visualizer.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/rope-text-buffer.css\` styling internal weight nodes, leaf chunk nodes, and rebalancing indicators.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/rope-text-buffer.js\` implementing class \`${toPascal(p.slug)}RopeBuffer\` with \`charAt(i)\`, \`insert(index, text)\`, \`delete(start, end)\`, \`slice(start, end)\`, and \`toString()\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/rope-text-buffer.test.mjs\` testing chunk splitting, mid-chunk insertion/deletion, slice boundaries, and large-string equivalence against native String using node:test.`
    ]
  },
  {
    featureFile: "gossip-protocol",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Epidemic Gossip Protocol Cluster State Dissemination Simulator",
    desc: (p) => `Build a decentralized epidemic gossip protocol simulator for ${p.name} modeling push/pull/push-pull state dissemination across cluster nodes, fanout configuration, packet loss, and convergence round telemetry.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/gossip-protocol.html\` with cluster size & fanout sliders, inject-update button, node infection grid, and round-by-round convergence chart.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/gossip-protocol.css\` styling infected vs stale node cards, gossip message pulses, and convergence progress meters.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/gossip-protocol.js\` implementing class \`${toPascal(p.slug)}GossipCluster\` with \`injectState(nodeId, key, value, version)\`, \`stepRound()\`, \`getConvergenceRatio()\`, and \`toggleNodePartition(nodeId)\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/gossip-protocol.test.mjs\` testing monotonic version wins, full cluster convergence within O(log N) rounds, and partition recovery using node:test.`
    ]
  },
  {
    featureFile: "token-scheduler-edf",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Earliest-Deadline-First (EDF) Real-Time Task Preemption Scheduler",
    desc: (p) => `Build a real-time Earliest-Deadline-First (EDF) CPU task scheduler simulator for ${p.name} computing processor utilization bounds, handling periodic task releases, preempting running jobs on tighter deadlines, and detecting deadline misses.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/token-scheduler-edf.html\` with periodic task form (execution time & period/deadline), utilization gauge, Gantt timeline chart, and miss log.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/token-scheduler-edf.css\` styling color-coded Gantt execution slices, preemption markers, and deadline-miss alert badges.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/token-scheduler-edf.js\` implementing class \`${toPascal(p.slug)}EdfScheduler\` with \`addPeriodicTask(id, execTime, period)\`, \`computeUtilization()\`, \`simulate(totalTicks)\`, and \`getMissedDeadlines()\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/token-scheduler-edf.test.mjs\` testing schedulability when U <= 1.0, preemption on earlier deadline arrival, and overload deadline miss detection using node:test.`
    ]
  },
  {
    featureFile: "count-min-sketch",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Count-Min Sketch Sub-Linear Frequency Estimator & Heavy-Hitter Tracker",
    desc: (p) => `Build a Count-Min Sketch probabilistic streaming frequency estimator for ${p.name} using pairwise-independent hash rows, conservative update mode, point frequency upper-bound queries, and Top-K heavy-hitter heap tracking.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/count-min-sketch.html\` with stream event injector, sketch matrix heatmap, exact vs estimated frequency table, and Top-K heavy hitters panel.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/count-min-sketch.css\` styling the d x w counter matrix cells, overestimation delta badges, and heavy-hitter rank cards.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/count-min-sketch.js\` implementing class \`${toPascal(p.slug)}CountMinSketch\` with \`increment(item, count)\`, \`estimate(item)\`, \`merge(otherSketch)\`, and \`getHeavyHitters(k)\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/count-min-sketch.test.mjs\` verifying never-underestimate invariant (estimate >= exact), epsilon/delta dimension sizing, and sketch merge additivity using node:test.`
    ]
  }
];

// Generate exactly 500 Issues across 40 projects:
// - 250 Level 2 tasks (7 for first 10 projects + 6 for remaining 30 = 250)
// - 250 Level 3 tasks (7 for projects 10..19 + 6 for remaining 30 = 250)
// Total = 500 issues (IDs 3001-3500), 0 duplicate (project, featureFile) pairs!

const allIssues = [];
let issueCounter = 3001;

for (let pIdx = 0; pIdx < projects.length; pIdx++) {
  const p = projects[pIdx];
  const assignedTemplates = [];

  const l2Count = pIdx < 10 ? 7 : 6;
  const l3Count = (pIdx >= 10 && pIdx < 20) ? 7 : 6;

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

const countL2 = allIssues.filter(i => i.level === 'level2').length;
const countL3 = allIssues.filter(i => i.level === 'level3').length;
const uniquePairs = new Set(allIssues.map(i => `${i.project}/${i.featureFile}`));

if (uniquePairs.size !== allIssues.length) {
  throw new Error(`Duplicate (project, featureFile) detected! Expected ${allIssues.length}, got ${uniquePairs.size}`);
}

console.log(`Generated ${allIssues.length} conflict-free issues successfully (IDs 3001-3500)!`);
console.log(`Distribution: Level 2 (${countL2}), Level 3 (${countL3})`);
console.log(`Unique (project, featureFile) pairs verified: ${uniquePairs.size}/${allIssues.length}`);

// Build scripts/create-batch23-issues.mjs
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
      "User-Agent": "CAREERFORGE-Batch23-Publisher",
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
  const levelTitle = item.level === 'level2'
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
  console.log(\`🚀 CAREERFORGE Batch 23 Issue Publisher (NSoC 2026)\`);
  console.log(\`   Total Issues in Batch: \${issues.length} (250 Level 2, 250 Level 3)\`);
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

  console.log(\`\\n✨ Batch 23 Processing Completed (\${issues.length} Issues Processed)!\\n\`);
}

run();
`;

fs.writeFileSync(path.resolve('scripts', 'create-batch23-issues.mjs'), scriptCode, 'utf-8');
console.log('Successfully written scripts/create-batch23-issues.mjs!');
