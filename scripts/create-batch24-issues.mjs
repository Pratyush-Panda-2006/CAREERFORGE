import { execSync } from "child_process";

const isDryRun = process.argv.includes("--dry-run");

let token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
if (!token && !isDryRun) {
  try {
    token = execSync("gh auth token", { encoding: "utf-8" }).trim();
  } catch {
    console.warn("⚠️ Could not retrieve token via `gh auth token`. Falling back to dry-run mode.");
    console.warn("   To publish issues to GitHub, ensure GITHUB_TOKEN is set or run `gh auth login`.");
  }
}

const repoEnv = process.env.GITHUB_REPOSITORY || "Pratyush-Panda-2006/CAREERFORGE";
const [owner, repo] = repoEnv.split("/");

export const issues = [
  {
    "id": 3501,
    "project": "ecommerce-store",
    "projectName": "E-Commerce Store",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[ecommerce-store] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for E-Commerce Store supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/ecommerce-store/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/ecommerce-store/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/ecommerce-store/treap-randomized.js` implementing class `EcommerceStoreTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/ecommerce-store/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3502,
    "project": "ecommerce-store",
    "projectName": "E-Commerce Store",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[ecommerce-store] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for E-Commerce Store supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/ecommerce-store/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/ecommerce-store/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/ecommerce-store/union-find-rollback.js` implementing class `EcommerceStoreRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/ecommerce-store/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3503,
    "project": "ecommerce-store",
    "projectName": "E-Commerce Store",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[ecommerce-store] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for E-Commerce Store that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/ecommerce-store/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/ecommerce-store/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/ecommerce-store/karatsuba-bigint.js` implementing class `EcommerceStoreKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/ecommerce-store/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3504,
    "project": "ecommerce-store",
    "projectName": "E-Commerce Store",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[ecommerce-store] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for E-Commerce Store implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/ecommerce-store/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/ecommerce-store/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/ecommerce-store/kmp-z-matcher.js` implementing class `EcommerceStoreLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/ecommerce-store/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3505,
    "project": "ecommerce-store",
    "projectName": "E-Commerce Store",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[ecommerce-store] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for E-Commerce Store modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/ecommerce-store/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/ecommerce-store/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/ecommerce-store/two-phase-commit.js` implementing class `EcommerceStoreTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/ecommerce-store/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3506,
    "project": "agency-studio",
    "projectName": "Agency Studio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[agency-studio] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Agency Studio supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/agency-studio/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/agency-studio/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/agency-studio/treap-randomized.js` implementing class `AgencyStudioTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/agency-studio/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3507,
    "project": "agency-studio",
    "projectName": "Agency Studio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[agency-studio] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Agency Studio supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/agency-studio/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/agency-studio/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/agency-studio/union-find-rollback.js` implementing class `AgencyStudioRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/agency-studio/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3508,
    "project": "agency-studio",
    "projectName": "Agency Studio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[agency-studio] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Agency Studio that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/agency-studio/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/agency-studio/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/agency-studio/karatsuba-bigint.js` implementing class `AgencyStudioKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/agency-studio/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3509,
    "project": "agency-studio",
    "projectName": "Agency Studio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[agency-studio] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Agency Studio implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/agency-studio/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/agency-studio/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/agency-studio/kmp-z-matcher.js` implementing class `AgencyStudioLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/agency-studio/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3510,
    "project": "agency-studio",
    "projectName": "Agency Studio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[agency-studio] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Agency Studio modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/agency-studio/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/agency-studio/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/agency-studio/two-phase-commit.js` implementing class `AgencyStudioTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/agency-studio/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3511,
    "project": "festival-hub",
    "projectName": "Festival Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[festival-hub] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Festival Hub supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/festival-hub/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/festival-hub/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/festival-hub/treap-randomized.js` implementing class `FestivalHubTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/festival-hub/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3512,
    "project": "festival-hub",
    "projectName": "Festival Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[festival-hub] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Festival Hub supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/festival-hub/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/festival-hub/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/festival-hub/union-find-rollback.js` implementing class `FestivalHubRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/festival-hub/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3513,
    "project": "festival-hub",
    "projectName": "Festival Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[festival-hub] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Festival Hub that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/festival-hub/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/festival-hub/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/festival-hub/karatsuba-bigint.js` implementing class `FestivalHubKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/festival-hub/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3514,
    "project": "festival-hub",
    "projectName": "Festival Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[festival-hub] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Festival Hub implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/festival-hub/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/festival-hub/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/festival-hub/kmp-z-matcher.js` implementing class `FestivalHubLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/festival-hub/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3515,
    "project": "festival-hub",
    "projectName": "Festival Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[festival-hub] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Festival Hub modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/festival-hub/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/festival-hub/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/festival-hub/two-phase-commit.js` implementing class `FestivalHubTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/festival-hub/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3516,
    "project": "saas-launchpad",
    "projectName": "SaaS Launchpad",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[saas-launchpad] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for SaaS Launchpad supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/saas-launchpad/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/saas-launchpad/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/saas-launchpad/treap-randomized.js` implementing class `SaasLaunchpadTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/saas-launchpad/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3517,
    "project": "saas-launchpad",
    "projectName": "SaaS Launchpad",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[saas-launchpad] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for SaaS Launchpad supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/saas-launchpad/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/saas-launchpad/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/saas-launchpad/union-find-rollback.js` implementing class `SaasLaunchpadRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/saas-launchpad/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3518,
    "project": "saas-launchpad",
    "projectName": "SaaS Launchpad",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[saas-launchpad] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for SaaS Launchpad that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/saas-launchpad/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/saas-launchpad/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/saas-launchpad/karatsuba-bigint.js` implementing class `SaasLaunchpadKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/saas-launchpad/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3519,
    "project": "saas-launchpad",
    "projectName": "SaaS Launchpad",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[saas-launchpad] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for SaaS Launchpad implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/saas-launchpad/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/saas-launchpad/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/saas-launchpad/kmp-z-matcher.js` implementing class `SaasLaunchpadLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/saas-launchpad/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3520,
    "project": "saas-launchpad",
    "projectName": "SaaS Launchpad",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[saas-launchpad] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for SaaS Launchpad modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/saas-launchpad/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/saas-launchpad/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/saas-launchpad/two-phase-commit.js` implementing class `SaasLaunchpadTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/saas-launchpad/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3521,
    "project": "developer-portfolio",
    "projectName": "Developer Portfolio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[developer-portfolio] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Developer Portfolio supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/developer-portfolio/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/developer-portfolio/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/developer-portfolio/treap-randomized.js` implementing class `DeveloperPortfolioTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/developer-portfolio/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3522,
    "project": "developer-portfolio",
    "projectName": "Developer Portfolio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[developer-portfolio] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Developer Portfolio supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/developer-portfolio/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/developer-portfolio/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/developer-portfolio/union-find-rollback.js` implementing class `DeveloperPortfolioRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/developer-portfolio/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3523,
    "project": "developer-portfolio",
    "projectName": "Developer Portfolio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[developer-portfolio] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Developer Portfolio that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/developer-portfolio/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/developer-portfolio/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/developer-portfolio/karatsuba-bigint.js` implementing class `DeveloperPortfolioKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/developer-portfolio/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3524,
    "project": "developer-portfolio",
    "projectName": "Developer Portfolio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[developer-portfolio] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Developer Portfolio implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/developer-portfolio/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/developer-portfolio/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/developer-portfolio/kmp-z-matcher.js` implementing class `DeveloperPortfolioLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/developer-portfolio/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3525,
    "project": "developer-portfolio",
    "projectName": "Developer Portfolio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[developer-portfolio] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Developer Portfolio modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/developer-portfolio/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/developer-portfolio/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/developer-portfolio/two-phase-commit.js` implementing class `DeveloperPortfolioTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/developer-portfolio/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3526,
    "project": "docs-portal",
    "projectName": "Docs Portal",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[docs-portal] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Docs Portal supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/docs-portal/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/docs-portal/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/docs-portal/treap-randomized.js` implementing class `DocsPortalTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/docs-portal/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3527,
    "project": "docs-portal",
    "projectName": "Docs Portal",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[docs-portal] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Docs Portal supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/docs-portal/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/docs-portal/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/docs-portal/union-find-rollback.js` implementing class `DocsPortalRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/docs-portal/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3528,
    "project": "docs-portal",
    "projectName": "Docs Portal",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[docs-portal] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Docs Portal that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/docs-portal/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/docs-portal/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/docs-portal/karatsuba-bigint.js` implementing class `DocsPortalKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/docs-portal/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3529,
    "project": "docs-portal",
    "projectName": "Docs Portal",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[docs-portal] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Docs Portal implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/docs-portal/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/docs-portal/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/docs-portal/kmp-z-matcher.js` implementing class `DocsPortalLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/docs-portal/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3530,
    "project": "docs-portal",
    "projectName": "Docs Portal",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[docs-portal] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Docs Portal modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/docs-portal/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/docs-portal/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/docs-portal/two-phase-commit.js` implementing class `DocsPortalTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/docs-portal/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3531,
    "project": "culinary-bistro",
    "projectName": "Culinary Bistro",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[culinary-bistro] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Culinary Bistro supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/culinary-bistro/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/culinary-bistro/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/culinary-bistro/treap-randomized.js` implementing class `CulinaryBistroTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/culinary-bistro/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3532,
    "project": "culinary-bistro",
    "projectName": "Culinary Bistro",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[culinary-bistro] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Culinary Bistro supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/culinary-bistro/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/culinary-bistro/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/culinary-bistro/union-find-rollback.js` implementing class `CulinaryBistroRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/culinary-bistro/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3533,
    "project": "culinary-bistro",
    "projectName": "Culinary Bistro",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[culinary-bistro] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Culinary Bistro that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/culinary-bistro/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/culinary-bistro/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/culinary-bistro/karatsuba-bigint.js` implementing class `CulinaryBistroKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/culinary-bistro/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3534,
    "project": "culinary-bistro",
    "projectName": "Culinary Bistro",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[culinary-bistro] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Culinary Bistro implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/culinary-bistro/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/culinary-bistro/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/culinary-bistro/kmp-z-matcher.js` implementing class `CulinaryBistroLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/culinary-bistro/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3535,
    "project": "culinary-bistro",
    "projectName": "Culinary Bistro",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[culinary-bistro] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Culinary Bistro modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/culinary-bistro/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/culinary-bistro/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/culinary-bistro/two-phase-commit.js` implementing class `CulinaryBistroTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/culinary-bistro/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3536,
    "project": "real-estate-luxe",
    "projectName": "Real Estate Luxe",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[real-estate-luxe] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Real Estate Luxe supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/real-estate-luxe/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/real-estate-luxe/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/real-estate-luxe/treap-randomized.js` implementing class `RealEstateLuxeTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/real-estate-luxe/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3537,
    "project": "real-estate-luxe",
    "projectName": "Real Estate Luxe",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[real-estate-luxe] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Real Estate Luxe supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/real-estate-luxe/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/real-estate-luxe/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/real-estate-luxe/union-find-rollback.js` implementing class `RealEstateLuxeRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/real-estate-luxe/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3538,
    "project": "real-estate-luxe",
    "projectName": "Real Estate Luxe",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[real-estate-luxe] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Real Estate Luxe that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/real-estate-luxe/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/real-estate-luxe/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/real-estate-luxe/karatsuba-bigint.js` implementing class `RealEstateLuxeKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/real-estate-luxe/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3539,
    "project": "real-estate-luxe",
    "projectName": "Real Estate Luxe",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[real-estate-luxe] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Real Estate Luxe implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/real-estate-luxe/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/real-estate-luxe/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/real-estate-luxe/kmp-z-matcher.js` implementing class `RealEstateLuxeLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/real-estate-luxe/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3540,
    "project": "real-estate-luxe",
    "projectName": "Real Estate Luxe",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[real-estate-luxe] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Real Estate Luxe modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/real-estate-luxe/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/real-estate-luxe/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/real-estate-luxe/two-phase-commit.js` implementing class `RealEstateLuxeTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/real-estate-luxe/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3541,
    "project": "fintech-vault",
    "projectName": "Fintech Vault",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[fintech-vault] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Fintech Vault supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/fintech-vault/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/fintech-vault/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/fintech-vault/treap-randomized.js` implementing class `FintechVaultTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/fintech-vault/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3542,
    "project": "fintech-vault",
    "projectName": "Fintech Vault",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[fintech-vault] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Fintech Vault supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/fintech-vault/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/fintech-vault/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/fintech-vault/union-find-rollback.js` implementing class `FintechVaultRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/fintech-vault/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3543,
    "project": "fintech-vault",
    "projectName": "Fintech Vault",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[fintech-vault] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Fintech Vault that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/fintech-vault/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/fintech-vault/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/fintech-vault/karatsuba-bigint.js` implementing class `FintechVaultKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/fintech-vault/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3544,
    "project": "fintech-vault",
    "projectName": "Fintech Vault",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[fintech-vault] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Fintech Vault implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/fintech-vault/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/fintech-vault/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/fintech-vault/kmp-z-matcher.js` implementing class `FintechVaultLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/fintech-vault/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3545,
    "project": "fintech-vault",
    "projectName": "Fintech Vault",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[fintech-vault] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Fintech Vault modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/fintech-vault/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/fintech-vault/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/fintech-vault/two-phase-commit.js` implementing class `FintechVaultTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/fintech-vault/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3546,
    "project": "gaming-esports-hub",
    "projectName": "Gaming Esports Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[gaming-esports-hub] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Gaming Esports Hub supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/gaming-esports-hub/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/gaming-esports-hub/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/gaming-esports-hub/treap-randomized.js` implementing class `GamingEsportsHubTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/gaming-esports-hub/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3547,
    "project": "gaming-esports-hub",
    "projectName": "Gaming Esports Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[gaming-esports-hub] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Gaming Esports Hub supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/gaming-esports-hub/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/gaming-esports-hub/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/gaming-esports-hub/union-find-rollback.js` implementing class `GamingEsportsHubRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/gaming-esports-hub/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3548,
    "project": "gaming-esports-hub",
    "projectName": "Gaming Esports Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[gaming-esports-hub] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Gaming Esports Hub that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/gaming-esports-hub/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/gaming-esports-hub/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/gaming-esports-hub/karatsuba-bigint.js` implementing class `GamingEsportsHubKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/gaming-esports-hub/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3549,
    "project": "gaming-esports-hub",
    "projectName": "Gaming Esports Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[gaming-esports-hub] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Gaming Esports Hub implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/gaming-esports-hub/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/gaming-esports-hub/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/gaming-esports-hub/kmp-z-matcher.js` implementing class `GamingEsportsHubLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/gaming-esports-hub/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3550,
    "project": "gaming-esports-hub",
    "projectName": "Gaming Esports Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[gaming-esports-hub] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Gaming Esports Hub modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/gaming-esports-hub/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/gaming-esports-hub/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/gaming-esports-hub/two-phase-commit.js` implementing class `GamingEsportsHubTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/gaming-esports-hub/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3551,
    "project": "health-vitality",
    "projectName": "Health Vitality",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[health-vitality] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Health Vitality supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/health-vitality/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/health-vitality/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/health-vitality/treap-randomized.js` implementing class `HealthVitalityTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/health-vitality/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3552,
    "project": "health-vitality",
    "projectName": "Health Vitality",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[health-vitality] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Health Vitality supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/health-vitality/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/health-vitality/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/health-vitality/union-find-rollback.js` implementing class `HealthVitalityRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/health-vitality/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3553,
    "project": "health-vitality",
    "projectName": "Health Vitality",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[health-vitality] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Health Vitality that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/health-vitality/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/health-vitality/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/health-vitality/karatsuba-bigint.js` implementing class `HealthVitalityKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/health-vitality/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3554,
    "project": "health-vitality",
    "projectName": "Health Vitality",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[health-vitality] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Health Vitality implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/health-vitality/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/health-vitality/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/health-vitality/kmp-z-matcher.js` implementing class `HealthVitalityLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/health-vitality/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3555,
    "project": "health-vitality",
    "projectName": "Health Vitality",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[health-vitality] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Health Vitality modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/health-vitality/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/health-vitality/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/health-vitality/two-phase-commit.js` implementing class `HealthVitalityTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/health-vitality/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3556,
    "project": "travel-odyssey",
    "projectName": "Travel Odyssey",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[travel-odyssey] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Travel Odyssey supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/travel-odyssey/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/travel-odyssey/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/travel-odyssey/treap-randomized.js` implementing class `TravelOdysseyTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/travel-odyssey/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3557,
    "project": "travel-odyssey",
    "projectName": "Travel Odyssey",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[travel-odyssey] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Travel Odyssey supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/travel-odyssey/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/travel-odyssey/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/travel-odyssey/union-find-rollback.js` implementing class `TravelOdysseyRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/travel-odyssey/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3558,
    "project": "travel-odyssey",
    "projectName": "Travel Odyssey",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[travel-odyssey] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Travel Odyssey that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/travel-odyssey/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/travel-odyssey/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/travel-odyssey/karatsuba-bigint.js` implementing class `TravelOdysseyKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/travel-odyssey/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3559,
    "project": "travel-odyssey",
    "projectName": "Travel Odyssey",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[travel-odyssey] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Travel Odyssey implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/travel-odyssey/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/travel-odyssey/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/travel-odyssey/kmp-z-matcher.js` implementing class `TravelOdysseyLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/travel-odyssey/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3560,
    "project": "travel-odyssey",
    "projectName": "Travel Odyssey",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[travel-odyssey] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Travel Odyssey modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/travel-odyssey/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/travel-odyssey/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/travel-odyssey/two-phase-commit.js` implementing class `TravelOdysseyTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/travel-odyssey/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3561,
    "project": "edtech-academy",
    "projectName": "Edtech Academy",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[edtech-academy] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Edtech Academy supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/edtech-academy/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/edtech-academy/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/edtech-academy/treap-randomized.js` implementing class `EdtechAcademyTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/edtech-academy/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3562,
    "project": "edtech-academy",
    "projectName": "Edtech Academy",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[edtech-academy] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Edtech Academy supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/edtech-academy/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/edtech-academy/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/edtech-academy/union-find-rollback.js` implementing class `EdtechAcademyRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/edtech-academy/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3563,
    "project": "edtech-academy",
    "projectName": "Edtech Academy",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[edtech-academy] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Edtech Academy that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/edtech-academy/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/edtech-academy/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/edtech-academy/karatsuba-bigint.js` implementing class `EdtechAcademyKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/edtech-academy/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3564,
    "project": "edtech-academy",
    "projectName": "Edtech Academy",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[edtech-academy] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Edtech Academy implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/edtech-academy/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/edtech-academy/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/edtech-academy/kmp-z-matcher.js` implementing class `EdtechAcademyLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/edtech-academy/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3565,
    "project": "edtech-academy",
    "projectName": "Edtech Academy",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[edtech-academy] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Edtech Academy modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/edtech-academy/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/edtech-academy/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/edtech-academy/two-phase-commit.js` implementing class `EdtechAcademyTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/edtech-academy/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3566,
    "project": "podcast-audio-stream",
    "projectName": "Podcast Audio Stream",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[podcast-audio-stream] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Podcast Audio Stream supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/podcast-audio-stream/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/podcast-audio-stream/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/podcast-audio-stream/treap-randomized.js` implementing class `PodcastAudioStreamTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/podcast-audio-stream/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3567,
    "project": "podcast-audio-stream",
    "projectName": "Podcast Audio Stream",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[podcast-audio-stream] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Podcast Audio Stream supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/podcast-audio-stream/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/podcast-audio-stream/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/podcast-audio-stream/union-find-rollback.js` implementing class `PodcastAudioStreamRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/podcast-audio-stream/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3568,
    "project": "podcast-audio-stream",
    "projectName": "Podcast Audio Stream",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[podcast-audio-stream] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Podcast Audio Stream that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/podcast-audio-stream/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/podcast-audio-stream/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/podcast-audio-stream/karatsuba-bigint.js` implementing class `PodcastAudioStreamKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/podcast-audio-stream/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3569,
    "project": "podcast-audio-stream",
    "projectName": "Podcast Audio Stream",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[podcast-audio-stream] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Podcast Audio Stream implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/podcast-audio-stream/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/podcast-audio-stream/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/podcast-audio-stream/kmp-z-matcher.js` implementing class `PodcastAudioStreamLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/podcast-audio-stream/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3570,
    "project": "podcast-audio-stream",
    "projectName": "Podcast Audio Stream",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[podcast-audio-stream] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Podcast Audio Stream modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/podcast-audio-stream/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/podcast-audio-stream/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/podcast-audio-stream/two-phase-commit.js` implementing class `PodcastAudioStreamTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/podcast-audio-stream/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3571,
    "project": "nonprofit-impact",
    "projectName": "Nonprofit Impact",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[nonprofit-impact] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Nonprofit Impact supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/nonprofit-impact/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/nonprofit-impact/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/nonprofit-impact/treap-randomized.js` implementing class `NonprofitImpactTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/nonprofit-impact/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3572,
    "project": "nonprofit-impact",
    "projectName": "Nonprofit Impact",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[nonprofit-impact] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Nonprofit Impact supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/nonprofit-impact/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/nonprofit-impact/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/nonprofit-impact/union-find-rollback.js` implementing class `NonprofitImpactRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/nonprofit-impact/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3573,
    "project": "nonprofit-impact",
    "projectName": "Nonprofit Impact",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[nonprofit-impact] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Nonprofit Impact that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/nonprofit-impact/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/nonprofit-impact/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/nonprofit-impact/karatsuba-bigint.js` implementing class `NonprofitImpactKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/nonprofit-impact/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3574,
    "project": "nonprofit-impact",
    "projectName": "Nonprofit Impact",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[nonprofit-impact] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Nonprofit Impact implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/nonprofit-impact/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/nonprofit-impact/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/nonprofit-impact/kmp-z-matcher.js` implementing class `NonprofitImpactLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/nonprofit-impact/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3575,
    "project": "nonprofit-impact",
    "projectName": "Nonprofit Impact",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[nonprofit-impact] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Nonprofit Impact modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/nonprofit-impact/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/nonprofit-impact/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/nonprofit-impact/two-phase-commit.js` implementing class `NonprofitImpactTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/nonprofit-impact/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3576,
    "project": "automotive-hypercar",
    "projectName": "Automotive Hypercar",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[automotive-hypercar] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Automotive Hypercar supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/automotive-hypercar/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/automotive-hypercar/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/automotive-hypercar/treap-randomized.js` implementing class `AutomotiveHypercarTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/automotive-hypercar/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3577,
    "project": "automotive-hypercar",
    "projectName": "Automotive Hypercar",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[automotive-hypercar] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Automotive Hypercar supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/automotive-hypercar/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/automotive-hypercar/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/automotive-hypercar/union-find-rollback.js` implementing class `AutomotiveHypercarRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/automotive-hypercar/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3578,
    "project": "automotive-hypercar",
    "projectName": "Automotive Hypercar",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[automotive-hypercar] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Automotive Hypercar that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/automotive-hypercar/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/automotive-hypercar/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/automotive-hypercar/karatsuba-bigint.js` implementing class `AutomotiveHypercarKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/automotive-hypercar/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3579,
    "project": "automotive-hypercar",
    "projectName": "Automotive Hypercar",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[automotive-hypercar] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Automotive Hypercar implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/automotive-hypercar/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/automotive-hypercar/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/automotive-hypercar/kmp-z-matcher.js` implementing class `AutomotiveHypercarLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/automotive-hypercar/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3580,
    "project": "automotive-hypercar",
    "projectName": "Automotive Hypercar",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[automotive-hypercar] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Automotive Hypercar modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/automotive-hypercar/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/automotive-hypercar/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/automotive-hypercar/two-phase-commit.js` implementing class `AutomotiveHypercarTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/automotive-hypercar/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3581,
    "project": "ai-voice-studio",
    "projectName": "AI Voice Studio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[ai-voice-studio] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for AI Voice Studio supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/ai-voice-studio/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/ai-voice-studio/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/ai-voice-studio/treap-randomized.js` implementing class `AiVoiceStudioTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/ai-voice-studio/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3582,
    "project": "ai-voice-studio",
    "projectName": "AI Voice Studio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[ai-voice-studio] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for AI Voice Studio supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/ai-voice-studio/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/ai-voice-studio/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/ai-voice-studio/union-find-rollback.js` implementing class `AiVoiceStudioRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/ai-voice-studio/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3583,
    "project": "ai-voice-studio",
    "projectName": "AI Voice Studio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[ai-voice-studio] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for AI Voice Studio that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/ai-voice-studio/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/ai-voice-studio/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/ai-voice-studio/karatsuba-bigint.js` implementing class `AiVoiceStudioKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/ai-voice-studio/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3584,
    "project": "ai-voice-studio",
    "projectName": "AI Voice Studio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[ai-voice-studio] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for AI Voice Studio implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/ai-voice-studio/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/ai-voice-studio/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/ai-voice-studio/kmp-z-matcher.js` implementing class `AiVoiceStudioLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/ai-voice-studio/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3585,
    "project": "ai-voice-studio",
    "projectName": "AI Voice Studio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[ai-voice-studio] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for AI Voice Studio modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/ai-voice-studio/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/ai-voice-studio/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/ai-voice-studio/two-phase-commit.js` implementing class `AiVoiceStudioTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/ai-voice-studio/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3586,
    "project": "cybersecurity-sentinel",
    "projectName": "Cybersecurity Sentinel",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[cybersecurity-sentinel] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Cybersecurity Sentinel supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/cybersecurity-sentinel/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/cybersecurity-sentinel/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/cybersecurity-sentinel/treap-randomized.js` implementing class `CybersecuritySentinelTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/cybersecurity-sentinel/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3587,
    "project": "cybersecurity-sentinel",
    "projectName": "Cybersecurity Sentinel",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[cybersecurity-sentinel] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Cybersecurity Sentinel supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/cybersecurity-sentinel/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/cybersecurity-sentinel/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/cybersecurity-sentinel/union-find-rollback.js` implementing class `CybersecuritySentinelRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/cybersecurity-sentinel/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3588,
    "project": "cybersecurity-sentinel",
    "projectName": "Cybersecurity Sentinel",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[cybersecurity-sentinel] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Cybersecurity Sentinel that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/cybersecurity-sentinel/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/cybersecurity-sentinel/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/cybersecurity-sentinel/karatsuba-bigint.js` implementing class `CybersecuritySentinelKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/cybersecurity-sentinel/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3589,
    "project": "cybersecurity-sentinel",
    "projectName": "Cybersecurity Sentinel",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[cybersecurity-sentinel] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Cybersecurity Sentinel implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/cybersecurity-sentinel/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/cybersecurity-sentinel/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/cybersecurity-sentinel/kmp-z-matcher.js` implementing class `CybersecuritySentinelLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/cybersecurity-sentinel/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3590,
    "project": "cybersecurity-sentinel",
    "projectName": "Cybersecurity Sentinel",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[cybersecurity-sentinel] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Cybersecurity Sentinel modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/cybersecurity-sentinel/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/cybersecurity-sentinel/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/cybersecurity-sentinel/two-phase-commit.js` implementing class `CybersecuritySentinelTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/cybersecurity-sentinel/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3591,
    "project": "luxury-realms",
    "projectName": "Luxury Realms",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[luxury-realms] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Luxury Realms supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/luxury-realms/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/luxury-realms/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/luxury-realms/treap-randomized.js` implementing class `LuxuryRealmsTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/luxury-realms/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3592,
    "project": "luxury-realms",
    "projectName": "Luxury Realms",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[luxury-realms] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Luxury Realms supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/luxury-realms/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/luxury-realms/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/luxury-realms/union-find-rollback.js` implementing class `LuxuryRealmsRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/luxury-realms/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3593,
    "project": "luxury-realms",
    "projectName": "Luxury Realms",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[luxury-realms] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Luxury Realms that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/luxury-realms/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/luxury-realms/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/luxury-realms/karatsuba-bigint.js` implementing class `LuxuryRealmsKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/luxury-realms/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3594,
    "project": "luxury-realms",
    "projectName": "Luxury Realms",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[luxury-realms] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Luxury Realms implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/luxury-realms/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/luxury-realms/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/luxury-realms/kmp-z-matcher.js` implementing class `LuxuryRealmsLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/luxury-realms/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3595,
    "project": "luxury-realms",
    "projectName": "Luxury Realms",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[luxury-realms] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Luxury Realms modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/luxury-realms/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/luxury-realms/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/luxury-realms/two-phase-commit.js` implementing class `LuxuryRealmsTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/luxury-realms/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3596,
    "project": "crypto-exchange-pro",
    "projectName": "Crypto Exchange Pro",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[crypto-exchange-pro] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Crypto Exchange Pro supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/crypto-exchange-pro/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/crypto-exchange-pro/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/crypto-exchange-pro/treap-randomized.js` implementing class `CryptoExchangeProTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/crypto-exchange-pro/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3597,
    "project": "crypto-exchange-pro",
    "projectName": "Crypto Exchange Pro",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[crypto-exchange-pro] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Crypto Exchange Pro supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/crypto-exchange-pro/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/crypto-exchange-pro/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/crypto-exchange-pro/union-find-rollback.js` implementing class `CryptoExchangeProRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/crypto-exchange-pro/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3598,
    "project": "crypto-exchange-pro",
    "projectName": "Crypto Exchange Pro",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[crypto-exchange-pro] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Crypto Exchange Pro that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/crypto-exchange-pro/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/crypto-exchange-pro/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/crypto-exchange-pro/karatsuba-bigint.js` implementing class `CryptoExchangeProKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/crypto-exchange-pro/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3599,
    "project": "crypto-exchange-pro",
    "projectName": "Crypto Exchange Pro",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[crypto-exchange-pro] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Crypto Exchange Pro implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/crypto-exchange-pro/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/crypto-exchange-pro/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/crypto-exchange-pro/kmp-z-matcher.js` implementing class `CryptoExchangeProLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/crypto-exchange-pro/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3600,
    "project": "crypto-exchange-pro",
    "projectName": "Crypto Exchange Pro",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[crypto-exchange-pro] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Crypto Exchange Pro modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/crypto-exchange-pro/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/crypto-exchange-pro/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/crypto-exchange-pro/two-phase-commit.js` implementing class `CryptoExchangeProTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/crypto-exchange-pro/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3601,
    "project": "aerospace-orbiter",
    "projectName": "Aerospace Orbiter",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[aerospace-orbiter] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Aerospace Orbiter supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/aerospace-orbiter/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/aerospace-orbiter/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/aerospace-orbiter/treap-randomized.js` implementing class `AerospaceOrbiterTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/aerospace-orbiter/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3602,
    "project": "aerospace-orbiter",
    "projectName": "Aerospace Orbiter",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[aerospace-orbiter] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Aerospace Orbiter supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/aerospace-orbiter/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/aerospace-orbiter/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/aerospace-orbiter/union-find-rollback.js` implementing class `AerospaceOrbiterRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/aerospace-orbiter/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3603,
    "project": "aerospace-orbiter",
    "projectName": "Aerospace Orbiter",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[aerospace-orbiter] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Aerospace Orbiter that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/aerospace-orbiter/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/aerospace-orbiter/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/aerospace-orbiter/karatsuba-bigint.js` implementing class `AerospaceOrbiterKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/aerospace-orbiter/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3604,
    "project": "aerospace-orbiter",
    "projectName": "Aerospace Orbiter",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[aerospace-orbiter] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Aerospace Orbiter implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/aerospace-orbiter/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/aerospace-orbiter/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/aerospace-orbiter/kmp-z-matcher.js` implementing class `AerospaceOrbiterLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/aerospace-orbiter/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3605,
    "project": "aerospace-orbiter",
    "projectName": "Aerospace Orbiter",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[aerospace-orbiter] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Aerospace Orbiter modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/aerospace-orbiter/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/aerospace-orbiter/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/aerospace-orbiter/two-phase-commit.js` implementing class `AerospaceOrbiterTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/aerospace-orbiter/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3606,
    "project": "quantum-forge",
    "projectName": "Quantum Forge",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[quantum-forge] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Quantum Forge supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/quantum-forge/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/quantum-forge/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/quantum-forge/treap-randomized.js` implementing class `QuantumForgeTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/quantum-forge/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3607,
    "project": "quantum-forge",
    "projectName": "Quantum Forge",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[quantum-forge] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Quantum Forge supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/quantum-forge/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/quantum-forge/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/quantum-forge/union-find-rollback.js` implementing class `QuantumForgeRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/quantum-forge/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3608,
    "project": "quantum-forge",
    "projectName": "Quantum Forge",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[quantum-forge] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Quantum Forge that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/quantum-forge/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/quantum-forge/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/quantum-forge/karatsuba-bigint.js` implementing class `QuantumForgeKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/quantum-forge/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3609,
    "project": "quantum-forge",
    "projectName": "Quantum Forge",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[quantum-forge] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Quantum Forge implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/quantum-forge/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/quantum-forge/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/quantum-forge/kmp-z-matcher.js` implementing class `QuantumForgeLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/quantum-forge/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3610,
    "project": "quantum-forge",
    "projectName": "Quantum Forge",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[quantum-forge] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Quantum Forge modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/quantum-forge/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/quantum-forge/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/quantum-forge/two-phase-commit.js` implementing class `QuantumForgeTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/quantum-forge/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3611,
    "project": "biotech-genomics",
    "projectName": "Biotech Genomics",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[biotech-genomics] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Biotech Genomics supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/biotech-genomics/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/biotech-genomics/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/biotech-genomics/treap-randomized.js` implementing class `BiotechGenomicsTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/biotech-genomics/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3612,
    "project": "biotech-genomics",
    "projectName": "Biotech Genomics",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[biotech-genomics] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Biotech Genomics supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/biotech-genomics/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/biotech-genomics/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/biotech-genomics/union-find-rollback.js` implementing class `BiotechGenomicsRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/biotech-genomics/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3613,
    "project": "biotech-genomics",
    "projectName": "Biotech Genomics",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[biotech-genomics] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Biotech Genomics that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/biotech-genomics/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/biotech-genomics/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/biotech-genomics/karatsuba-bigint.js` implementing class `BiotechGenomicsKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/biotech-genomics/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3614,
    "project": "biotech-genomics",
    "projectName": "Biotech Genomics",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[biotech-genomics] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Biotech Genomics implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/biotech-genomics/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/biotech-genomics/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/biotech-genomics/kmp-z-matcher.js` implementing class `BiotechGenomicsLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/biotech-genomics/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3615,
    "project": "biotech-genomics",
    "projectName": "Biotech Genomics",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[biotech-genomics] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Biotech Genomics modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/biotech-genomics/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/biotech-genomics/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/biotech-genomics/two-phase-commit.js` implementing class `BiotechGenomicsTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/biotech-genomics/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3616,
    "project": "smart-iot-nexus",
    "projectName": "Smart IoT Nexus",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[smart-iot-nexus] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Smart IoT Nexus supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/smart-iot-nexus/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/smart-iot-nexus/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/smart-iot-nexus/treap-randomized.js` implementing class `SmartIotNexusTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/smart-iot-nexus/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3617,
    "project": "smart-iot-nexus",
    "projectName": "Smart IoT Nexus",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[smart-iot-nexus] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Smart IoT Nexus supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/smart-iot-nexus/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/smart-iot-nexus/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/smart-iot-nexus/union-find-rollback.js` implementing class `SmartIotNexusRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/smart-iot-nexus/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3618,
    "project": "smart-iot-nexus",
    "projectName": "Smart IoT Nexus",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[smart-iot-nexus] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Smart IoT Nexus that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/smart-iot-nexus/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/smart-iot-nexus/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/smart-iot-nexus/karatsuba-bigint.js` implementing class `SmartIotNexusKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/smart-iot-nexus/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3619,
    "project": "smart-iot-nexus",
    "projectName": "Smart IoT Nexus",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[smart-iot-nexus] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Smart IoT Nexus implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/smart-iot-nexus/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/smart-iot-nexus/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/smart-iot-nexus/kmp-z-matcher.js` implementing class `SmartIotNexusLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/smart-iot-nexus/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3620,
    "project": "smart-iot-nexus",
    "projectName": "Smart IoT Nexus",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[smart-iot-nexus] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Smart IoT Nexus modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/smart-iot-nexus/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/smart-iot-nexus/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/smart-iot-nexus/two-phase-commit.js` implementing class `SmartIotNexusTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/smart-iot-nexus/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3621,
    "project": "defi-yield-matrix",
    "projectName": "DeFi Yield Matrix",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[defi-yield-matrix] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for DeFi Yield Matrix supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/defi-yield-matrix/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/defi-yield-matrix/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/defi-yield-matrix/treap-randomized.js` implementing class `DefiYieldMatrixTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/defi-yield-matrix/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3622,
    "project": "defi-yield-matrix",
    "projectName": "DeFi Yield Matrix",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[defi-yield-matrix] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for DeFi Yield Matrix supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/defi-yield-matrix/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/defi-yield-matrix/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/defi-yield-matrix/union-find-rollback.js` implementing class `DefiYieldMatrixRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/defi-yield-matrix/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3623,
    "project": "defi-yield-matrix",
    "projectName": "DeFi Yield Matrix",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[defi-yield-matrix] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for DeFi Yield Matrix that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/defi-yield-matrix/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/defi-yield-matrix/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/defi-yield-matrix/karatsuba-bigint.js` implementing class `DefiYieldMatrixKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/defi-yield-matrix/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3624,
    "project": "defi-yield-matrix",
    "projectName": "DeFi Yield Matrix",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[defi-yield-matrix] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for DeFi Yield Matrix implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/defi-yield-matrix/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/defi-yield-matrix/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/defi-yield-matrix/kmp-z-matcher.js` implementing class `DefiYieldMatrixLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/defi-yield-matrix/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3625,
    "project": "defi-yield-matrix",
    "projectName": "DeFi Yield Matrix",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[defi-yield-matrix] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for DeFi Yield Matrix modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/defi-yield-matrix/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/defi-yield-matrix/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/defi-yield-matrix/two-phase-commit.js` implementing class `DefiYieldMatrixTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/defi-yield-matrix/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3626,
    "project": "virtual-museum-3d",
    "projectName": "Virtual Museum 3D",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[virtual-museum-3d] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Virtual Museum 3D supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/virtual-museum-3d/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/virtual-museum-3d/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/virtual-museum-3d/treap-randomized.js` implementing class `VirtualMuseum3dTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/virtual-museum-3d/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3627,
    "project": "virtual-museum-3d",
    "projectName": "Virtual Museum 3D",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[virtual-museum-3d] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Virtual Museum 3D supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/virtual-museum-3d/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/virtual-museum-3d/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/virtual-museum-3d/union-find-rollback.js` implementing class `VirtualMuseum3dRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/virtual-museum-3d/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3628,
    "project": "virtual-museum-3d",
    "projectName": "Virtual Museum 3D",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[virtual-museum-3d] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Virtual Museum 3D that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/virtual-museum-3d/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/virtual-museum-3d/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/virtual-museum-3d/karatsuba-bigint.js` implementing class `VirtualMuseum3dKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/virtual-museum-3d/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3629,
    "project": "virtual-museum-3d",
    "projectName": "Virtual Museum 3D",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[virtual-museum-3d] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Virtual Museum 3D implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/virtual-museum-3d/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/virtual-museum-3d/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/virtual-museum-3d/kmp-z-matcher.js` implementing class `VirtualMuseum3dLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/virtual-museum-3d/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3630,
    "project": "virtual-museum-3d",
    "projectName": "Virtual Museum 3D",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[virtual-museum-3d] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Virtual Museum 3D modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/virtual-museum-3d/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/virtual-museum-3d/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/virtual-museum-3d/two-phase-commit.js` implementing class `VirtualMuseum3dTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/virtual-museum-3d/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3631,
    "project": "renewable-microgrid",
    "projectName": "Renewable Microgrid",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[renewable-microgrid] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Renewable Microgrid supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/renewable-microgrid/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/renewable-microgrid/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/renewable-microgrid/treap-randomized.js` implementing class `RenewableMicrogridTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/renewable-microgrid/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3632,
    "project": "renewable-microgrid",
    "projectName": "Renewable Microgrid",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[renewable-microgrid] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Renewable Microgrid supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/renewable-microgrid/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/renewable-microgrid/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/renewable-microgrid/union-find-rollback.js` implementing class `RenewableMicrogridRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/renewable-microgrid/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3633,
    "project": "renewable-microgrid",
    "projectName": "Renewable Microgrid",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[renewable-microgrid] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Renewable Microgrid that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/renewable-microgrid/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/renewable-microgrid/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/renewable-microgrid/karatsuba-bigint.js` implementing class `RenewableMicrogridKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/renewable-microgrid/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3634,
    "project": "renewable-microgrid",
    "projectName": "Renewable Microgrid",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[renewable-microgrid] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Renewable Microgrid implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/renewable-microgrid/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/renewable-microgrid/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/renewable-microgrid/kmp-z-matcher.js` implementing class `RenewableMicrogridLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/renewable-microgrid/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3635,
    "project": "renewable-microgrid",
    "projectName": "Renewable Microgrid",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[renewable-microgrid] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Renewable Microgrid modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/renewable-microgrid/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/renewable-microgrid/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/renewable-microgrid/two-phase-commit.js` implementing class `RenewableMicrogridTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/renewable-microgrid/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3636,
    "project": "vr-metaverse-hub",
    "projectName": "VR Metaverse Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[vr-metaverse-hub] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for VR Metaverse Hub supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/vr-metaverse-hub/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/vr-metaverse-hub/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/vr-metaverse-hub/treap-randomized.js` implementing class `VrMetaverseHubTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/vr-metaverse-hub/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3637,
    "project": "vr-metaverse-hub",
    "projectName": "VR Metaverse Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[vr-metaverse-hub] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for VR Metaverse Hub supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/vr-metaverse-hub/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/vr-metaverse-hub/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/vr-metaverse-hub/union-find-rollback.js` implementing class `VrMetaverseHubRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/vr-metaverse-hub/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3638,
    "project": "vr-metaverse-hub",
    "projectName": "VR Metaverse Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[vr-metaverse-hub] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for VR Metaverse Hub that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/vr-metaverse-hub/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/vr-metaverse-hub/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/vr-metaverse-hub/karatsuba-bigint.js` implementing class `VrMetaverseHubKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/vr-metaverse-hub/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3639,
    "project": "vr-metaverse-hub",
    "projectName": "VR Metaverse Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[vr-metaverse-hub] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for VR Metaverse Hub implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/vr-metaverse-hub/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/vr-metaverse-hub/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/vr-metaverse-hub/kmp-z-matcher.js` implementing class `VrMetaverseHubLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/vr-metaverse-hub/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3640,
    "project": "vr-metaverse-hub",
    "projectName": "VR Metaverse Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[vr-metaverse-hub] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for VR Metaverse Hub modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/vr-metaverse-hub/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/vr-metaverse-hub/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/vr-metaverse-hub/two-phase-commit.js` implementing class `VrMetaverseHubTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/vr-metaverse-hub/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3641,
    "project": "supply-chain-logistics",
    "projectName": "Supply Chain Logistics",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[supply-chain-logistics] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Supply Chain Logistics supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/supply-chain-logistics/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/supply-chain-logistics/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/supply-chain-logistics/treap-randomized.js` implementing class `SupplyChainLogisticsTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/supply-chain-logistics/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3642,
    "project": "supply-chain-logistics",
    "projectName": "Supply Chain Logistics",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[supply-chain-logistics] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Supply Chain Logistics supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/supply-chain-logistics/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/supply-chain-logistics/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/supply-chain-logistics/union-find-rollback.js` implementing class `SupplyChainLogisticsRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/supply-chain-logistics/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3643,
    "project": "supply-chain-logistics",
    "projectName": "Supply Chain Logistics",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[supply-chain-logistics] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Supply Chain Logistics that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/supply-chain-logistics/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/supply-chain-logistics/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/supply-chain-logistics/karatsuba-bigint.js` implementing class `SupplyChainLogisticsKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/supply-chain-logistics/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3644,
    "project": "supply-chain-logistics",
    "projectName": "Supply Chain Logistics",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[supply-chain-logistics] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Supply Chain Logistics implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/supply-chain-logistics/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/supply-chain-logistics/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/supply-chain-logistics/kmp-z-matcher.js` implementing class `SupplyChainLogisticsLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/supply-chain-logistics/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3645,
    "project": "supply-chain-logistics",
    "projectName": "Supply Chain Logistics",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[supply-chain-logistics] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Supply Chain Logistics modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/supply-chain-logistics/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/supply-chain-logistics/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/supply-chain-logistics/two-phase-commit.js` implementing class `SupplyChainLogisticsTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/supply-chain-logistics/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3646,
    "project": "robotics-automata",
    "projectName": "Robotics Automata",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[robotics-automata] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Robotics Automata supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/robotics-automata/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/robotics-automata/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/robotics-automata/treap-randomized.js` implementing class `RoboticsAutomataTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/robotics-automata/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3647,
    "project": "robotics-automata",
    "projectName": "Robotics Automata",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[robotics-automata] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Robotics Automata supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/robotics-automata/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/robotics-automata/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/robotics-automata/union-find-rollback.js` implementing class `RoboticsAutomataRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/robotics-automata/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3648,
    "project": "robotics-automata",
    "projectName": "Robotics Automata",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[robotics-automata] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Robotics Automata that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/robotics-automata/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/robotics-automata/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/robotics-automata/karatsuba-bigint.js` implementing class `RoboticsAutomataKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/robotics-automata/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3649,
    "project": "robotics-automata",
    "projectName": "Robotics Automata",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[robotics-automata] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Robotics Automata implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/robotics-automata/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/robotics-automata/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/robotics-automata/kmp-z-matcher.js` implementing class `RoboticsAutomataLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/robotics-automata/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3650,
    "project": "robotics-automata",
    "projectName": "Robotics Automata",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[robotics-automata] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Robotics Automata modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/robotics-automata/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/robotics-automata/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/robotics-automata/two-phase-commit.js` implementing class `RoboticsAutomataTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/robotics-automata/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3651,
    "project": "neurotech-interface",
    "projectName": "Neurotech Interface",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[neurotech-interface] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Neurotech Interface supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/neurotech-interface/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/neurotech-interface/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/neurotech-interface/treap-randomized.js` implementing class `NeurotechInterfaceTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/neurotech-interface/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3652,
    "project": "neurotech-interface",
    "projectName": "Neurotech Interface",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[neurotech-interface] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Neurotech Interface supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/neurotech-interface/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/neurotech-interface/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/neurotech-interface/union-find-rollback.js` implementing class `NeurotechInterfaceRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/neurotech-interface/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3653,
    "project": "neurotech-interface",
    "projectName": "Neurotech Interface",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[neurotech-interface] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Neurotech Interface that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/neurotech-interface/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/neurotech-interface/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/neurotech-interface/karatsuba-bigint.js` implementing class `NeurotechInterfaceKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/neurotech-interface/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3654,
    "project": "neurotech-interface",
    "projectName": "Neurotech Interface",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[neurotech-interface] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Neurotech Interface implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/neurotech-interface/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/neurotech-interface/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/neurotech-interface/kmp-z-matcher.js` implementing class `NeurotechInterfaceLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/neurotech-interface/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3655,
    "project": "neurotech-interface",
    "projectName": "Neurotech Interface",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[neurotech-interface] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Neurotech Interface modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/neurotech-interface/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/neurotech-interface/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/neurotech-interface/two-phase-commit.js` implementing class `NeurotechInterfaceTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/neurotech-interface/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3656,
    "project": "weather-radar-atlas",
    "projectName": "Weather Radar Atlas",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[weather-radar-atlas] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Weather Radar Atlas supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/weather-radar-atlas/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/weather-radar-atlas/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/weather-radar-atlas/treap-randomized.js` implementing class `WeatherRadarAtlasTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/weather-radar-atlas/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3657,
    "project": "weather-radar-atlas",
    "projectName": "Weather Radar Atlas",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[weather-radar-atlas] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Weather Radar Atlas supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/weather-radar-atlas/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/weather-radar-atlas/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/weather-radar-atlas/union-find-rollback.js` implementing class `WeatherRadarAtlasRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/weather-radar-atlas/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3658,
    "project": "weather-radar-atlas",
    "projectName": "Weather Radar Atlas",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[weather-radar-atlas] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Weather Radar Atlas that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/weather-radar-atlas/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/weather-radar-atlas/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/weather-radar-atlas/karatsuba-bigint.js` implementing class `WeatherRadarAtlasKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/weather-radar-atlas/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3659,
    "project": "weather-radar-atlas",
    "projectName": "Weather Radar Atlas",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[weather-radar-atlas] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Weather Radar Atlas implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/weather-radar-atlas/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/weather-radar-atlas/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/weather-radar-atlas/kmp-z-matcher.js` implementing class `WeatherRadarAtlasLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/weather-radar-atlas/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3660,
    "project": "weather-radar-atlas",
    "projectName": "Weather Radar Atlas",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[weather-radar-atlas] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Weather Radar Atlas modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/weather-radar-atlas/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/weather-radar-atlas/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/weather-radar-atlas/two-phase-commit.js` implementing class `WeatherRadarAtlasTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/weather-radar-atlas/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3661,
    "project": "streaming-cinema-hub",
    "projectName": "Streaming Cinema Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[streaming-cinema-hub] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Streaming Cinema Hub supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/streaming-cinema-hub/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/streaming-cinema-hub/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/streaming-cinema-hub/treap-randomized.js` implementing class `StreamingCinemaHubTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/streaming-cinema-hub/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3662,
    "project": "streaming-cinema-hub",
    "projectName": "Streaming Cinema Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[streaming-cinema-hub] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Streaming Cinema Hub supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/streaming-cinema-hub/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/streaming-cinema-hub/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/streaming-cinema-hub/union-find-rollback.js` implementing class `StreamingCinemaHubRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/streaming-cinema-hub/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3663,
    "project": "streaming-cinema-hub",
    "projectName": "Streaming Cinema Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[streaming-cinema-hub] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Streaming Cinema Hub that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/streaming-cinema-hub/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/streaming-cinema-hub/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/streaming-cinema-hub/karatsuba-bigint.js` implementing class `StreamingCinemaHubKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/streaming-cinema-hub/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3664,
    "project": "streaming-cinema-hub",
    "projectName": "Streaming Cinema Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[streaming-cinema-hub] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Streaming Cinema Hub implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/streaming-cinema-hub/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/streaming-cinema-hub/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/streaming-cinema-hub/kmp-z-matcher.js` implementing class `StreamingCinemaHubLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/streaming-cinema-hub/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3665,
    "project": "streaming-cinema-hub",
    "projectName": "Streaming Cinema Hub",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[streaming-cinema-hub] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Streaming Cinema Hub modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/streaming-cinema-hub/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/streaming-cinema-hub/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/streaming-cinema-hub/two-phase-commit.js` implementing class `StreamingCinemaHubTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/streaming-cinema-hub/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3666,
    "project": "fitness-crossfit-pro",
    "projectName": "Fitness Crossfit Pro",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[fitness-crossfit-pro] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Fitness Crossfit Pro supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/fitness-crossfit-pro/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/fitness-crossfit-pro/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/fitness-crossfit-pro/treap-randomized.js` implementing class `FitnessCrossfitProTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/fitness-crossfit-pro/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3667,
    "project": "fitness-crossfit-pro",
    "projectName": "Fitness Crossfit Pro",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[fitness-crossfit-pro] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Fitness Crossfit Pro supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/fitness-crossfit-pro/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/fitness-crossfit-pro/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/fitness-crossfit-pro/union-find-rollback.js` implementing class `FitnessCrossfitProRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/fitness-crossfit-pro/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3668,
    "project": "fitness-crossfit-pro",
    "projectName": "Fitness Crossfit Pro",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[fitness-crossfit-pro] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Fitness Crossfit Pro that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/fitness-crossfit-pro/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/fitness-crossfit-pro/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/fitness-crossfit-pro/karatsuba-bigint.js` implementing class `FitnessCrossfitProKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/fitness-crossfit-pro/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3669,
    "project": "fitness-crossfit-pro",
    "projectName": "Fitness Crossfit Pro",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[fitness-crossfit-pro] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Fitness Crossfit Pro implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/fitness-crossfit-pro/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/fitness-crossfit-pro/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/fitness-crossfit-pro/kmp-z-matcher.js` implementing class `FitnessCrossfitProLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/fitness-crossfit-pro/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3670,
    "project": "fitness-crossfit-pro",
    "projectName": "Fitness Crossfit Pro",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[fitness-crossfit-pro] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Fitness Crossfit Pro modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/fitness-crossfit-pro/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/fitness-crossfit-pro/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/fitness-crossfit-pro/two-phase-commit.js` implementing class `FitnessCrossfitProTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/fitness-crossfit-pro/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3671,
    "project": "charity-microloans",
    "projectName": "Charity Microloans",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[charity-microloans] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Charity Microloans supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/charity-microloans/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/charity-microloans/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/charity-microloans/treap-randomized.js` implementing class `CharityMicroloansTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/charity-microloans/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3672,
    "project": "charity-microloans",
    "projectName": "Charity Microloans",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[charity-microloans] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Charity Microloans supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/charity-microloans/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/charity-microloans/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/charity-microloans/union-find-rollback.js` implementing class `CharityMicroloansRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/charity-microloans/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3673,
    "project": "charity-microloans",
    "projectName": "Charity Microloans",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[charity-microloans] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Charity Microloans that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/charity-microloans/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/charity-microloans/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/charity-microloans/karatsuba-bigint.js` implementing class `CharityMicroloansKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/charity-microloans/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3674,
    "project": "charity-microloans",
    "projectName": "Charity Microloans",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[charity-microloans] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Charity Microloans implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/charity-microloans/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/charity-microloans/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/charity-microloans/kmp-z-matcher.js` implementing class `CharityMicroloansLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/charity-microloans/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3675,
    "project": "charity-microloans",
    "projectName": "Charity Microloans",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[charity-microloans] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Charity Microloans modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/charity-microloans/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/charity-microloans/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/charity-microloans/two-phase-commit.js` implementing class `CharityMicroloansTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/charity-microloans/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3676,
    "project": "drone-delivery-skyway",
    "projectName": "Drone Delivery Skyway",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[drone-delivery-skyway] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Drone Delivery Skyway supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/drone-delivery-skyway/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/drone-delivery-skyway/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/drone-delivery-skyway/treap-randomized.js` implementing class `DroneDeliverySkywayTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/drone-delivery-skyway/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3677,
    "project": "drone-delivery-skyway",
    "projectName": "Drone Delivery Skyway",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[drone-delivery-skyway] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Drone Delivery Skyway supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/drone-delivery-skyway/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/drone-delivery-skyway/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/drone-delivery-skyway/union-find-rollback.js` implementing class `DroneDeliverySkywayRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/drone-delivery-skyway/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3678,
    "project": "drone-delivery-skyway",
    "projectName": "Drone Delivery Skyway",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[drone-delivery-skyway] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Drone Delivery Skyway that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/drone-delivery-skyway/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/drone-delivery-skyway/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/drone-delivery-skyway/karatsuba-bigint.js` implementing class `DroneDeliverySkywayKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/drone-delivery-skyway/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3679,
    "project": "drone-delivery-skyway",
    "projectName": "Drone Delivery Skyway",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[drone-delivery-skyway] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Drone Delivery Skyway implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/drone-delivery-skyway/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/drone-delivery-skyway/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/drone-delivery-skyway/kmp-z-matcher.js` implementing class `DroneDeliverySkywayLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/drone-delivery-skyway/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3680,
    "project": "drone-delivery-skyway",
    "projectName": "Drone Delivery Skyway",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[drone-delivery-skyway] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Drone Delivery Skyway modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/drone-delivery-skyway/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/drone-delivery-skyway/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/drone-delivery-skyway/two-phase-commit.js` implementing class `DroneDeliverySkywayTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/drone-delivery-skyway/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3681,
    "project": "music-daw-studio",
    "projectName": "Music DAW Studio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[music-daw-studio] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Music DAW Studio supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/music-daw-studio/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/music-daw-studio/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/music-daw-studio/treap-randomized.js` implementing class `MusicDawStudioTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/music-daw-studio/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3682,
    "project": "music-daw-studio",
    "projectName": "Music DAW Studio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[music-daw-studio] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Music DAW Studio supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/music-daw-studio/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/music-daw-studio/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/music-daw-studio/union-find-rollback.js` implementing class `MusicDawStudioRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/music-daw-studio/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3683,
    "project": "music-daw-studio",
    "projectName": "Music DAW Studio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[music-daw-studio] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Music DAW Studio that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/music-daw-studio/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/music-daw-studio/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/music-daw-studio/karatsuba-bigint.js` implementing class `MusicDawStudioKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/music-daw-studio/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3684,
    "project": "music-daw-studio",
    "projectName": "Music DAW Studio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[music-daw-studio] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Music DAW Studio implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/music-daw-studio/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/music-daw-studio/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/music-daw-studio/kmp-z-matcher.js` implementing class `MusicDawStudioLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/music-daw-studio/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3685,
    "project": "music-daw-studio",
    "projectName": "Music DAW Studio",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[music-daw-studio] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Music DAW Studio modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/music-daw-studio/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/music-daw-studio/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/music-daw-studio/two-phase-commit.js` implementing class `MusicDawStudioTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/music-daw-studio/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3686,
    "project": "pet-adoption-haven",
    "projectName": "Pet Adoption Haven",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[pet-adoption-haven] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Pet Adoption Haven supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/pet-adoption-haven/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/pet-adoption-haven/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/pet-adoption-haven/treap-randomized.js` implementing class `PetAdoptionHavenTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/pet-adoption-haven/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3687,
    "project": "pet-adoption-haven",
    "projectName": "Pet Adoption Haven",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[pet-adoption-haven] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Pet Adoption Haven supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/pet-adoption-haven/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/pet-adoption-haven/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/pet-adoption-haven/union-find-rollback.js` implementing class `PetAdoptionHavenRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/pet-adoption-haven/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3688,
    "project": "pet-adoption-haven",
    "projectName": "Pet Adoption Haven",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[pet-adoption-haven] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Pet Adoption Haven that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/pet-adoption-haven/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/pet-adoption-haven/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/pet-adoption-haven/karatsuba-bigint.js` implementing class `PetAdoptionHavenKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/pet-adoption-haven/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3689,
    "project": "pet-adoption-haven",
    "projectName": "Pet Adoption Haven",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[pet-adoption-haven] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Pet Adoption Haven implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/pet-adoption-haven/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/pet-adoption-haven/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/pet-adoption-haven/kmp-z-matcher.js` implementing class `PetAdoptionHavenLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/pet-adoption-haven/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3690,
    "project": "pet-adoption-haven",
    "projectName": "Pet Adoption Haven",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[pet-adoption-haven] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Pet Adoption Haven modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/pet-adoption-haven/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/pet-adoption-haven/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/pet-adoption-haven/two-phase-commit.js` implementing class `PetAdoptionHavenTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/pet-adoption-haven/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3691,
    "project": "legal-smart-contracts",
    "projectName": "Legal Smart Contracts",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[legal-smart-contracts] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Legal Smart Contracts supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/legal-smart-contracts/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/legal-smart-contracts/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/legal-smart-contracts/treap-randomized.js` implementing class `LegalSmartContractsTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/legal-smart-contracts/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3692,
    "project": "legal-smart-contracts",
    "projectName": "Legal Smart Contracts",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[legal-smart-contracts] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Legal Smart Contracts supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/legal-smart-contracts/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/legal-smart-contracts/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/legal-smart-contracts/union-find-rollback.js` implementing class `LegalSmartContractsRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/legal-smart-contracts/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3693,
    "project": "legal-smart-contracts",
    "projectName": "Legal Smart Contracts",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[legal-smart-contracts] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Legal Smart Contracts that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/legal-smart-contracts/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/legal-smart-contracts/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/legal-smart-contracts/karatsuba-bigint.js` implementing class `LegalSmartContractsKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/legal-smart-contracts/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3694,
    "project": "legal-smart-contracts",
    "projectName": "Legal Smart Contracts",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[legal-smart-contracts] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Legal Smart Contracts implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/legal-smart-contracts/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/legal-smart-contracts/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/legal-smart-contracts/kmp-z-matcher.js` implementing class `LegalSmartContractsLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/legal-smart-contracts/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3695,
    "project": "legal-smart-contracts",
    "projectName": "Legal Smart Contracts",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[legal-smart-contracts] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Legal Smart Contracts modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/legal-smart-contracts/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/legal-smart-contracts/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/legal-smart-contracts/two-phase-commit.js` implementing class `LegalSmartContractsTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/legal-smart-contracts/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3696,
    "project": "agritech-precision-farming",
    "projectName": "Agritech Precision Farming",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[agritech-precision-farming] Implement randomized treap (tree + heap) split & merge balanced index in dedicated modular files",
    "description": "Build an in-memory Randomized Treap (BST + Min/Max-Heap) engine for Agritech Precision Farming supporting O(log n) split, merge, insert, erase, and k-th order statistic queries with visual priority-heap tree rendering.",
    "featureFile": "treap-randomized",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/agritech-precision-farming/treap-randomized.html` with key insert/delete/k-th lookup controls, split threshold input, and balanced treap node visualizer.",
      "Dedicated CSS: Create `public/showcase/agritech-precision-farming/treap-randomized.css` styling BST key + heap priority dual-badge nodes, subtree size pills, and split boundary highlights.",
      "Dedicated Module JS: Create `public/showcase/agritech-precision-farming/treap-randomized.js` implementing class `AgritechPrecisionFarmingTreap` with `insert(key, priority)`, `erase(key)`, `split(key)`, `merge(left, right)`, and `kthElement(k)`.",
      "Isolated Unit Test: Create `public/showcase/agritech-precision-farming/treap-randomized.test.mjs` testing BST + heap invariants after insertions/deletions, split-merge roundtrip parity, and k-th order queries using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`treap-randomized.html`, `treap-randomized.css`, `treap-randomized.js`, `treap-randomized.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3697,
    "project": "agritech-precision-farming",
    "projectName": "Agritech Precision Farming",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[agritech-precision-farming] Implement disjoint set union (dsu) with union-by-rank & rollback snapshots in dedicated modular files",
    "description": "Build an in-memory Disjoint Set Union (Union-Find) engine with rollback snapshots for Agritech Precision Farming supporting union-by-size/rank, connected-component tracking, checkpoint creation, and O(log n) state rollback.",
    "featureFile": "union-find-rollback",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/agritech-precision-farming/union-find-rollback.html` with union(u, v) controls, checkpoint/rollback buttons, component count badge, and forest tree visualizer.",
      "Dedicated CSS: Create `public/showcase/agritech-precision-farming/union-find-rollback.css` styling root leader nodes, parent-pointer links, and checkpoint stack cards.",
      "Dedicated Module JS: Create `public/showcase/agritech-precision-farming/union-find-rollback.js` implementing class `AgritechPrecisionFarmingRollbackDsu` with `find(x)`, `union(a, b)`, `snapshot()`, `rollback(checkpoint)`, and `getComponentCount()`.",
      "Isolated Unit Test: Create `public/showcase/agritech-precision-farming/union-find-rollback.test.mjs` testing connected component merging, multi-step rollback restoration, and self-loop/redundant union idempotency using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`union-find-rollback.html`, `union-find-rollback.css`, `union-find-rollback.js`, `union-find-rollback.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3698,
    "project": "agritech-precision-farming",
    "projectName": "Agritech Precision Farming",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[agritech-precision-farming] Implement arbitrary-precision karatsuba integer multiplier & step profiler in dedicated modular files",
    "description": "Build an arbitrary-precision string-digit arithmetic and recursive Karatsuba multiplication engine for Agritech Precision Farming that multiplies 1,000+ digit integers without native `BigInt` and compares schoolbook O(n^2) vs Karatsuba O(n^1.585) sub-call counts.",
    "featureFile": "karatsuba-bigint",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/agritech-precision-farming/karatsuba-bigint.html` with large integer A/B inputs, random 128-digit generator, product output, and recursion call-count benchmark card.",
      "Dedicated CSS: Create `public/showcase/agritech-precision-farming/karatsuba-bigint.css` styling digit-chunk monospace blocks, schoolbook vs Karatsuba speedup meters, and recursion depth badges.",
      "Dedicated Module JS: Create `public/showcase/agritech-precision-farming/karatsuba-bigint.js` implementing class `AgritechPrecisionFarmingKaratsubaEngine` with `addStrings(a, b)`, `subStrings(a, b)`, `multiplyKaratsuba(a, b)`, and `getMetrics()`.",
      "Isolated Unit Test: Create `public/showcase/agritech-precision-farming/karatsuba-bigint.test.mjs` verifying exact multiplication against `BigInt` for zero, negative, asymmetric-length, and 200-digit numbers using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`karatsuba-bigint.html`, `karatsuba-bigint.css`, `karatsuba-bigint.js`, `karatsuba-bigint.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3699,
    "project": "agritech-precision-farming",
    "projectName": "Agritech Precision Farming",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[agritech-precision-farming] Implement knuth-morris-pratt (kmp) & z-algorithm linear pattern matcher in dedicated modular files",
    "description": "Build a linear-time O(n + m) exact string matching engine for Agritech Precision Farming implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array) with side-by-side comparison-step visualization.",
    "featureFile": "kmp-z-matcher",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/agritech-precision-farming/kmp-z-matcher.html` with text & pattern inputs, LPS / Z-array table display, highlighted match positions, and character-comparison counter.",
      "Dedicated CSS: Create `public/showcase/agritech-precision-farming/kmp-z-matcher.css` styling LPS/Z-array index cells, Z-box range brackets, and matched pattern badges.",
      "Dedicated Module JS: Create `public/showcase/agritech-precision-farming/kmp-z-matcher.js` implementing class `AgritechPrecisionFarmingLinearMatcher` with `computeLps(pattern)`, `searchKmp(text, pattern)`, `computeZArray(str)`, and `searchZ(text, pattern)`.",
      "Isolated Unit Test: Create `public/showcase/agritech-precision-farming/kmp-z-matcher.test.mjs` testing overlapping matches, LPS/Z-array values, no-match inputs, and parity between KMP and Z-Algorithm using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`kmp-z-matcher.html`, `kmp-z-matcher.css`, `kmp-z-matcher.js`, `kmp-z-matcher.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  },
  {
    "id": 3700,
    "project": "agritech-precision-farming",
    "projectName": "Agritech Precision Farming",
    "level": "level3",
    "points": "10 Points",
    "labels": [
      "nsoc26",
      "level3",
      "enhancement"
    ],
    "title": "[agritech-precision-farming] Implement distributed two-phase commit (2pc) coordinator & wal recovery simulator in dedicated modular files",
    "description": "Build a distributed Two-Phase Commit (2PC) transaction coordinator simulator for Agritech Precision Farming modeling Prepare/Vote-Commit/Vote-Abort and Commit/Abort phases across participant shards with Write-Ahead Log (WAL) crash recovery.",
    "featureFile": "two-phase-commit",
    "suggestions": [
      "Dedicated HTML: Create `public/showcase/agritech-precision-farming/two-phase-commit.html` with transaction payload input, participant shard vote toggles (Ready / Abort / Timeout), coordinator crash button, and WAL timeline.",
      "Dedicated CSS: Create `public/showcase/agritech-precision-farming/two-phase-commit.css` styling Coordinator & Participant state cards (Init, Prepared, Committed, Aborted) and phase transition arrows.",
      "Dedicated Module JS: Create `public/showcase/agritech-precision-farming/two-phase-commit.js` implementing class `AgritechPrecisionFarmingTwoPhaseCoordinator` with `beginTransaction(txId, ops)`, `runPreparePhase()`, `runCommitOrAbort()`, and `recoverFromWal()`.",
      "Isolated Unit Test: Create `public/showcase/agritech-precision-farming/two-phase-commit.test.mjs` testing unanimous commit, single-participant abort atomicity, timeout abort safety, and WAL crash recovery determinism using node:test."
    ],
    "zeroConflictGuarantee": "Zero-Merge-Conflict Guarantee: This task is implemented strictly in its own isolated files (`two-phase-commit.html`, `two-phase-commit.css`, `two-phase-commit.js`, `two-phase-commit.test.mjs`). Do not modify common files (index.html, styles.css, script.js) to guarantee 100% conflict-free merging!"
  }
];

async function createGithubIssue(item, body) {
  const url = `https://api.github.com/repos/${owner}/${repo}/issues`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "CAREERFORGE-Batch24-Publisher",
      "X-GitHub-Api-Version": "2022-11-28",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      title: item.title,
      body,
      labels: item.labels
    })
  });

  if (!res.ok) {
    const errorText = await res.text();
    const err = new Error(`HTTP ${res.status}: ${errorText}`);
    err.status = res.status;
    throw err;
  }

  return res.json();
}

function formatBody(item) {
  const guide = item.suggestions.map((s, idx) => (idx + 1) + '. ' + s).join('\n');
  return '### 🌸 Nexus Spring of Code 2026 (NSoC \'26) — Issue Specification\n\n' +
    '**Target Showcase Directory:** `public/showcase/' + item.project + '/`\n' +
    '**Difficulty Tier:** **Level 3 (Advanced / Core Engine)**\n' +
    '**Award Value:** **' + item.points + '**\n\n' +
    '---\n\n' +
    '### 🛡️ Zero-Merge-Conflict Guarantee\n' +
    item.zeroConflictGuarantee + '\n\n' +
    '---\n\n' +
    '### 📋 Task Overview\n' +
    item.description + '\n\n' +
    '---\n\n' +
    '### 🛠️ Step-by-Step Implementation Guide\n' +
    guide + '\n\n' +
    '---\n\n' +
    '### 🚨 Strict Contribution Guardrails\n' +
    '- **Scope Restriction:** All code changes **MUST** reside exclusively inside `public/showcase/' + item.project + '/`.\n' +
    '- **Zero Conflicts:** Create your feature strictly in the designated isolated files specified above without modifying shared files (index.html, styles.css, script.js).\n' +
    '- **Protected Core:** Never modify, reformat, or alter files in `src/`, `package.json`, `.github/`, or top-level configs.\n' +
    '- **PR Description Keyword:** Ensure your PR description includes a closing keyword referencing this issue (e.g. `Closes #<issue-id>` or `Fixes #<issue-id>`).\n' +
    '- **Claiming:** Reply with `/claim` to be assigned (3-day timer).\n\n' +
    'Happy Coding! 🚀';
}

async function run() {
  console.log(`\n======================================================`);
  console.log(`🚀 CAREERFORGE Batch 24 Issue Publisher (NSoC 2026)`);
  console.log(`   Total Issues in Batch: ${issues.length} (200 Level 3)`);
  console.log(`   Mode: ${isDryRun || !token ? "DRY-RUN (Preview Only)" : "LIVE PUBLISH"}`);
  console.log(`======================================================\n`);

  for (let i = 0; i < issues.length; i++) {
    const item = issues[i];
    const body = formatBody(item);

    if (isDryRun || !token) {
      console.log(`[DRY-RUN] [${i + 1}/${issues.length}] ${item.title}`);
      console.log(`          Labels: ${item.labels.join(", ")} | Points: ${item.points} | Level: ${item.level}`);
      console.log(`          Path: public/showcase/${item.project}/`);
      console.log(`------------------------------------------------------`);
    } else {
      let success = false;
      let retries = 0;
      while (!success && retries < 4) {
        try {
          const created = await createGithubIssue(item, body);
          console.log(`✅ [${i + 1}/${issues.length}] Created Issue #${created.number}: ${item.title}`);
          success = true;
          await new Promise((r) => setTimeout(r, 1200));
        } catch (err) {
          retries++;
          console.error(`⚠️ Attempt ${retries} failed for "${item.title}": ${err.message}`);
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

  console.log(`\n✨ Batch 24 Processing Completed (${issues.length} Issues Processed)!\n`);
}

run();
