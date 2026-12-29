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

// Level 3 Templates (10 Points - Advanced / Algorithms, State Machines, Cryptography & Engines)
const level3Templates = [
  {
    featureFile: "treap-randomized",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Randomized Treap (Tree + Heap) Split & Merge Balanced Index",
    desc: (p) => `Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for ${p.name} supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/treap-randomized.html\` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/treap-randomized.css\` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/treap-randomized.js\` implementing class \`${toPascal(p.slug)}Treap\` with \`insert(key, priority)\`, \`erase(key)\`, \`split(key)\`, \`merge(left, right)\`, and \`kthElement(k)\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/treap-randomized.test.mjs\` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test.`
    ]
  },
  {
    featureFile: "union-find-rollback",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Disjoint Set Union (DSU) with Union-by-Rank & Rollback Snapshots",
    desc: (p) => `Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for ${p.name} supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/union-find-rollback.html\` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/union-find-rollback.css\` styling root leader nodes, parent-pointer links, and checkpoint stack cards.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/union-find-rollback.js\` implementing class \`${toPascal(p.slug)}RollbackDsu\` with \`find(x)\`, \`union(a, b)\`, \`snapshot()\`, \`rollback(checkpoint)\`, and \`getComponentCount()\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/union-find-rollback.test.mjs\` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test.`
    ]
  },
  {
    featureFile: "karatsuba-bigint",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Arbitrary-Precision Karatsuba Integer Multiplier & Step Profiler",
    desc: (p) => `Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for ${p.name} that multiplies 1,000+ digit integers without native \`BigInt\` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/karatsuba-bigint.html\` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/karatsuba-bigint.css\` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/karatsuba-bigint.js\` implementing class \`${toPascal(p.slug)}KaratsubaEngine\` with \`addStrings(a, b)\`, \`subStrings(a, b)\`, \`multiplyKaratsuba(a, b)\`, and \`getMetrics()\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/karatsuba-bigint.test.mjs\` verifying exact multiplication against \`BigInt\` for zero, negative, asymmetric-length, and 200-digit numbers using node:test.`
    ]
  },
  {
    featureFile: "kmp-z-matcher",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Knuth-Morris-Pratt (KMP) & Z-Algorithm Linear Pattern Matcher",
    desc: (p) => `Build a linear-time O(n + m) exact string matching engine for ${p.name} implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/kmp-z-matcher.html\` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/kmp-z-matcher.css\` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/kmp-z-matcher.js\` implementing class \`${toPascal(p.slug)}LinearMatcher\` with \`computeLps(pattern)\`, \`searchKmp(text, pattern)\`, \`computeZArray(str)\`, and \`searchZ(text, pattern)\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/kmp-z-matcher.test.mjs\` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test.`
    ]
  },
  {
    featureFile: "two-phase-commit",
    level: "level3",
    points: "10 Points",
    labels: ["nsoc26", "level3", "enhancement"],
    theme: "Distributed Two-Phase Commit (2PC) Coordinator & WAL Recovery Simulator",
    desc: (p) => `Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for ${p.name} modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.`,
    guide: (p) => [
      `Dedicated HTML: Create \`public/showcase/${p.slug}/two-phase-commit.html\` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.`,
      `Dedicated CSS: Create \`public/showcase/${p.slug}/two-phase-commit.css\` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.`,
      `Dedicated Module JS: Create \`public/showcase/${p.slug}/two-phase-commit.js\` implementing class \`${toPascal(p.slug)}TwoPhaseCoordinator\` with \`beginTransaction(txId, ops)\`, \`runPreparePhase()\`, \`runCommitOrAbort()\`, and \`recoverFromWal()\`.`,
      `Isolated Unit Test: Create \`public/showcase/${p.slug}/two-phase-commit.test.mjs\` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test.`
    ]
  }
];

// Generate exactly 200 Level 3 Issues across 40 projects (5 per project x 40 = 200)
// IDs 3501-3700, 0 duplicate (project, featureFile) pairs!

const allIssues = [];
let issueCounter = 3501;

for (let pIdx = 0; pIdx < projects.length; pIdx++) {
  const p = projects[pIdx];

  for (let i = 0; i < level3Templates.length; i++) {
    const t = level3Templates[i];
    const issueNum = issueCounter++;
    const filesList = `\`${t.featureFile}.html\`, \`${t.featureFile}.css\`, \`${t.featureFile}.js\`, \`${t.featureFile}.test.mjs\``;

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

const uniquePairs = new Set(allIssues.map(i => `${i.project}/${i.featureFile}`));
if (uniquePairs.size !== allIssues.length) {
  throw new Error(`Duplicate (project, featureFile) detected! Expected ${allIssues.length}, got ${uniquePairs.size}`);
}

console.log(`Generated ${allIssues.length} conflict-free Level 3 issues successfully (IDs 3501-3700)!`);
console.log(`Unique (project, featureFile) pairs verified: ${uniquePairs.size}/${allIssues.length}`);

// Build scripts/create-batch24-issues.mjs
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
      "User-Agent": "CAREERFORGE-Batch24-Publisher",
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
  return '### 🌸 Nexus Spring of Code 2026 (NSoC \\'26) — Issue Specification\\n\\n' +
    '**Target Showcase Directory:** \`public/showcase/' + item.project + '/\`\\n' +
    '**Difficulty Tier:** **Level 3 (Advanced / Core Engine)**\\n' +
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
  console.log(\`🚀 CAREERFORGE Batch 24 Issue Publisher (NSoC 2026)\`);
  console.log(\`   Total Issues in Batch: \${issues.length} (200 Level 3)\`);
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

  console.log(\`\\n✨ Batch 24 Processing Completed (\${issues.length} Issues Processed)!\\n\`);
}

run();
`;

fs.writeFileSync(path.resolve('scripts', 'create-batch24-issues.mjs'), scriptCode, 'utf-8');
console.log('Successfully written scripts/create-batch24-issues.mjs!');
