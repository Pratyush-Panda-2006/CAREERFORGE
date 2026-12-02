export const DIFFICULTY_POINTS = {
  Beginner: 100,
  Intermediate: 250,
  Advanced: 500,
};

export const CONTRIBUTION_STATUSES = ['submitted', 'under_review', 'approved', 'rejected'];

export const STATUS_LABELS = {
  submitted: 'Submitted',
  under_review: 'Under Review',
  approved: 'Approved',
  rejected: 'Rejected',
};

export const POINTS_PER_SYNCED_PR = 215;

export const FALLBACK_LEADERBOARD_ENTRIES = [
  { name: 'AdityaNarayanPadhi', handle: '@AdityaNarayanPadhi', avatar: 'AN', mergedPRs: 554 },
  { name: 'souravranjanmirdha-sudo', handle: '@souravranjanmirdha-sudo', avatar: 'SR', mergedPRs: 427 },
  { name: 'riteshbonthalakoti', handle: '@riteshbonthalakoti', avatar: 'RB', mergedPRs: 282 },
  { name: 'Harshit214713', handle: '@Harshit214713', avatar: 'HB', mergedPRs: 176 },
  { name: 'harshvardhan60792', handle: '@harshvardhan60792', avatar: 'HV', mergedPRs: 151 },
  { name: 'divyanshAgarwal123', handle: '@divyanshAgarwal123', avatar: 'DA', mergedPRs: 144 },
  { name: 'Aditya8369', handle: '@Aditya8369', avatar: 'A8', mergedPRs: 61 },
  { name: 'gavalidivya0-arch', handle: '@gavalidivya0-arch', avatar: 'GA', mergedPRs: 47 },
  { name: 'Pruthviraj-patil20', handle: '@Pruthviraj-patil20', avatar: 'PP', mergedPRs: 37 },
  { name: 'Anshuu2004', handle: '@Anshuu2004', avatar: 'AC', mergedPRs: 33 },
  { name: 'SwatiManjari', handle: '@SwatiManjari', avatar: 'SM', mergedPRs: 27 },
  { name: 'Sarbajit-Sengupta', handle: '@Sarbajit-Sengupta', avatar: 'SS', mergedPRs: 25 },
  { name: 'shahkhushi0307', handle: '@shahkhushi0307', avatar: 'SK', mergedPRs: 14 },
  { name: 'sumittiwari1302', handle: '@sumittiwari1302', avatar: 'ST', mergedPRs: 14 },
  { name: 'chanchall26', handle: '@chanchall26', avatar: 'C2', mergedPRs: 11 },
];

export const TIER_DEFINITIONS = [
  {
    tier: 'Beginner',
    title: 'Verified Open Source Contributor',
    description:
      'Awarded to developers who submit and pass their first verified open-source pull request.',
    requiredApprovedPRs: 1,
    requiredPoints: 100,
  },
  {
    tier: 'Advocate',
    title: 'Open Source Advocate Contributor',
    description:
      'Awarded for completing 3+ verified PRs across showcase projects with 500+ points.',
    requiredApprovedPRs: 3,
    requiredPoints: 500,
  },
  {
    tier: 'Elite',
    title: 'CareerForge Elite Contributor',
    description:
      'Awarded for mastery in complex showcase architectures with 5+ approved contributions and 1,000+ points.',
    requiredApprovedPRs: 5,
    requiredPoints: 1000,
  },
];

export const STORAGE_KEYS = {
  PROFILE: 'cf_showcase_contributor_profile_v1',
  CONTRIBUTIONS: 'cf_showcase_contributions_v1',
  CERTIFICATES: 'cf_showcase_certificates_v1',
};

export const STORE_UPDATED_EVENT = 'cf:contributor-store-updated';

const DEFAULT_PROFILE = {
  name: 'Alex Rivera',
  handle: '@alexrivera',
  avatar: 'AR',
  bio: 'Full-stack open source builder focused on scalable web architectures, accessibility, and developer tooling.',
  joinedDate: 'Jan 2026',
};

const DEFAULT_CONTRIBUTIONS = [
  {
    id: 'pr-101',
    projectId: 'ecommerce-store',
    projectTitle: 'showcase/ecommerce-store',
    issueId: '#101',
    issueTitle: 'Add Cart Item Quantity Adjustment Controls',
    repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
    prUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/4120',
    prNumber: 4120,
    difficulty: 'Beginner',
    points: 100,
    status: 'approved',
    submittedAt: '2026-03-10T14:22:00Z',
    reviewedAt: '2026-03-11T09:15:00Z',
    reviewerNotes: 'Clean accessible quantity controls matching CareerForge glassmorphism tokens.',
    contributorName: 'Alex Rivera',
    contributorHandle: '@alexrivera',
  },
  {
    id: 'pr-201',
    projectId: 'agency-studio',
    projectTitle: 'showcase/agency-studio',
    issueId: '#201',
    issueTitle: 'Add Interactive Client Testimonials Carousel',
    repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
    prUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/4198',
    prNumber: 4198,
    difficulty: 'Intermediate',
    points: 250,
    status: 'approved',
    submittedAt: '2026-03-18T18:40:00Z',
    reviewedAt: '2026-03-19T11:30:00Z',
    reviewerNotes: 'Smooth keyboard navigation and ARIA live region announcements.',
    contributorName: 'Alex Rivera',
    contributorHandle: '@alexrivera',
  },
  {
    id: 'pr-302',
    projectId: 'festival-hub',
    projectTitle: 'showcase/festival-hub',
    issueId: '#302',
    issueTitle: 'Ticket Pass Selection Checkout Drawer',
    repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
    prUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/4255',
    prNumber: 4255,
    difficulty: 'Advanced',
    points: 500,
    status: 'approved',
    submittedAt: '2026-03-24T20:10:00Z',
    reviewedAt: '2026-03-25T16:00:00Z',
    reviewerNotes: 'Solid multi-tier promo pricing calculation and unit tests.',
    contributorName: 'Alex Rivera',
    contributorHandle: '@alexrivera',
  },
  {
    id: 'pr-401',
    projectId: 'saas-launchpad',
    projectTitle: 'showcase/saas-launchpad',
    issueId: '#401',
    issueTitle: 'Add Monthly / Annual Pricing Toggle Switcher',
    repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
    prUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/4392',
    prNumber: 4392,
    difficulty: 'Beginner',
    points: 0,
    status: 'under_review',
    submittedAt: '2026-03-28T09:45:00Z',
    reviewerNotes: 'Maintainer reviewing responsive toggle animation.',
    contributorName: 'Alex Rivera',
    contributorHandle: '@alexrivera',
  },
  {
    id: 'pr-602',
    projectId: 'docs-portal',
    projectTitle: 'showcase/docs-portal',
    issueId: '#602',
    issueTitle: 'Live In-Page Search Filter for API Methods',
    repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
    prUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/4480',
    prNumber: 4480,
    difficulty: 'Intermediate',
    points: 0,
    status: 'submitted',
    submittedAt: '2026-03-30T16:20:00Z',
    contributorName: 'Alex Rivera',
    contributorHandle: '@alexrivera',
  },
];

const DEFAULT_CERTIFICATES = [
  {
    id: 'cert-init-1',
    verificationId: 'CERT-2026-8942',
    contributorName: 'Alex Rivera',
    contributorHandle: '@alexrivera',
    tier: 'Advocate',
    title: 'Open Source Advocate Contributor',
    description:
      'Awarded for demonstrating continuous engineering excellence, resolving intermediate and advanced showcase issues, and accumulating 850 verified points.',
    totalPoints: 850,
    approvedContributionsCount: 3,
    issueDate: '2026-03-26',
    hash: '0x8f2a64c7e19b0235ad491f63bc0d15e9',
    verificationUrl: '?view=verify&id=CERT-2026-8942#verify/CERT-2026-8942',
  },
];

export const PUBLIC_REGISTRY_CERTIFICATES = [
  {
    id: 'cert-pub-1',
    verificationId: 'CERT-2026-1001',
    contributorName: 'AdityaNarayanPadhi',
    contributorHandle: '@AdityaNarayanPadhi',
    tier: 'Elite',
    title: 'CareerForge Elite Contributor',
    description:
      'Awarded for top-ranked open-source engineering excellence across 554 verified pull requests.',
    totalPoints: 119110,
    approvedContributionsCount: 554,
    issueDate: '2026-03-29',
    hash: '0x9b4e11a8f27c6601d839e451a728c90f',
    verificationUrl: '?view=verify&id=CERT-2026-1001#verify/CERT-2026-1001',
  },
  {
    id: 'cert-pub-2',
    verificationId: 'CERT-2026-1002',
    contributorName: 'souravranjanmirdha-sudo',
    contributorHandle: '@souravranjanmirdha-sudo',
    tier: 'Elite',
    title: 'CareerForge Elite Contributor',
    description:
      'Awarded for sustained architectural contributions across 427 merged pull requests.',
    totalPoints: 91805,
    approvedContributionsCount: 427,
    issueDate: '2026-03-29',
    hash: '0x3c7d55b2a091e4f8b6123984c7d10a2e',
    verificationUrl: '?view=verify&id=CERT-2026-1002#verify/CERT-2026-1002',
  },
];

function getStorage() {
  if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
    return globalThis.localStorage;
  }
  return null;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function notifyStoreUpdate() {
  if (typeof globalThis.window !== 'undefined' && typeof globalThis.window.dispatchEvent === 'function') {
    const EventCtor = globalThis.CustomEvent || globalThis.Event;
    if (EventCtor) {
      globalThis.window.dispatchEvent(new EventCtor(STORE_UPDATED_EVENT));
    }
  }
}

export function computeAvatarInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'CF';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function normalizeGitHubHandle(handle) {
  const trimmed = String(handle || '').trim();
  if (!trimmed) return '@contributor';
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

export function isValidGitHubRepoUrl(url) {
  return /^https?:\/\/(?:www\.)?github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/.*)?$/i.test(
    String(url || '').trim()
  );
}

export function isValidGitHubPrUrl(url) {
  return /^https?:\/\/(?:www\.)?github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/\d+(?:[/?#].*)?$/i.test(
    String(url || '').trim()
  );
}

export function extractPrNumber(url) {
  const match = String(url || '')
    .trim()
    .match(/\/pull\/(\d+)/i);
  return match ? parseInt(match[1], 10) : undefined;
}

/**
 * Normalizes a GitHub PR URL to `owner/repo/pull/<number>` for duplicate detection.
 */
export function canonicalizePrUrl(url) {
  const trimmed = String(url || '').trim();
  const match = trimmed.match(
    /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/\d+)/i
  );
  if (match) return match[1].toLowerCase();
  return trimmed.replace(/\/+$/, '').toLowerCase();
}

export function getProfile() {
  const storage = getStorage();
  if (!storage) return clone(DEFAULT_PROFILE);
  try {
    const raw = storage.getItem(STORAGE_KEYS.PROFILE);
    if (!raw) {
      const initial = clone(DEFAULT_PROFILE);
      storage.setItem(STORAGE_KEYS.PROFILE, JSON.stringify(initial));
      return initial;
    }
    return { ...clone(DEFAULT_PROFILE), ...JSON.parse(raw) };
  } catch {
    return clone(DEFAULT_PROFILE);
  }
}

export function updateProfile(patch) {
  const current = getProfile();
  const nextName = patch.name !== undefined ? String(patch.name).trim() || current.name : current.name;
  const nextHandle =
    patch.handle !== undefined ? normalizeGitHubHandle(patch.handle) : current.handle;
  const nextBio = patch.bio !== undefined ? String(patch.bio).trim() : current.bio;

  const updated = {
    ...current,
    name: nextName,
    handle: nextHandle,
    avatar: computeAvatarInitials(nextName),
    bio: nextBio,
  };

  const storage = getStorage();
  if (storage) {
    storage.setItem(STORAGE_KEYS.PROFILE, JSON.stringify(updated));
    notifyStoreUpdate();
  }
  return updated;
}

export function getContributions() {
  const storage = getStorage();
  if (!storage) return clone(DEFAULT_CONTRIBUTIONS);
  try {
    const raw = storage.getItem(STORAGE_KEYS.CONTRIBUTIONS);
    if (!raw) {
      const initial = clone(DEFAULT_CONTRIBUTIONS);
      storage.setItem(STORAGE_KEYS.CONTRIBUTIONS, JSON.stringify(initial));
      return initial;
    }
    return JSON.parse(raw);
  } catch {
    return clone(DEFAULT_CONTRIBUTIONS);
  }
}

export function addContribution(input) {
  const issueTitle = String(input?.issueTitle || '').trim();
  const repoUrl = String(input?.repoUrl || '').trim();
  const prUrl = String(input?.prUrl || '').trim();
  const difficulty = DIFFICULTY_POINTS[input?.difficulty] ? input.difficulty : null;

  if (!issueTitle) {
    throw new Error('Issue title is required.');
  }
  if (!difficulty) {
    throw new Error('Difficulty must be Beginner, Intermediate, or Advanced.');
  }
  if (!isValidGitHubRepoUrl(repoUrl)) {
    throw new Error('Invalid GitHub repository URL. Expected https://github.com/owner/repo');
  }
  if (!isValidGitHubPrUrl(prUrl)) {
    throw new Error(
      'Invalid GitHub pull request URL. Expected https://github.com/owner/repo/pull/123'
    );
  }

  const contributions = getContributions();
  const canonicalTarget = canonicalizePrUrl(prUrl);
  if (contributions.some((c) => canonicalizePrUrl(c.prUrl) === canonicalTarget)) {
    throw new Error('This pull request URL has already been submitted.');
  }

  const profile = getProfile();
  const newContribution = {
    id: `pr-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000)}`,
    projectId: String(input.projectId || 'custom-project'),
    projectTitle: String(input.projectTitle || 'Custom Open Source Project'),
    issueId: input.issueId ? String(input.issueId) : undefined,
    issueTitle,
    repoUrl,
    prUrl,
    prNumber: extractPrNumber(prUrl),
    difficulty,
    // Security/fairness rule: points are strictly 0 until approved!
    points: 0,
    status: 'submitted',
    submittedAt: new Date().toISOString(),
    contributorName: profile.name,
    contributorHandle: profile.handle,
  };

  const updated = [newContribution, ...contributions];
  const storage = getStorage();
  if (storage) {
    storage.setItem(STORAGE_KEYS.CONTRIBUTIONS, JSON.stringify(updated));
    notifyStoreUpdate();
  }

  return newContribution;
}

export function updateContributionStatus(id, newStatus, reviewerNotes) {
  if (!CONTRIBUTION_STATUSES.includes(newStatus)) {
    throw new Error(`Invalid status: ${newStatus}`);
  }
  const contributions = getContributions();
  const index = contributions.findIndex((c) => c.id === id);
  if (index === -1) return null;

  const target = contributions[index];
  const pointsAwarded = newStatus === 'approved' ? DIFFICULTY_POINTS[target.difficulty] : 0;

  const updatedContribution = {
    ...target,
    status: newStatus,
    points: pointsAwarded,
    reviewedAt: newStatus !== 'submitted' ? new Date().toISOString() : undefined,
    reviewerNotes: reviewerNotes !== undefined ? reviewerNotes : target.reviewerNotes,
  };

  contributions[index] = updatedContribution;
  const storage = getStorage();
  if (storage) {
    storage.setItem(STORAGE_KEYS.CONTRIBUTIONS, JSON.stringify(contributions));
    notifyStoreUpdate();
  }

  return updatedContribution;
}

export function getLeaderboardEntries() {
  const profile = getProfile();
  const contributions = getContributions();
  const approvedList = contributions.filter((c) => c.status === 'approved');
  const userPoints = approvedList.reduce((sum, c) => sum + (c.points || 0), 0);
  const userApprovedPRs = approvedList.length;
  const normalizedUserHandle = profile.handle.trim().toLowerCase();

  let foundCurrentUser = false;
  const rows = FALLBACK_LEADERBOARD_ENTRIES.map((entry) => {
    const basePoints = entry.mergedPRs * POINTS_PER_SYNCED_PR;
    const isCurrentUser = entry.handle.trim().toLowerCase() === normalizedUserHandle;
    if (isCurrentUser) {
      foundCurrentUser = true;
      return {
        name: profile.name || entry.name,
        handle: profile.handle,
        avatar: profile.avatar || entry.avatar,
        mergedPRs: Math.max(entry.mergedPRs, userApprovedPRs),
        points: Math.max(basePoints, userPoints),
        isCurrentUser: true,
      };
    }
    return {
      ...entry,
      points: basePoints,
      isCurrentUser: false,
    };
  });

  if (!foundCurrentUser) {
    rows.push({
      name: profile.name,
      handle: profile.handle,
      avatar: profile.avatar,
      mergedPRs: userApprovedPRs,
      points: userPoints,
      isCurrentUser: true,
    });
  }

  rows.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.mergedPRs !== a.mergedPRs) return b.mergedPRs - a.mergedPRs;
    return a.handle.localeCompare(b.handle);
  });

  return rows.map((row, idx) => ({
    ...row,
    rank: idx + 1,
    tier: row.points >= 1000 ? 'Elite' : row.points >= 500 ? 'Advocate' : 'Beginner',
  }));
}

export function computeGlobalRank(
  userPoints,
  userHandle,
  entries = FALLBACK_LEADERBOARD_ENTRIES.map((e) => ({
    handle: e.handle,
    points: e.mergedPRs * POINTS_PER_SYNCED_PR,
  }))
) {
  const normalizedHandle = String(userHandle || '').trim().toLowerCase();
  const list = entries.map((e) => ({
    handle: e.handle.toLowerCase(),
    points:
      e.handle.toLowerCase() === normalizedHandle ? Math.max(e.points, userPoints) : e.points,
  }));

  if (!list.some((e) => e.handle === normalizedHandle)) {
    list.push({ handle: normalizedHandle, points: userPoints });
  }

  list.sort((a, b) => b.points - a.points);
  const idx = list.findIndex((e) => e.handle === normalizedHandle);
  return idx >= 0 ? idx + 1 : list.length;
}

export function calculateStats() {
  const contributions = getContributions();
  const profile = getProfile();
  const approvedList = contributions.filter((c) => c.status === 'approved');
  const totalPoints = approvedList.reduce((sum, c) => sum + (c.points || 0), 0);
  const approvedCount = approvedList.length;
  const pendingCount = contributions.filter(
    (c) => c.status === 'submitted' || c.status === 'under_review'
  ).length;
  const rejectedCount = contributions.filter((c) => c.status === 'rejected').length;

  const rank = computeGlobalRank(totalPoints, profile.handle);

  return {
    totalPoints,
    approvedCount,
    pendingCount,
    rejectedCount,
    totalContributions: contributions.length,
    rank,
  };
}

export function getEligibility() {
  const stats = calculateStats();
  return TIER_DEFINITIONS.map((tierDef) => {
    const prProgress = Math.min(100, (stats.approvedCount / tierDef.requiredApprovedPRs) * 100);
    const pointProgress = Math.min(100, (stats.totalPoints / tierDef.requiredPoints) * 100);
    const progressPercentage = Math.round((prProgress + pointProgress) / 2);
    const isEligible =
      stats.approvedCount >= tierDef.requiredApprovedPRs &&
      stats.totalPoints >= tierDef.requiredPoints;

    return {
      ...tierDef,
      progressPercentage,
      isEligible,
    };
  });
}

export function getCertificates() {
  const storage = getStorage();
  if (!storage) return clone(DEFAULT_CERTIFICATES);
  try {
    const raw = storage.getItem(STORAGE_KEYS.CERTIFICATES);
    if (!raw) {
      const initial = clone(DEFAULT_CERTIFICATES);
      storage.setItem(STORAGE_KEYS.CERTIFICATES, JSON.stringify(initial));
      return initial;
    }
    return JSON.parse(raw);
  } catch {
    return clone(DEFAULT_CERTIFICATES);
  }
}

export function generateCertificate(tier, nameOverride) {
  const tierDef = TIER_DEFINITIONS.find((t) => t.tier === tier);
  if (!tierDef) {
    throw new Error(`Unknown certificate tier: ${tier}`);
  }

  const eligibility = getEligibility().find((e) => e.tier === tier);
  if (!eligibility || !eligibility.isEligible) {
    throw new Error(
      `Not yet eligible for ${tier} certificate. Requires ${tierDef.requiredApprovedPRs} approved PR(s) and ${tierDef.requiredPoints} points.`
    );
  }

  const certs = getCertificates();
  const profile = getProfile();
  const stats = calculateStats();
  const contributorName = String(nameOverride || '').trim() || profile.name;

  const existingIds = new Set(
    [...certs, ...PUBLIC_REGISTRY_CERTIFICATES].map((c) => c.verificationId)
  );
  let verificationId = '';
  do {
    const randNum = Math.floor(1000 + Math.random() * 9000);
    verificationId = `CF-2026-${randNum}`;
  } while (existingIds.has(verificationId));

  const id = `cert-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000)}`;
  const hash = `0x${Array.from({ length: 32 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('')}`;

  const newCert = {
    id,
    verificationId,
    contributorName,
    contributorHandle: profile.handle,
    tier,
    title: tierDef.title,
    description: tierDef.description,
    totalPoints: stats.totalPoints,
    approvedContributionsCount: stats.approvedCount,
    issueDate: new Date().toISOString().split('T')[0],
    hash,
    verificationUrl: `?view=verify&id=${verificationId}#verify/${verificationId}`,
  };

  const updated = [newCert, ...certs];
  const storage = getStorage();
  if (storage) {
    storage.setItem(STORAGE_KEYS.CERTIFICATES, JSON.stringify(updated));
    notifyStoreUpdate();
  }

  return newCert;
}

/**
 * Extracts a certificate verification token from a raw ID, hash, query string, or full URL.
 */
export function extractVerificationToken(input) {
  let raw = String(input || '').trim();
  if (!raw) return '';

  // Check ?id=... query parameter if present
  const queryIdMatch = raw.match(/[?&](?:id|verify)=([^&#]+)/i);
  if (queryIdMatch && queryIdMatch[1]) {
    raw = decodeURIComponent(queryIdMatch[1]).trim();
  } else if (raw.includes('#verify/')) {
    raw = raw.split('#verify/')[1].split(/[?#]/)[0].trim();
  } else {
    raw = raw.split(/[?#]/)[0].trim();
    if (raw.includes('/')) {
      const segments = raw.split('/').filter(Boolean);
      raw = segments[segments.length - 1] || raw;
    }
  }

  return raw.toUpperCase();
}

export function verifyCertificate(searchInput) {
  const normalized = extractVerificationToken(searchInput);
  if (!normalized) return null;

  const certs = [...getCertificates(), ...PUBLIC_REGISTRY_CERTIFICATES];
  return (
    certs.find(
      (c) =>
        c.verificationId.toUpperCase() === normalized ||
        c.id.toUpperCase() === normalized ||
        c.hash.toUpperCase() === normalized
    ) || null
  );
}

export function getSampleVerificationIds() {
  const userIds = getCertificates().map((c) => c.verificationId);
  const publicIds = PUBLIC_REGISTRY_CERTIFICATES.map((c) => c.verificationId);
  return Array.from(new Set([...userIds, ...publicIds])).slice(0, 4);
}

export function resetDemoData() {
  const storage = getStorage();
  if (storage) {
    storage.setItem(STORAGE_KEYS.PROFILE, JSON.stringify(clone(DEFAULT_PROFILE)));
    storage.setItem(STORAGE_KEYS.CONTRIBUTIONS, JSON.stringify(clone(DEFAULT_CONTRIBUTIONS)));
    storage.setItem(STORAGE_KEYS.CERTIFICATES, JSON.stringify(clone(DEFAULT_CERTIFICATES)));
    notifyStoreUpdate();
  }
  return {
    profile: getProfile(),
    contributions: getContributions(),
    certificates: getCertificates(),
  };
}
