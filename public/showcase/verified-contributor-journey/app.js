import { PROJECTS_CATALOG, SHOWCASE_GUIDELINES, filterProjectsAndIssues } from './projects-data.js';
import {
  DIFFICULTY_POINTS,
  STATUS_LABELS,
  STORE_UPDATED_EVENT,
  addContribution,
  calculateStats,
  generateCertificate,
  getCertificates,
  getContributions,
  getEligibility,
  getLeaderboardEntries,
  getProfile,
  getSampleVerificationIds,
  resetDemoData,
  updateContributionStatus,
  updateProfile,
  verifyCertificate,
} from './contributor-store.js';
import { buildVerifyShareUrl, downloadCertificateImage } from './certificate-renderer.js';

const VALID_VIEWS = new Set([
  'overview',
  'projects',
  'dashboard',
  'leaderboard',
  'certificates',
  'verify',
]);

const state = {
  currentView: 'overview',
  projectQuery: '',
  projectDifficulty: 'all',
  projectCategory: 'all',
  beginnerOnly: false,
  historyStatusFilter: 'all',
  leaderboardQuery: '',
  verifyQuery: '',
  hasSearchedVerify: false,
};

let toastTimer = null;

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeHref(url, fallback = '#') {
  const trimmed = String(url || '').trim();
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('../') || trimmed.startsWith('./')) {
    return trimmed;
  }
  return fallback;
}

function formatDate(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return String(isoString);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function showToast(message) {
  const toastEl = document.getElementById('toast');
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 3400);
}

function parseRouteFromLocation() {
  const urlParams = new URLSearchParams(window.location.search);
  const queryView = urlParams.get('view');
  const queryId = urlParams.get('id') || urlParams.get('verify');

  const rawHash = window.location.hash.replace(/^#/, '');
  if (rawHash.startsWith('verify/')) {
    const id = decodeURIComponent(rawHash.slice('verify/'.length));
    return { view: 'verify', verifyId: id };
  }

  if (VALID_VIEWS.has(rawHash)) {
    return {
      view: rawHash,
      verifyId: rawHash === 'verify' && queryId ? queryId : '',
    };
  }

  if (queryView && VALID_VIEWS.has(queryView)) {
    return {
      view: queryView,
      verifyId: queryId || '',
    };
  }

  return { view: 'overview', verifyId: '' };
}

function navigateTo(view, verifyId = '') {
  const targetView = VALID_VIEWS.has(view) ? view : 'overview';
  state.currentView = targetView;

  if (targetView === 'verify' && verifyId) {
    state.verifyQuery = verifyId;
    state.hasSearchedVerify = true;
    const verifyInput = document.getElementById('verifyInput');
    if (verifyInput) verifyInput.value = verifyId;
    window.location.hash = `verify/${encodeURIComponent(verifyId)}`;
  } else {
    window.location.hash = targetView;
  }

  // Close mobile menu on navigation
  const navLinks = document.getElementById('primaryNav');
  const mobileToggle = document.getElementById('mobileMenuToggle');
  if (navLinks && mobileToggle) {
    navLinks.classList.remove('is-open');
    mobileToggle.setAttribute('aria-expanded', 'false');
  }

  renderAll();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderNavigation() {
  for (const view of VALID_VIEWS) {
    const panel = document.getElementById(`view-${view}`);
    if (panel) {
      panel.hidden = view !== state.currentView;
    }
  }

  document.querySelectorAll('.nav-btn[data-nav]').forEach((btn) => {
    const target = btn.getAttribute('data-nav');
    if (target === state.currentView) {
      btn.setAttribute('aria-current', 'page');
    } else {
      btn.removeAttribute('aria-current');
    }
  });
}

function renderOverview() {
  const stats = calculateStats();
  const certs = getCertificates();
  const pointsEl = document.getElementById('overviewPoints');
  const approvedEl = document.getElementById('overviewApproved');
  const rankEl = document.getElementById('overviewRank');
  const certsEl = document.getElementById('overviewCerts');

  if (pointsEl) pointsEl.textContent = stats.totalPoints.toLocaleString();
  if (approvedEl) approvedEl.textContent = String(stats.approvedCount);
  if (rankEl) rankEl.textContent = `#${stats.rank}`;
  if (certsEl) certsEl.textContent = String(certs.length);
}

function renderProjects() {
  const grid = document.getElementById('projectsGrid');
  if (!grid) return;

  const filtered = filterProjectsAndIssues(PROJECTS_CATALOG, {
    query: state.projectQuery,
    difficulty: state.projectDifficulty,
    category: state.projectCategory,
    beginnerOnly: state.beginnerOnly,
  });

  if (filtered.length === 0) {
    grid.innerHTML = `
      <article class="glass-card panel-card" style="grid-column: 1 / -1; text-align:center;">
        <h2>No matching projects or issues</h2>
        <p class="page-subtitle" style="margin: 0.5rem auto 1rem;">
          Try clearing your search query or switching difficulty/category filters.
        </p>
        <button type="button" class="btn btn-ghost" id="resetProjectFiltersBtn">
          Reset Filters
        </button>
      </article>
    `;
    document.getElementById('resetProjectFiltersBtn')?.addEventListener('click', () => {
      state.projectQuery = '';
      state.projectDifficulty = 'all';
      state.projectCategory = 'all';
      state.beginnerOnly = false;
      syncProjectFilterInputs();
      renderProjects();
    });
    return;
  }

  grid.innerHTML = filtered
    .map((project) => {
      const issuesHtml = project.issues
        .map((issue) => {
          const diffKey = issue.difficulty.toLowerCase();
          const pts = DIFFICULTY_POINTS[issue.difficulty] || 100;
          return `
            <div class="issue-item">
              <div class="issue-head">
                <div class="issue-title-row">
                  <span class="issue-id">${escapeHtml(issue.id)}</span>
                  <span>${escapeHtml(issue.title)}</span>
                </div>
                <div class="filter-group">
                  ${
                    issue.beginnerFriendly
                      ? '<span class="badge badge-beginner">Beginner-Friendly</span>'
                      : ''
                  }
                  <span class="badge badge-${escapeHtml(diffKey)}">${escapeHtml(issue.difficulty)} · ${pts} pts</span>
                </div>
              </div>
              <p class="issue-desc">${escapeHtml(issue.description)}</p>
              <div class="skill-tags">
                ${issue.skills.map((s) => `<span class="skill-tag">${escapeHtml(s)}</span>`).join('')}
                <span class="skill-tag">Est. ${escapeHtml(issue.estimatedTime)}</span>
              </div>
              <div class="issue-footer">
                <span style="font-size:0.77rem; color:var(--text-muted);">
                  Guideline: ${escapeHtml(issue.guidelines)}
                </span>
                <button
                  type="button"
                  class="btn btn-accent btn-sm submit-issue-pr-btn"
                  data-project-id="${escapeHtml(project.id)}"
                  data-issue-id="${escapeHtml(issue.id)}"
                  data-issue-title="${escapeHtml(issue.title)}"
                  data-difficulty="${escapeHtml(issue.difficulty)}"
                  data-repo-url="${escapeHtml(project.repoUrl)}"
                >
                  Submit PR for Issue
                </button>
              </div>
            </div>
          `;
        })
        .join('');

      return `
        <article class="glass-card project-card">
          <div class="project-top">
            <div>
              <span class="badge">${escapeHtml(project.categoryLabel)}</span>
              <h2 class="project-title">${escapeHtml(project.title)}</h2>
            </div>
            <span class="badge badge-intermediate">${project.issues.length} Issue(s)</span>
          </div>

          <p class="project-desc">${escapeHtml(project.description)}</p>

          <div class="skill-tags">
            ${project.skills.map((s) => `<span class="skill-tag">${escapeHtml(s)}</span>`).join('')}
          </div>

          <div class="guidelines-box">
            <strong>Guidelines:</strong> ${escapeHtml(project.guidelines)}
            <div style="margin-top:0.25rem; color:var(--text-muted);">
              ${escapeHtml(SHOWCASE_GUIDELINES[0])}
            </div>
          </div>

          <div class="issues-list">${issuesHtml}</div>

          <div class="project-links">
            <a
              href="${escapeHtml(safeHref(project.repoUrl))}"
              target="_blank"
              rel="noopener noreferrer"
              class="btn btn-ghost btn-sm"
            >
              View Repository ↗
            </a>
            <a
              href="${escapeHtml(safeHref(project.previewUrl))}"
              target="_blank"
              rel="noopener noreferrer"
              class="btn btn-ghost btn-sm"
            >
              Live Showcase Preview ↗
            </a>
          </div>
        </article>
      `;
    })
    .join('');

  grid.querySelectorAll('.submit-issue-pr-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      openPrModal({
        projectId: btn.getAttribute('data-project-id') || '',
        issueId: btn.getAttribute('data-issue-id') || '',
        issueTitle: btn.getAttribute('data-issue-title') || '',
        difficulty: btn.getAttribute('data-difficulty') || 'Beginner',
        repoUrl: btn.getAttribute('data-repo-url') || '',
      });
    });
  });
}

function syncProjectFilterInputs() {
  const searchInput = document.getElementById('projectSearchInput');
  const diffSelect = document.getElementById('difficultyFilter');
  const catSelect = document.getElementById('categoryFilter');
  const beginnerBtn = document.getElementById('beginnerToggleBtn');
  if (searchInput) searchInput.value = state.projectQuery;
  if (diffSelect) diffSelect.value = state.projectDifficulty;
  if (catSelect) catSelect.value = state.projectCategory;
  if (beginnerBtn) beginnerBtn.setAttribute('aria-pressed', String(state.beginnerOnly));
}

function renderDashboard() {
  const stats = calculateStats();
  const profile = getProfile();
  const eligibility = getEligibility();
  const contributions = getContributions();

  const kpisEl = document.getElementById('dashboardKpis');
  if (kpisEl) {
    kpisEl.innerHTML = `
      <div class="glass-card stat-tile">
        <div class="stat-label">Verified Points</div>
        <div class="stat-value" style="color:var(--cyan);">${stats.totalPoints.toLocaleString()}</div>
      </div>
      <div class="glass-card stat-tile">
        <div class="stat-label">Approved Contributions</div>
        <div class="stat-value" style="color:var(--emerald);">${stats.approvedCount}</div>
      </div>
      <div class="glass-card stat-tile">
        <div class="stat-label">Pending / In Review</div>
        <div class="stat-value" style="color:var(--amber);">${stats.pendingCount}</div>
      </div>
      <div class="glass-card stat-tile">
        <div class="stat-label">Global Rank</div>
        <div class="stat-value" style="color:var(--purple);">#${stats.rank}</div>
      </div>
    `;
  }

  const avatarEl = document.getElementById('profileAvatar');
  const nameDisplay = document.getElementById('profileDisplayName');
  const handleDisplay = document.getElementById('profileDisplayHandle');
  const nameInput = document.getElementById('profileNameInput');
  const handleInput = document.getElementById('profileHandleInput');
  const bioInput = document.getElementById('profileBioInput');

  if (avatarEl) avatarEl.textContent = profile.avatar;
  if (nameDisplay) nameDisplay.textContent = profile.name;
  if (handleDisplay) handleDisplay.textContent = profile.handle;
  if (nameInput && document.activeElement !== nameInput) nameInput.value = profile.name;
  if (handleInput && document.activeElement !== handleInput) handleInput.value = profile.handle;
  if (bioInput && document.activeElement !== bioInput) bioInput.value = profile.bio;

  const eligList = document.getElementById('dashboardEligibilityList');
  if (eligList) {
    eligList.innerHTML = eligibility
      .map(
        (item) => `
        <div style="padding:0.75rem; border-radius:var(--radius-sm); background:rgba(2,5,12,0.5); border:1px solid rgba(255,255,255,0.08);">
          <div class="issue-head">
            <strong>${escapeHtml(item.tier)} Tier</strong>
            <span class="badge ${item.isEligible ? 'badge-approved' : 'badge-submitted'}">
              ${item.isEligible ? 'Eligible' : `${item.progressPercentage}%`}
            </span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${item.progressPercentage}%"></div>
          </div>
          <div style="font-size:0.76rem; color:var(--text-muted);">
            Requires ${item.requiredApprovedPRs} approved PR(s) &amp; ${item.requiredPoints} pts
          </div>
        </div>
      `
      )
      .join('');
  }

  document.querySelectorAll('#historyFilterGroup button[data-status-filter]').forEach((btn) => {
    const active = btn.getAttribute('data-status-filter') === state.historyStatusFilter;
    btn.classList.toggle('btn-accent', active);
    btn.classList.toggle('btn-ghost', !active);
  });

  const historyList = document.getElementById('contributionHistoryList');
  if (!historyList) return;

  const filtered =
    state.historyStatusFilter === 'all'
      ? contributions
      : contributions.filter((c) => c.status === state.historyStatusFilter);

  if (filtered.length === 0) {
    historyList.innerHTML = `
      <div class="guidelines-box" style="text-align:center;">
        No contributions match the selected status filter.
      </div>
    `;
    return;
  }

  historyList.innerHTML = filtered
    .map((item) => {
      const statusLabel = STATUS_LABELS[item.status] || item.status;
      return `
        <div class="history-item">
          <div class="history-top">
            <div>
              <div style="font-size:0.76rem; font-family:var(--font-mono); color:var(--text-muted);">
                ${escapeHtml(item.projectTitle)} ${item.issueId ? `· ${escapeHtml(item.issueId)}` : ''} · PR #${escapeHtml(item.prNumber || '—')}
              </div>
              <div style="font-weight:600; margin-top:0.2rem;">${escapeHtml(item.issueTitle)}</div>
            </div>
            <div class="filter-group">
              <span class="badge badge-${escapeHtml(item.difficulty.toLowerCase())}">${escapeHtml(item.difficulty)}</span>
              <span class="badge badge-${escapeHtml(item.status)}">${escapeHtml(statusLabel)}</span>
              <span class="badge ${item.points > 0 ? 'badge-approved' : ''}">
                ${item.points > 0 ? `+${item.points} pts` : '0 pts (unverified)'}
              </span>
            </div>
          </div>

          <div style="font-size:0.8rem; color:var(--text-secondary);">
            Submitted ${escapeHtml(formatDate(item.submittedAt))}
            ${item.reviewedAt ? ` · Reviewed ${escapeHtml(formatDate(item.reviewedAt))}` : ''}
            ${item.reviewerNotes ? ` · Note: "${escapeHtml(item.reviewerNotes)}"` : ''}
          </div>

          <div class="history-actions">
            <a
              href="${escapeHtml(safeHref(item.prUrl))}"
              target="_blank"
              rel="noopener noreferrer"
              class="btn btn-ghost btn-sm"
            >
              Inspect PR ↗
            </a>
            ${
              item.status !== 'under_review'
                ? `<button type="button" class="btn btn-ghost btn-sm status-action-btn" data-id="${escapeHtml(item.id)}" data-status="under_review">Mark Under Review</button>`
                : ''
            }
            ${
              item.status !== 'approved'
                ? `<button type="button" class="btn btn-accent btn-sm status-action-btn" data-id="${escapeHtml(item.id)}" data-status="approved">Approve &amp; Award Points</button>`
                : ''
            }
            ${
              item.status !== 'rejected'
                ? `<button type="button" class="btn btn-danger btn-sm status-action-btn" data-id="${escapeHtml(item.id)}" data-status="rejected">Reject</button>`
                : ''
            }
          </div>
        </div>
      `;
    })
    .join('');

  historyList.querySelectorAll('.status-action-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      const nextStatus = btn.getAttribute('data-status');
      const notesMap = {
        under_review: 'Maintainer review started.',
        approved: 'Verified against showcase scope policy and test suite.',
        rejected: 'Needs fixes or modified files outside public/showcase/.',
      };
      const updated = updateContributionStatus(id, nextStatus, notesMap[nextStatus]);
      if (updated) {
        showToast(
          nextStatus === 'approved'
            ? `Approved PR #${updated.prNumber || ''}: +${updated.points} verified points awarded!`
            : `Updated PR status to ${STATUS_LABELS[nextStatus]}.`
        );
        renderAll();
      }
    });
  });
}

function renderLeaderboard() {
  const entries = getLeaderboardEntries();
  const query = state.leaderboardQuery.trim().toLowerCase();
  const filtered = query
    ? entries.filter(
        (e) =>
          e.name.toLowerCase().includes(query) || e.handle.toLowerCase().includes(query)
      )
    : entries;

  const podiumEl = document.getElementById('leaderboardPodium');
  if (podiumEl) {
    const top3 = entries.slice(0, 3);
    podiumEl.innerHTML = top3
      .map(
        (entry) => `
        <article class="glass-card podium-card ${entry.isCurrentUser ? 'is-current-user' : ''}">
          <div class="podium-rank">#${entry.rank} RANK</div>
          <div class="avatar-circle">${escapeHtml(entry.avatar)}</div>
          <strong>${escapeHtml(entry.name)}</strong>
          <span class="badge">${escapeHtml(entry.handle)}</span>
          <div style="font-size:1.35rem; font-weight:700; color:var(--cyan);">
            ${entry.points.toLocaleString()} pts
          </div>
          <div style="font-size:0.8rem; color:var(--text-secondary);">
            ${entry.mergedPRs} Verified PRs · ${escapeHtml(entry.tier)}
          </div>
        </article>
      `
      )
      .join('');
  }

  const tbody = document.getElementById('leaderboardTableBody');
  if (!tbody) return;

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="5" style="text-align:center; color:var(--text-secondary);">
          No contributors match "${escapeHtml(state.leaderboardQuery)}".
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = filtered
    .map(
      (entry) => `
      <tr class="${entry.isCurrentUser ? 'is-current-user' : ''}">
        <td><strong>#${entry.rank}</strong></td>
        <td>
          <div style="display:flex; align-items:center; gap:0.65rem;">
            <span class="avatar-circle" style="width:34px; height:34px; font-size:0.75rem;">
              ${escapeHtml(entry.avatar)}
            </span>
            <div>
              <strong>${escapeHtml(entry.name)}</strong>
              ${entry.isCurrentUser ? '<span class="badge badge-verified" style="margin-left:0.35rem;">You</span>' : ''}
              <div style="font-size:0.76rem; color:var(--text-muted);">${escapeHtml(entry.handle)}</div>
            </div>
          </div>
        </td>
        <td><span class="badge badge-${escapeHtml(entry.tier.toLowerCase())}">${escapeHtml(entry.tier)}</span></td>
        <td>${entry.mergedPRs}</td>
        <td><strong style="color:var(--cyan);">${entry.points.toLocaleString()}</strong></td>
      </tr>
    `
    )
    .join('');
}

function renderCertificates() {
  const eligibility = getEligibility();
  const certs = getCertificates();
  const stats = calculateStats();

  const tiersGrid = document.getElementById('certificateTiersGrid');
  if (tiersGrid) {
    tiersGrid.innerHTML = eligibility
      .map(
        (tier) => `
        <article class="glass-card tier-card">
          <div class="issue-head">
            <span class="badge badge-${escapeHtml(tier.tier.toLowerCase())}">${escapeHtml(tier.tier)} Tier</span>
            <span class="badge ${tier.isEligible ? 'badge-approved' : 'badge-submitted'}">
              ${tier.isEligible ? 'Unlocked' : `${tier.progressPercentage}% Progress`}
            </span>
          </div>
          <h3>${escapeHtml(tier.title)}</h3>
          <p style="margin:0; font-size:0.84rem; color:var(--text-secondary); flex:1;">
            ${escapeHtml(tier.description)}
          </p>
          <div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${tier.progressPercentage}%"></div>
            </div>
            <div style="font-size:0.76rem; color:var(--text-muted);">
              PRs: ${stats.approvedCount}/${tier.requiredApprovedPRs} · Points: ${stats.totalPoints}/${tier.requiredPoints}
            </div>
          </div>
          <button
            type="button"
            class="btn ${tier.isEligible ? 'btn-amber' : 'btn-ghost'} generate-cert-btn"
            data-tier="${escapeHtml(tier.tier)}"
            ${tier.isEligible ? '' : 'disabled'}
          >
            ${tier.isEligible ? `Generate ${escapeHtml(tier.tier)} Certificate` : 'Criteria Not Met Yet'}
          </button>
        </article>
      `
      )
      .join('');

    tiersGrid.querySelectorAll('.generate-cert-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tier = btn.getAttribute('data-tier');
        try {
          const cert = generateCertificate(tier);
          showToast(`Issued ${cert.tier} certificate ${cert.verificationId}!`);
          renderAll();
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  const certsGrid = document.getElementById('issuedCertificatesGrid');
  if (!certsGrid) return;

  if (certs.length === 0) {
    certsGrid.innerHTML = `
      <article class="glass-card panel-card" style="grid-column:1 / -1;">
        <p class="page-subtitle">No certificates generated yet. Complete an eligible tier above to mint your credential.</p>
      </article>
    `;
    return;
  }

  certsGrid.innerHTML = certs
    .map(
      (cert) => `
      <article class="glass-card cert-card">
        <div class="issue-head">
          <span class="badge badge-amber">${escapeHtml(cert.tier)} Credential</span>
          <span class="badge badge-verified">VERIFIED ID: ${escapeHtml(cert.verificationId)}</span>
        </div>
        <div>
          <h3 style="font-size:1.25rem; color:var(--amber);">${escapeHtml(cert.contributorName)}</h3>
          <div style="font-size:0.86rem; color:var(--cyan); margin-top:0.15rem;">
            ${escapeHtml(cert.title)}
          </div>
        </div>
        <p style="margin:0; font-size:0.84rem; color:var(--text-secondary);">
          ${escapeHtml(cert.description)}
        </p>
        <div class="cert-meta-grid">
          <div>
            <div class="stat-label">Issue Date</div>
            <strong>${escapeHtml(cert.issueDate)}</strong>
          </div>
          <div>
            <div class="stat-label">Verified Record</div>
            <strong>${cert.totalPoints.toLocaleString()} pts · ${cert.approvedContributionsCount} PRs</strong>
          </div>
          <div style="grid-column: 1 / -1;">
            <div class="stat-label">Signature Hash</div>
            <code style="font-size:0.74rem; color:var(--text-secondary); word-break:break-all;">${escapeHtml(cert.hash)}</code>
          </div>
        </div>
        <div class="filter-group">
          <button type="button" class="btn btn-primary btn-sm download-cert-btn" data-cert-id="${escapeHtml(cert.id)}">
            Download PNG
          </button>
          <button type="button" class="btn btn-ghost btn-sm copy-verify-btn" data-cert-id="${escapeHtml(cert.id)}">
            Copy Verification Link
          </button>
          <button type="button" class="btn btn-accent btn-sm inspect-verify-btn" data-verify-id="${escapeHtml(cert.verificationId)}">
            Verify Publicly →
          </button>
        </div>
      </article>
    `
    )
    .join('');

  certsGrid.querySelectorAll('.download-cert-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cert = certs.find((c) => c.id === btn.getAttribute('data-cert-id'));
      if (cert) {
        downloadCertificateImage(cert);
        showToast(`Downloaded certificate ${cert.verificationId}.png`);
      }
    });
  });

  certsGrid.querySelectorAll('.copy-verify-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const cert = certs.find((c) => c.id === btn.getAttribute('data-cert-id'));
      if (!cert) return;
      const shareUrl = buildVerifyShareUrl(cert);
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(shareUrl);
          showToast(`Copied verification link for ${cert.verificationId}`);
        } else {
          showToast(`Verification ID: ${cert.verificationId}`);
        }
      } catch {
        showToast(`Verification ID: ${cert.verificationId}`);
      }
    });
  });

  certsGrid.querySelectorAll('.inspect-verify-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigateTo('verify', btn.getAttribute('data-verify-id') || '');
    });
  });
}

function renderVerify() {
  const chipsContainer = document.getElementById('sampleVerifyChips');
  if (chipsContainer) {
    const samples = getSampleVerificationIds();
    chipsContainer.innerHTML = `
      <span style="font-size:0.78rem; color:var(--text-muted); align-self:center;">Try sample ID:</span>
      ${samples
        .map(
          (id) =>
            `<button type="button" class="btn btn-ghost btn-sm sample-id-btn" data-sample-id="${escapeHtml(id)}">${escapeHtml(id)}</button>`
        )
        .join('')}
    `;
    chipsContainer.querySelectorAll('.sample-id-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-sample-id') || '';
        state.verifyQuery = id;
        state.hasSearchedVerify = true;
        const input = document.getElementById('verifyInput');
        if (input) input.value = id;
        renderVerify();
      });
    });
  }

  const resultContainer = document.getElementById('verifyResultContainer');
  if (!resultContainer) return;

  if (!state.hasSearchedVerify || !state.verifyQuery.trim()) {
    resultContainer.innerHTML = '';
    return;
  }

  const found = verifyCertificate(state.verifyQuery);
  if (!found) {
    resultContainer.innerHTML = `
      <article class="glass-card verify-result" style="border-color: rgba(251,113,133,0.45);">
        <div class="issue-head">
          <span class="badge badge-rejected">INVALID / NOT FOUND</span>
          <span style="font-family:var(--font-mono); font-size:0.8rem; color:var(--text-muted);">
            Query: ${escapeHtml(state.verifyQuery)}
          </span>
        </div>
        <h2 style="margin-top:0.8rem;">No Matching Certificate Found</h2>
        <p class="page-subtitle">
          Double-check the Certificate Verification ID, cryptographic signature hash, or full
          verification URL and try again.
        </p>
      </article>
    `;
    return;
  }

  resultContainer.innerHTML = `
    <article class="glass-card verify-result" style="border-color: rgba(52,211,153,0.45);">
      <div class="issue-head">
        <span class="badge badge-verified">✓ AUTHENTIC &amp; VERIFIED</span>
        <span class="badge badge-amber">${escapeHtml(found.tier)} Tier</span>
      </div>
      <h2 style="margin-top:0.85rem; font-size:1.6rem; color:var(--amber);">
        ${escapeHtml(found.contributorName)}
      </h2>
      <div style="color:var(--cyan); font-weight:600; margin-top:0.2rem;">
        ${escapeHtml(found.title)} (${escapeHtml(found.contributorHandle)})
      </div>
      <p style="color:var(--text-secondary); font-size:0.9rem;">
        ${escapeHtml(found.description)}
      </p>

      <div class="cert-meta-grid" style="margin: 1rem 0;">
        <div>
          <div class="stat-label">Verification ID</div>
          <strong style="font-family:var(--font-mono); color:var(--amber);">${escapeHtml(found.verificationId)}</strong>
        </div>
        <div>
          <div class="stat-label">Issue Date</div>
          <strong>${escapeHtml(found.issueDate)}</strong>
        </div>
        <div>
          <div class="stat-label">Verified Points</div>
          <strong style="color:var(--cyan);">${found.totalPoints.toLocaleString()} pts</strong>
        </div>
        <div>
          <div class="stat-label">Approved Pull Requests</div>
          <strong style="color:var(--emerald);">${found.approvedContributionsCount} PRs</strong>
        </div>
        <div style="grid-column: 1 / -1;">
          <div class="stat-label">Cryptographic Signature</div>
          <code style="font-size:0.78rem; color:var(--text-secondary); word-break:break-all;">${escapeHtml(found.hash)}</code>
        </div>
      </div>

      <div class="filter-group">
        <button type="button" class="btn btn-primary btn-sm" id="verifyDownloadBtn">
          Download Verified PNG
        </button>
        <button type="button" class="btn btn-ghost btn-sm" data-nav="certificates">
          Back to Certificates
        </button>
      </div>
    </article>
  `;

  document.getElementById('verifyDownloadBtn')?.addEventListener('click', () => {
    downloadCertificateImage(found);
    showToast(`Downloaded verified credential ${found.verificationId}.png`);
  });
}

function populateModalProjects() {
  const select = document.getElementById('prProjectSelect');
  if (!select) return;
  select.innerHTML =
    PROJECTS_CATALOG.map(
      (p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.title)}</option>`
    ).join('') + '<option value="custom-project">Custom Open Source Repository</option>';
}

function openPrModal(prefill = {}) {
  const backdrop = document.getElementById('prModalBackdrop');
  const errorEl = document.getElementById('prFormError');
  const projectSelect = document.getElementById('prProjectSelect');
  const issueIdInput = document.getElementById('prIssueIdInput');
  const issueTitleInput = document.getElementById('prIssueTitleInput');
  const diffSelect = document.getElementById('prDifficultySelect');
  const repoInput = document.getElementById('prRepoUrlInput');
  const prInput = document.getElementById('prUrlInput');

  if (!backdrop) return;
  if (errorEl) {
    errorEl.hidden = true;
    errorEl.textContent = '';
  }

  if (projectSelect) {
    projectSelect.value = prefill.projectId || PROJECTS_CATALOG[0].id;
  }
  if (issueIdInput) issueIdInput.value = prefill.issueId || '';
  if (issueTitleInput) issueTitleInput.value = prefill.issueTitle || '';
  if (diffSelect) diffSelect.value = prefill.difficulty || 'Beginner';
  if (repoInput) {
    repoInput.value =
      prefill.repoUrl || 'https://github.com/Pratyush-Panda-2006/CAREERFORGE';
  }
  if (prInput) prInput.value = '';

  backdrop.hidden = false;
  issueTitleInput?.focus();
}

function closePrModal() {
  const backdrop = document.getElementById('prModalBackdrop');
  if (backdrop) backdrop.hidden = true;
}

function bindEvents() {
  // Delegated navigation clicks
  document.addEventListener('click', (event) => {
    const navTrigger = event.target.closest('[data-nav]');
    if (navTrigger) {
      event.preventDefault();
      navigateTo(navTrigger.getAttribute('data-nav'));
    }
  });

  // Mobile nav toggle
  const mobileToggle = document.getElementById('mobileMenuToggle');
  const primaryNav = document.getElementById('primaryNav');
  mobileToggle?.addEventListener('click', () => {
    const isOpen = primaryNav.classList.toggle('is-open');
    mobileToggle.setAttribute('aria-expanded', String(isOpen));
  });

  // Project filters
  document.getElementById('projectSearchInput')?.addEventListener('input', (e) => {
    state.projectQuery = e.target.value;
    renderProjects();
  });
  document.getElementById('difficultyFilter')?.addEventListener('change', (e) => {
    state.projectDifficulty = e.target.value;
    renderProjects();
  });
  document.getElementById('categoryFilter')?.addEventListener('change', (e) => {
    state.projectCategory = e.target.value;
    renderProjects();
  });
  document.getElementById('beginnerToggleBtn')?.addEventListener('click', (e) => {
    state.beginnerOnly = !state.beginnerOnly;
    e.currentTarget.setAttribute('aria-pressed', String(state.beginnerOnly));
    renderProjects();
  });

  // PR Modal openers/closers
  ['openSubmitModalBtn', 'overviewSubmitBtn', 'projectsSubmitPrBtn', 'dashboardSubmitPrBtn'].forEach(
    (id) => {
      document.getElementById(id)?.addEventListener('click', () => openPrModal());
    }
  );
  document.getElementById('closePrModalBtn')?.addEventListener('click', closePrModal);
  document.getElementById('cancelPrModalBtn')?.addEventListener('click', closePrModal);
  document.getElementById('prModalBackdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closePrModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePrModal();
  });

  // PR Submission
  document.getElementById('prSubmissionForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const errorEl = document.getElementById('prFormError');
    const projectSelect = document.getElementById('prProjectSelect');
    const selectedOption = projectSelect.options[projectSelect.selectedIndex];

    try {
      const created = addContribution({
        projectId: projectSelect.value,
        projectTitle: selectedOption ? selectedOption.textContent : 'Custom Project',
        issueId: document.getElementById('prIssueIdInput').value.trim(),
        issueTitle: document.getElementById('prIssueTitleInput').value.trim(),
        difficulty: document.getElementById('prDifficultySelect').value,
        repoUrl: document.getElementById('prRepoUrlInput').value.trim(),
        prUrl: document.getElementById('prUrlInput').value.trim(),
      });
      closePrModal();
      showToast(
        `Submitted PR #${created.prNumber || ''} (${created.difficulty}). Points award after verification.`
      );
      navigateTo('dashboard');
    } catch (err) {
      if (errorEl) {
        errorEl.textContent = err.message;
        errorEl.hidden = false;
      }
    }
  });

  // Profile form
  document.getElementById('profileForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    updateProfile({
      name: document.getElementById('profileNameInput').value,
      handle: document.getElementById('profileHandleInput').value,
      bio: document.getElementById('profileBioInput').value,
    });
    showToast('Contributor profile saved and synced with leaderboard.');
    renderAll();
  });

  // History status filter
  document.querySelectorAll('#historyFilterGroup button[data-status-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.historyStatusFilter = btn.getAttribute('data-status-filter') || 'all';
      renderDashboard();
    });
  });

  // Reset demo data
  document.getElementById('resetDemoBtn')?.addEventListener('click', () => {
    resetDemoData();
    showToast('Demo contributions, profile, and certificates restored.');
    renderAll();
  });

  // Leaderboard search
  document.getElementById('leaderboardSearchInput')?.addEventListener('input', (e) => {
    state.leaderboardQuery = e.target.value;
    renderLeaderboard();
  });

  // Verify form
  document.getElementById('verifyForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    state.verifyQuery = document.getElementById('verifyInput').value.trim();
    state.hasSearchedVerify = true;
    renderVerify();
  });

  // Hash changes & store sync
  window.addEventListener('hashchange', () => {
    const route = parseRouteFromLocation();
    state.currentView = route.view;
    if (route.verifyId) {
      state.verifyQuery = route.verifyId;
      state.hasSearchedVerify = true;
      const input = document.getElementById('verifyInput');
      if (input) input.value = route.verifyId;
    }
    renderAll();
  });

  window.addEventListener(STORE_UPDATED_EVENT, () => {
    renderAll();
  });
}

function renderAll() {
  renderNavigation();
  renderOverview();
  renderProjects();
  renderDashboard();
  renderLeaderboard();
  renderCertificates();
  renderVerify();
}

function init() {
  populateModalProjects();
  const initialRoute = parseRouteFromLocation();
  state.currentView = initialRoute.view;
  if (initialRoute.verifyId) {
    state.verifyQuery = initialRoute.verifyId;
    state.hasSearchedVerify = true;
    const input = document.getElementById('verifyInput');
    if (input) input.value = initialRoute.verifyId;
  }
  bindEvents();
  renderAll();
}

init();
