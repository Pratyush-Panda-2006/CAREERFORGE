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

const COLLABORATORS = new Set(["harshbok69-bit", "Pratyush-Panda-2006", "Pratyush-Panda"]);
const EXCLUDED_ISSUE_LABELS = new Set(["claimed", "in-progress"]);
const LEVEL_LABELS = new Set(["level1", "level2", "level3"]);
const MAX_RUNTIME_MS = 330 * 60 * 1000; // 5.5-hour cap (under GitHub's 6h job limit) to clear large backlogs
const START_TIME = Date.now();
const issueCache = new Map();

async function ghRequest(endpoint, options = {}) {
  const url = endpoint.startsWith("http") ? endpoint : `https://api.github.com${endpoint}`;
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "CAREERFORGE-AutoMerge-Queue",
    "X-GitHub-Api-Version": "2022-11-28",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };

  for (let attempt = 1; attempt <= 6; attempt++) {
    const res = await fetch(url, { ...options, headers });
    if (res.ok) {
      const text = await res.text();
      return text ? JSON.parse(text) : {};
    }

    if ((res.status === 403 || res.status === 429) && attempt < 6) {
      const retryAfterHeader = parseInt(res.headers.get("retry-after") || "0", 10);
      const waitSec = retryAfterHeader > 0 ? Math.min(retryAfterHeader + 2, 120) : 30 * attempt;
      console.warn(`⏳ Rate limited (${res.status}) on ${url}. Waiting ${waitSec}s (attempt ${attempt}/6)...`);
      await new Promise(r => setTimeout(r, waitSec * 1000));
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

async function getIssue(issueNum) {
  if (issueCache.has(issueNum)) return issueCache.get(issueNum);
  try {
    const issue = await ghRequest(`/repos/${owner}/${repo}/issues/${issueNum}`);
    if (!issue || issue.pull_request) {
      issueCache.set(issueNum, null);
      return null;
    }
    issueCache.set(issueNum, issue);
    return issue;
  } catch {
    issueCache.set(issueNum, null);
    return null;
  }
}

async function listAllPrFiles(prNumber) {
  const allFiles = [];
  let page = 1;
  while (page <= 10) {
    const files = await ghRequest(`/repos/${owner}/${repo}/pulls/${prNumber}/files?per_page=100&page=${page}`);
    if (!Array.isArray(files) || files.length === 0) break;
    allFiles.push(...files);
    if (files.length < 100) break;
    page++;
  }
  return allFiles;
}

async function getCheckSummary(sha) {
  try {
    const data = await ghRequest(`/repos/${owner}/${repo}/commits/${sha}/check-runs?per_page=100`);
    const runs = Array.isArray(data.check_runs) ? data.check_runs : [];
    const pending = runs.filter(c => c.status !== "completed").length;
    const passed = runs.filter(c => c.conclusion === "success").length;
    const failedSecurity = runs.filter(
      c =>
        c.status === "completed" &&
        ["failure", "timed_out", "action_required"].includes(c.conclusion) &&
        /osv|semgrep|codeql|security/i.test(c.name)
    ).length;
    return { total: runs.length, pending, passed, failedSecurity };
  } catch {
    return { total: 0, pending: 1, passed: 0, failedSecurity: 0 };
  }
}

async function ensurePrLabels(pr, issueNumbers) {
  const currentLabels = new Set(
    (pr.labels || [])
      .map(l => (typeof l === "string" ? l : l.name))
      .filter(Boolean)
  );

  const hasNsoc = Array.from(currentLabels).some(l => l.toLowerCase() === "nsoc26");
  let foundLevel = Array.from(currentLabels).find(l => LEVEL_LABELS.has(l.toLowerCase()));
  const hasEnhancement = Array.from(currentLabels).some(l => l.toLowerCase() === "enhancement");

  // Fast skip if all core labels are already present
  if (hasNsoc && foundLevel && hasEnhancement) return;

  const labelsToAdd = new Set();
  if (!hasNsoc) labelsToAdd.add("nsoc26");

  for (const issueNum of issueNumbers) {
    const issue = await getIssue(issueNum);
    if (!issue) continue;

    const issueLabels = (issue.labels || [])
      .map(l => (typeof l === "string" ? l : l.name))
      .filter(Boolean);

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

  if (labelsToAdd.size > 0 && !isDryRun && token) {
    await ghRequest(`/repos/${owner}/${repo}/issues/${pr.number}/labels`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ labels: Array.from(labelsToAdd) })
    });
    console.log(`🏷️ PR #${pr.number}: added labels [${Array.from(labelsToAdd).join(", ")}]`);
  }
}

async function closeLinkedIssues(pr, issueNumbers) {
  const author = pr.user?.login || "contributor";
  for (const issueNum of issueNumbers) {
    const issue = await getIssue(issueNum);
    if (!issue || issue.state !== "open") continue;

    try {
      await ghRequest(`/repos/${owner}/${repo}/issues/${issueNum}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          body: `### 🎉 Issue Resolved & Closed\n\nThis issue has been completed and merged via Pull Request #${pr.number}.\n\nThank you @${author} for your contribution to **CAREERFORGE**! 🚀`
        })
      });

      await ghRequest(`/repos/${owner}/${repo}/issues/${issueNum}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state: "closed", state_reason: "completed" })
      });

      issue.state = "closed";
      console.log(`✅ Closed linked issue #${issueNum} via PR #${pr.number}`);
    } catch (err) {
      console.warn(`⚠️ Could not close issue #${issueNum}: ${err.message}`);
    }
  }
}

async function run() {
  console.log(`\n🚀 Running Fast Open PR Queue Processor for ${owner}/${repo}...`);
  console.log(`   Mode: ${isDryRun || !token ? "DRY-RUN" : "LIVE"}\n`);

  const openPrs = [];
  let page = 1;
  while (page <= 15) {
    // Process newest PRs first so fresh PRs merge immediately
    const prs = await ghRequest(`/repos/${owner}/${repo}/pulls?state=open&sort=created&direction=desc&per_page=100&page=${page}`);
    if (!Array.isArray(prs) || prs.length === 0) break;
    openPrs.push(...prs);
    if (prs.length < 100) break;
    page++;
  }

  console.log(`Found ${openPrs.length} open PR(s).`);

  let mergedCount = 0;
  let closedCount = 0;
  let skippedCount = 0;

  for (const pr of openPrs) {
    if (Date.now() - START_TIME > MAX_RUNTIME_MS) {
      console.log(`⏱️ Reached 20-minute time budget; stopping cleanly for next scheduled run.`);
      break;
    }

    if (pr.draft) {
      skippedCount++;
      continue;
    }

    const issueNumbers = extractIssueNumbers(pr);
    try {
      await ensurePrLabels(pr, issueNumbers);
    } catch (labelErr) {
      console.warn(`⚠️ Label sync warning on PR #${pr.number}: ${labelErr.message}`);
    }

    const author = pr.user?.login;
    const isCollaborator = COLLABORATORS.has(author);

    if (!isCollaborator) {
      let files = [];
      try {
        files = await listAllPrFiles(pr.number);
      } catch (filesErr) {
        console.warn(`⚠️ Could not list files for PR #${pr.number}: ${filesErr.message}`);
        skippedCount++;
        continue;
      }
      if (files.length === 0) {
        console.log(`⏭️ PR #${pr.number}: 0 modified files, skipping.`);
        skippedCount++;
        continue;
      }

      const unauthorized = files.filter(f => !f.filename.startsWith("public/showcase/"));
      if (unauthorized.length > 0) {
        console.log(`⛔ PR #${pr.number}: modifies ${unauthorized.length} file(s) outside public/showcase/`);
        if (!isDryRun && token) {
          try {
            await ghRequest(`/repos/${owner}/${repo}/issues/${pr.number}/comments`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                body: `### ⛔ Pull Request Automatically Closed\n\nHello @${author},\n\nChanges outside \`public/showcase/\` are not permitted:\n${unauthorized.map(f => `- \`${f.filename}\``).join("\n")}\n\nPlease restrict your PR strictly to \`public/showcase/<template>/\`.`
              })
            });
            await ghRequest(`/repos/${owner}/${repo}/pulls/${pr.number}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ state: "closed" })
            });
            closedCount++;
          } catch (err) {
            console.warn(`⚠️ Failed closing unauthorized PR #${pr.number}: ${err.message}`);
          }
        }
        continue;
      }
    }

    if (isDryRun || !token) {
      const checks = await getCheckSummary(pr.head.sha);
      console.log(`[DRY-RUN] PR #${pr.number} (${pr.title}) | checks=${checks.passed}/${checks.total} (pending=${checks.pending})`);
      continue;
    }

    // Require all checks to be completed, no security scan failures, and at least 3 passing checks
    const checks = await getCheckSummary(pr.head.sha);
    if (checks.pending > 0) {
      console.log(`⏳ PR #${pr.number}: ${checks.pending} check(s) still running/queued, skipping for now.`);
      skippedCount++;
      continue;
    }
    if (checks.failedSecurity > 0) {
      console.log(`⛔ PR #${pr.number}: ${checks.failedSecurity} security check(s) failed, skipping.`);
      skippedCount++;
      continue;
    }
    if (checks.passed < 3) {
      console.log(`⏭️ PR #${pr.number}: only ${checks.passed} passing check(s) (requires >= 3), skipping.`);
      skippedCount++;
      continue;
    }

    // Fast path: attempt direct squash merge (with 1 retry on transient 405/409 base-branch-modified)
    let mergedThisPr = false;
    let lastMergeErr = null;
    for (let mergeTry = 1; mergeTry <= 2; mergeTry++) {
      try {
        await ghRequest(`/repos/${owner}/${repo}/pulls/${pr.number}/merge`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            merge_method: "squash",
            commit_title: `${pr.title} (#${pr.number})`
          })
        });
        console.log(`✅ Merged PR #${pr.number} (${checks.passed}/${checks.total} checks passed): ${pr.title}`);
        mergedCount++;
        mergedThisPr = true;
        await closeLinkedIssues(pr, issueNumbers);
        await new Promise(r => setTimeout(r, 3000));
        break;
      } catch (err) {
        lastMergeErr = err;
        if ((err.status === 405 || err.status === 409) && mergeTry === 1) {
          await new Promise(r => setTimeout(r, 2000));
          continue;
        }
        break;
      }
    }

    if (!mergedThisPr) {
      // Only inspect mergeable_state if direct merge failed (e.g. behind or conflict)
      try {
        const freshPr = await ghRequest(`/repos/${owner}/${repo}/pulls/${pr.number}`);
        if (freshPr.mergeable_state === "behind") {
          await ghRequest(`/repos/${owner}/${repo}/pulls/${pr.number}/update-branch`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ expected_head_sha: freshPr.head.sha })
          });
          console.log(`🔄 Updated branch for PR #${pr.number} (will merge next pass)`);
        } else {
          console.log(`⏭️ PR #${pr.number} skipped (state=${freshPr.mergeable_state}, err=${lastMergeErr?.status || "err"})`);
        }
      } catch (innerErr) {
        console.log(`⏭️ PR #${pr.number} skipped (${lastMergeErr?.status || "err"}): ${innerErr.message}`);
      }
      skippedCount++;
    }
  }

  console.log(`\n✨ Queue complete: merged=${mergedCount}, closed=${closedCount}, skipped=${skippedCount}\n`);
}

run().catch(err => {
  console.error("❌ Queue processor fatal error:", err);
  process.exit(1);
});
