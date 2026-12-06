import { execSync } from "child_process";

const isDryRun = process.argv.includes("--dry-run");

let token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
if (!token && !isDryRun) {
  try {
    token = execSync("gh auth token", { encoding: "utf-8" }).trim();
  } catch {
    console.warn("⚠️ Could not retrieve token via `gh auth token`. Running in dry-run mode.");
  }
}

const repoEnv = process.env.GITHUB_REPOSITORY || "Pratyush-Panda-2006/CAREERFORGE";
const [owner, repo] = repoEnv.split("/");

const EXCLUDED_ISSUE_LABELS = new Set(["claimed", "in-progress"]);
const LEVEL_LABELS = new Set(["level1", "level2", "level3"]);
const issueCache = new Map();

async function ghRequest(endpoint, options = {}) {
  const url = endpoint.startsWith("http") ? endpoint : `https://api.github.com${endpoint}`;
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "CAREERFORGE-Label-Backfill",
    "X-GitHub-Api-Version": "2022-11-28",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };

  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch(url, { ...options, headers });
    if (res.ok) return res.json();

    if ((res.status === 403 || res.status === 429) && attempt < 4) {
      const retryAfter = parseInt(res.headers.get("retry-after") || "15", 10);
      console.warn(`⏳ Rate limited (${res.status}) on ${url}. Waiting ${retryAfter}s...`);
      await new Promise(r => setTimeout(r, retryAfter * 1000));
      continue;
    }

    const errText = await res.text();
    const err = new Error(`HTTP ${res.status}: ${errText}`);
    err.status = res.status;
    throw err;
  }
}

function extractIssueNumbers(pr) {
  const prNumber = pr.number;
  const textToScan = [pr.body || "", pr.title || "", pr.head?.ref || ""].join("\n");
  const issueNumbers = new Set();

  const kwRegex = /\b(?:close|closes|closed|fix|fixes|fixed|resolve|resolves|resolved|issue|task)\b\s*:?\s*#?(\d+)/gi;
  for (const m of textToScan.matchAll(kwRegex)) {
    const num = parseInt(m[1], 10);
    if (num > 0 && num !== prNumber) issueNumbers.add(num);
  }

  const urlRegex = /https:\/\/github\.com\/[^/]+\/[^/]+\/issues\/(\d+)/gi;
  for (const m of textToScan.matchAll(urlRegex)) {
    const num = parseInt(m[1], 10);
    if (num > 0 && num !== prNumber) issueNumbers.add(num);
  }

  for (const m of (pr.title || "").matchAll(/#(\d+)/g)) {
    const num = parseInt(m[1], 10);
    if (num > 0 && num !== prNumber) issueNumbers.add(num);
  }

  const branchMatch = (pr.head?.ref || "").match(/(?:^|[-_/])(\d+)$/);
  if (branchMatch) {
    const num = parseInt(branchMatch[1], 10);
    if (num > 0 && num !== prNumber) issueNumbers.add(num);
  }

  return Array.from(issueNumbers);
}

async function getIssueLabels(issueNum) {
  if (issueCache.has(issueNum)) return issueCache.get(issueNum);
  try {
    const issue = await ghRequest(`/repos/${owner}/${repo}/issues/${issueNum}`);
    if (!issue || issue.pull_request) {
      issueCache.set(issueNum, null);
      return null;
    }
    const labels = (issue.labels || [])
      .map(l => (typeof l === "string" ? l : l.name))
      .filter(Boolean);
    issueCache.set(issueNum, labels);
    return labels;
  } catch {
    issueCache.set(issueNum, null);
    return null;
  }
}

async function run() {
  console.log(`\n🏷️ Starting Merged PR Label Backfill for ${owner}/${repo}...`);
  console.log(`   Mode: ${isDryRun || !token ? "DRY-RUN" : "LIVE UPDATE"}\n`);

  let page = 1;
  let totalScanned = 0;
  let totalUpdated = 0;

  while (page <= 500) {
    const pulls = await ghRequest(`/repos/${owner}/${repo}/pulls?state=closed&per_page=100&page=${page}`);
    if (!Array.isArray(pulls) || pulls.length === 0) break;

    for (const pr of pulls) {
      if (!pr.merged_at) continue;
      totalScanned++;

      const currentLabels = new Set(
        (pr.labels || [])
          .map(l => (typeof l === "string" ? l : l.name))
          .filter(Boolean)
      );

      const hasNsoc = Array.from(currentLabels).some(l => l.toLowerCase() === "nsoc26");
      let foundLevel = Array.from(currentLabels).find(l => LEVEL_LABELS.has(l.toLowerCase()));
      const hasEnhancement = Array.from(currentLabels).some(l => l.toLowerCase() === "enhancement");

      // Skip API issue lookup if PR already has nsoc26, a level tag, and enhancement
      if (hasNsoc && foundLevel && hasEnhancement) continue;

      const labelsToAdd = new Set();
      if (!hasNsoc) labelsToAdd.add("nsoc26");

      const issueNumbers = extractIssueNumbers(pr);
      for (const issueNum of issueNumbers) {
        const issueLabels = await getIssueLabels(issueNum);
        if (!issueLabels) continue;

        for (const label of issueLabels) {
          const lower = label.toLowerCase();
          if (EXCLUDED_ISSUE_LABELS.has(lower)) continue;
          if (LEVEL_LABELS.has(lower)) {
            if (!foundLevel) foundLevel = lower;
            if (!currentLabels.has(lower)) labelsToAdd.add(lower);
          } else if (!currentLabels.has(label)) {
            labelsToAdd.add(label);
          }
        }
      }

      if (!foundLevel) {
        const text = [pr.body || "", pr.title || "", pr.head?.ref || ""].join("\n").toLowerCase();
        if (/\blevel\s*3\b|\blevel3\b/.test(text)) {
          foundLevel = "level3";
        } else if (/\blevel\s*1\b|\blevel1\b/.test(text)) {
          foundLevel = "level1";
        } else {
          foundLevel = "level2";
        }
        if (!currentLabels.has(foundLevel)) labelsToAdd.add(foundLevel);
      }

      if (!hasEnhancement && !labelsToAdd.has("enhancement")) {
        labelsToAdd.add("enhancement");
      }

      if (labelsToAdd.size === 0) continue;

      const addList = Array.from(labelsToAdd);
      if (isDryRun || !token) {
        console.log(`[DRY-RUN] PR #${pr.number}: would add [${addList.join(", ")}]`);
        totalUpdated++;
      } else {
        try {
          await ghRequest(`/repos/${owner}/${repo}/issues/${pr.number}/labels`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ labels: addList })
          });
          console.log(`✅ PR #${pr.number}: added [${addList.join(", ")}]`);
          totalUpdated++;
          await new Promise(r => setTimeout(r, 250));
        } catch (err) {
          console.warn(`⚠️ Failed updating PR #${pr.number}: ${err.message}`);
        }
      }
    }

    if (pulls.length < 100) break;
    page++;
  }

  console.log(`\n✨ Backfill complete! Scanned ${totalScanned} merged PRs, updated ${totalUpdated} PR(s).\n`);
}

run().catch(err => {
  console.error("❌ Backfill fatal error:", err);
  process.exit(1);
});
