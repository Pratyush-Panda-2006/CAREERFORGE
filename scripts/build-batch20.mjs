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
    featureFile: "split-layout",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Interactive Split-Pane Resizer & Dual-View Dock",
    desc: (p) => `Build an isolated interactive split-view container for ${p.name} featuring draggable divider handles, horizontal/vertical orientation toggling, ratio snapping, and responsive collapsible panels.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/split-layout.html\` with dual resizable panes, orientation toggle switch, split ratio reset button, and content preview panels.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/split-layout.css\` styling draggable splitter gutter, active drag highlights, smooth panel transitions, and dark glassmorphic container cards.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/split-layout.js\` implementing class \`${toPascal(p.slug)}SplitPane\` with \`initDrag(handle)\`, \`setRatio(percentage)\`, \`toggleOrientation()\`, and \`saveLayoutState()\`.`
    ]
  },
  {
    featureFile: "confetti-celebration",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Canvas Particle Confetti & Celebration Trigger Engine",
    desc: (p) => `Build a lightweight, zero-dependency canvas particle confetti celebration engine for ${p.name} that simulates gravity, aerodynamic drag, multi-shape geometry (rectangles, circles, stars), and programmable burst triggers on user milestone events.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/confetti-celebration.html\` with confetti trigger button, particle count slider, shape selector dropdown, and celebration milestone card.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/confetti-celebration.css\` styling full-viewport overlay canvas, celebration modal cards, and pulse animation badges.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/confetti-celebration.js\` implementing class \`${toPascal(p.slug)}ConfettiCannon\` with \`fireBurst(originX, originY, options)\`, \`updatePhysics(delta)\`, and \`clearCanvas()\`.`
    ]
  },
  {
    featureFile: "network-radar",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Client Network Quality Monitor & Ping Latency Gauge",
    desc: (p) => `Build an isolated client-side network telemetry monitor for ${p.name} that measures HTTP round-trip latency, calculates jitter variance, renders a real-time radial ping gauge, and displays adaptive connectivity health indicators.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/network-radar.html\` with radial latency gauge canvas, ping refresh button, jitter metrics badge, and connection status pill (Online, Slow, Offline).`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/network-radar.css\` styling radial SVG/canvas speed gauge, pulsating connection beacon, and status color highlights (green/amber/rose).`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/network-radar.js\` implementing class \`${toPascal(p.slug)}NetworkRadar\` with \`measurePing()\`, \`calculateJitter(samples)\`, \`renderGauge(latencyMs)\`, and \`bindNetworkListeners()\`.`
    ]
  },
  {
    featureFile: "stepper-wizard",
    level: "level2",
    points: "5 Points",
    labels: ["nsoc26", "level2", "enhancement"],
    theme: "Multi-Step Form Wizard & Interactive Progress Stepper",
    desc: (p) => `Build a self-contained multi-step workflow wizard for ${p.name} that tracks sequence progression, enforces per-step validation gates, renders dynamic step indicator pills, and generates an aggregated review summary.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/stepper-wizard.html\` with sequential step panels, forward/back navigation buttons, step breadcrumb progress bar, and final summary review card.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/stepper-wizard.css\` styling step indicator circles with completed checkmarks, slide-in animation transitions, and validation warning banners.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/stepper-wizard.js\` implementing class \`${toPascal(p.slug)}StepWizard\` with \`nextStep()\`, \`previousStep()\`, \`validateCurrentStep()\`, and \`getFormData()\`.`
    ]
  }
];

// Level 3 Templates (10 Points - Advanced / Algorithms, State Machines, Cryptography & Engines)
const level3Templates = [
  {
    featureFile: "hyperloglog",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "HyperLogLog Distinct Element Cardinality Estimator",
    desc: (p) => `Build an in-memory HyperLogLog probabilistic cardinality estimation engine for ${p.name} that hashes incoming data streams with 32/64-bit hashing, maintains bucket register arrays, and computes harmonic mean cardinality with mathematically bounded relative error.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/hyperloglog.html\` with stream ingestion input, register bucket heatmap grid, estimated vs exact count comparison badge, and error margin readout.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/hyperloglog.css\` styling the 64-register bucket cell matrix, leading-zeros intensity color ramps, and cardinality display stats cards.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/hyperloglog.js\` implementing class \`${toPascal(p.slug)}HyperLogLog\` with \`add(item)\`, \`estimateCardinality()\`, \`countLeadingZeros(hash)\`, and \`mergeRegisters(otherHLL)\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/hyperloglog.test.mjs\` testing hashing uniformity, register maximum preservation, known stream cardinality accuracy within 5% error bounds, and register merge idempotency using node:test.`
    ]
  },
  {
    featureFile: "crdt-buffer",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Conflict-Free Replicated Data Type (CRDT) Collaborative Buffer",
    desc: (p) => `Build an isolated sequence CRDT (Conflict-Free Replicated Data Type) character buffer for ${p.name} using fractional indexing and Lamport timestamps, ensuring two simulated concurrent editor replicas always converge deterministically to identical text states without central arbitration.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/crdt-buffer.html\` with dual simulated editor textareas (Client A and Client B), network sync button, operation log inspect drawer, and convergence status badge.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/crdt-buffer.css\` styling synchronized editor split containers, operation packet travel indicators, and Lamport clock badge pills.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/crdt-buffer.js\` implementing class \`${toPascal(p.slug)}CrdtBuffer\` with \`localInsert(char, index)\`, \`localDelete(index)\`, \`applyRemoteOp(op)\`, and \`getText()\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/crdt-buffer.test.mjs\` testing concurrent conflicting insertions at identical indices, out-of-order operation convergence, delete-insert ordering, and final text equivalence across replicas using node:test.`
    ]
  },
  {
    featureFile: "vector-similarity",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "In-Browser Vector Embedding & Cosine Similarity Matcher",
    desc: (p) => `Build an in-browser high-dimensional vector similarity engine for ${p.name} that stores document embeddings, computes cosine similarity and Euclidean distance, and executes Top-K nearest neighbor ranking queries in sub-millisecond execution loops.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/vector-similarity.html\` with query vector input, similarity threshold slider, Top-K nearest neighbor results table, and distance metric toggle (Cosine / Euclidean).`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/vector-similarity.css\` styling dimensional vector chip badges, similarity percentage progress bars, and high-contrast ranking rows.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/vector-similarity.js\` implementing class \`${toPascal(p.slug)}VectorIndex\` with \`addVector(id, vector, metadata)\`, \`cosineSimilarity(vA, vB)\`, and \`queryTopK(targetVector, k)\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/vector-similarity.test.mjs\` verifying exact cosine angle calculations (orthogonal, parallel, inverse), vector normalization, Top-K ranking ordering, and empty index bounds handling using node:test.`
    ]
  },
  {
    featureFile: "finite-automaton",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Regex-to-NFA/DFA State Machine Compiler & Visualizer",
    desc: (p) => `Build a formal regular expression parser and Finite State Automaton (NFA/DFA) simulation engine for ${p.name} using Thompson's construction and powerset subset construction, visually stepping through character-by-character state transitions to validate or reject input strings.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/finite-automaton.html\` with regular expression input field, candidate test string input, step-by-step debugger button, and interactive state transition diagram view.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/finite-automaton.css\` styling state machine circular nodes, active state pulse glows, transition arrow paths, and accepted/rejected outcome banners.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/finite-automaton.js\` implementing class \`${toPascal(p.slug)}AutomatonEngine\` with \`compileRegex(pattern)\`, \`stepChar(char)\`, \`simulate(inputString)\`, and \`getTransitionTable()\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/finite-automaton.test.mjs\` testing concatenation, alternation (union), Kleene star closure, epsilon transitions, and exact string matching acceptance and rejection using node:test.`
    ]
  }
];

// Generate exactly 200 Issues across 40 projects
// Exactly 100 Level 2 tasks
// Exactly 100 Level 3 tasks
// Total = 200 tasks (5 per project)
// Projects 0 to 19 (20 projects): 3 Level 2 + 2 Level 3 (60 Level 2, 40 Level 3)
// Projects 20 to 39 (20 projects): 2 Level 2 + 3 Level 3 (40 Level 2, 60 Level 3)
// Grand totals: 100 Level 2, 100 Level 3 = 200 issues

const allIssues = [];
let issueCounter = 1801; // Continuous numbering starting from 1801!

let l2Idx = 0;
let l3Idx = 0;

for (let pIdx = 0; pIdx < projects.length; pIdx++) {
  const p = projects[pIdx];
  const assignedTemplates = [];

  let l2Count = 0;
  let l3Count = 0;

  if (pIdx < 20) {
    l2Count = 3;
    l3Count = 2;
  } else {
    l2Count = 2;
    l3Count = 3;
  }

  for (let i = 0; i < l2Count; i++) {
    assignedTemplates.push(level2Templates[l2Idx++ % level2Templates.length]);
  }
  for (let i = 0; i < l3Count; i++) {
    assignedTemplates.push(level3Templates[l3Idx++ % level3Templates.length]);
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

console.log(`Generated ${allIssues.length} conflict-free issues successfully (IDs 1801-2000)!`);
console.log(`Distribution: Level 2 (${countL2}), Level 3 (${countL3})`);

// Build scripts/create-batch20-issues.mjs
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
      "User-Agent": "CAREERFORGE-Batch20-Publisher",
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
  const levelTitle = item.level === 'level2' ? 'Level 2 (Intermediate / UI & Tools)' : 'Level 3 (Advanced / Core Engine)';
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
  console.log(\`🚀 CAREERFORGE Batch 20 Issue Publisher (NSoC 2026)\`);
  console.log(\`   Total Issues in Batch: \${issues.length} (100 Level 2, 100 Level 3)\`);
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
      while (!success && retries < 3) {
        try {
          const created = await createGithubIssue(item, body);
          console.log(\`✅ [\${i + 1}/\${issues.length}] Created Issue #\${created.number}: \${item.title}\`);
          success = true;
          // Delay to respect rate limits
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

  console.log(\`\\n✨ Batch 20 Processing Completed (\${issues.length} Issues Processed)!\\n\`);
}

run();
`;

fs.writeFileSync(path.resolve('scripts', 'create-batch20-issues.mjs'), scriptCode, 'utf-8');
console.log('Successfully written scripts/create-batch20-issues.mjs!');
