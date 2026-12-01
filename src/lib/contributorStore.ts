import type {
  Contribution,
  ContributionStatus,
  DifficultyLevel,
  Certificate,
  CertificateTier,
  ContributorProfile,
  EligibilityStatus,
} from '../types/contributor';

export const DIFFICULTY_POINTS: Record<DifficultyLevel, number> = {
  Beginner: 100,
  Intermediate: 250,
  Advanced: 500,
};

export interface LeaderboardEntrySeed {
  rank: number;
  name: string;
  handle: string;
  avatar: string;
  mergedPRs: number;
}

export const FALLBACK_LEADERBOARD_ENTRIES: LeaderboardEntrySeed[] = [
  { rank: 1, name: 'AdityaNarayanPadhi', handle: '@AdityaNarayanPadhi', avatar: 'AN', mergedPRs: 554 },
  { rank: 2, name: 'souravranjanmirdha-sudo', handle: '@souravranjanmirdha-sudo', avatar: 'SR', mergedPRs: 427 },
  { rank: 3, name: 'riteshbonthalakoti', handle: '@riteshbonthalakoti', avatar: 'RB', mergedPRs: 282 },
  { rank: 4, name: 'Harshit214713', handle: '@Harshit214713', avatar: 'HB', mergedPRs: 176 },
  { rank: 5, name: 'harshvardhan60792', handle: '@harshvardhan60792', avatar: 'HV', mergedPRs: 151 },
  { rank: 6, name: 'divyanshAgarwal123', handle: '@divyanshAgarwal123', avatar: 'DA', mergedPRs: 144 },
  { rank: 7, name: 'Aditya8369', handle: '@Aditya8369', avatar: 'A8', mergedPRs: 61 },
  { rank: 8, name: 'gavalidivya0-arch', handle: '@gavalidivya0-arch', avatar: 'GA', mergedPRs: 47 },
  { rank: 9, name: 'Pruthviraj-patil20', handle: '@Pruthviraj-patil20', avatar: 'PP', mergedPRs: 37 },
  { rank: 10, name: 'Anshuu2004', handle: '@Anshuu2004', avatar: 'AC', mergedPRs: 33 },
  { rank: 11, name: 'SwatiManjari', handle: '@SwatiManjari', avatar: 'SM', mergedPRs: 27 },
  { rank: 12, name: 'Sarbajit-Sengupta', handle: '@Sarbajit-Sengupta', avatar: 'SS', mergedPRs: 25 },
  { rank: 13, name: 'shahkhushi0307', handle: '@shahkhushi0307', avatar: 'SK', mergedPRs: 14 },
  { rank: 14, name: 'sumittiwari1302', handle: '@sumittiwari1302', avatar: 'ST', mergedPRs: 14 },
  { rank: 15, name: 'chanchall26', handle: '@chanchall26', avatar: 'C2', mergedPRs: 11 },
];

export const POINTS_PER_SYNCED_PR = 215;

export function computeAvatarInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CF';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function normalizeGitHubHandle(handle: string): string {
  const trimmed = handle.trim();
  if (!trimmed) return '@contributor';
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

export function isValidGitHubRepoUrl(url: string): boolean {
  return /^https?:\/\/(www\.)?github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/.*)?$/i.test(
    url.trim()
  );
}

export function isValidGitHubPrUrl(url: string): boolean {
  return /^https?:\/\/(www\.)?github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/\d+(?:[/?#].*)?$/i.test(
    url.trim()
  );
}

/**
 * Extracts a canonical identifier (`owner/repo/pull/123`) from a GitHub PR URL
 * so variants like `/pull/123/files` or query params match as duplicates.
 */
export function canonicalizePrUrl(url: string): string {
  const match = url
    .trim()
    .match(/^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/\d+)/i);
  if (match) return match[1].toLowerCase();
  return url.trim().replace(/\/+$/, '').toLowerCase();
}

export function computeGlobalRank(
  userPoints: number,
  userHandle: string,
  entries: Array<{ handle: string; points: number }> = FALLBACK_LEADERBOARD_ENTRIES.map((e) => ({
    handle: e.handle,
    points: e.mergedPRs * POINTS_PER_SYNCED_PR,
  }))
): number {
  const normalizedHandle = userHandle.trim().toLowerCase();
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

const STORAGE_KEYS = {
  PROFILE: 'cf_contributor_profile_v1',
  CONTRIBUTIONS: 'cf_contributions_v1',
  CERTIFICATES: 'cf_certificates_v1',
};

const DEFAULT_PROFILE: ContributorProfile = {
  name: 'Alex Rivera',
  handle: '@alexrivera',
  avatar: 'AR',
  bio: 'Full-stack open source builder passionate about scalable web architectures, design systems, and developer tooling.',
  joinedDate: 'Jan 2026',
};

const DEFAULT_CONTRIBUTIONS: Contribution[] = [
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
    reviewerNotes: 'Well tested component controls, matches glassmorphism design tokens.',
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
    reviewerNotes: 'Smooth swipe physics and accessible ARIA live attributes.',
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
    reviewerNotes: 'Excellent multi-currency calculation and cyber aesthetic design.',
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

const DEFAULT_CERTIFICATES: Certificate[] = [
  {
    id: 'cert-init-1',
    verificationId: 'CERT-2026-8942',
    contributorName: 'Alex Rivera',
    contributorHandle: '@alexrivera',
    tier: 'Advocate',
    title: 'Open Source Advocate Contributor',
    description:
      'Awarded for demonstrating continuous engineering excellence, resolving intermediate/advanced showcase issues, and accumulating over 850 verified points.',
    totalPoints: 850,
    approvedContributionsCount: 3,
    issueDate: '2026-03-26',
    hash: '0x8f2a64c7e19b0235ad491f63bc0d15e',
    verificationUrl: '/verify/CERT-2026-8942',
  },
];

const PUBLIC_REGISTRY_CERTIFICATES: Certificate[] = [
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
    verificationUrl: '/verify/CERT-2026-1001',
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
    verificationUrl: '/verify/CERT-2026-1002',
  },
];

function notifyStoreUpdate() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cf_contributor_store_change'));
  }
}

export function getProfile(): ContributorProfile {
  if (typeof window === 'undefined') return DEFAULT_PROFILE;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PROFILE);
    if (!raw) {
      localStorage.setItem(STORAGE_KEYS.PROFILE, JSON.stringify(DEFAULT_PROFILE));
      return DEFAULT_PROFILE;
    }
    return JSON.parse(raw);
  } catch {
    return DEFAULT_PROFILE;
  }
}

export function updateProfile(updated: Partial<ContributorProfile>): ContributorProfile {
  const current = getProfile();
  const mergedName =
    (updated.name !== undefined ? updated.name : current.name).trim() || current.name;
  const mergedHandle = normalizeGitHubHandle(
    updated.handle !== undefined ? updated.handle : current.handle
  );
  const next: ContributorProfile = {
    ...current,
    ...updated,
    name: mergedName,
    handle: mergedHandle,
    avatar: updated.avatar || computeAvatarInitials(mergedName),
  };
  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_KEYS.PROFILE, JSON.stringify(next));
    notifyStoreUpdate();
  }
  return next;
}

export function getContributions(): Contribution[] {
  if (typeof window === 'undefined') return DEFAULT_CONTRIBUTIONS;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CONTRIBUTIONS);
    if (!raw) {
      localStorage.setItem(STORAGE_KEYS.CONTRIBUTIONS, JSON.stringify(DEFAULT_CONTRIBUTIONS));
      return DEFAULT_CONTRIBUTIONS;
    }
    return JSON.parse(raw);
  } catch {
    return DEFAULT_CONTRIBUTIONS;
  }
}

export function addContribution(data: {
  projectId: string;
  projectTitle: string;
  issueId?: string;
  issueTitle: string;
  repoUrl: string;
  prUrl: string;
  difficulty: DifficultyLevel;
}): Contribution {
  const contributions = getContributions();
  const profile = getProfile();
  const trimmedRepo =
    data.repoUrl.trim() || 'https://github.com/Pratyush-Panda-2006/CAREERFORGE';
  const trimmedPr = data.prUrl.trim();

  if (!isValidGitHubRepoUrl(trimmedRepo)) {
    throw new Error('Invalid GitHub repository URL.');
  }
  if (!isValidGitHubPrUrl(trimmedPr)) {
    throw new Error('Invalid GitHub pull request URL.');
  }

  const canonicalPr = canonicalizePrUrl(trimmedPr);
  if (contributions.some((c) => canonicalizePrUrl(c.prUrl) === canonicalPr)) {
    throw new Error('This Pull Request URL has already been submitted.');
  }

  const id = `pr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const prMatch = trimmedPr.match(/\/pull\/(\d+)/i);
  const prNumber = prMatch ? parseInt(prMatch[1], 10) : Math.floor(4000 + Math.random() * 900);

  const newContribution: Contribution = {
    id,
    projectId: data.projectId,
    projectTitle: data.projectTitle.trim(),
    issueId: data.issueId?.trim() || `#${Math.floor(100 + Math.random() * 899)}`,
    issueTitle: data.issueTitle.trim(),
    repoUrl: trimmedRepo,
    prUrl: trimmedPr,
    prNumber,
    difficulty: data.difficulty,
    points: 0, // Points are strictly awarded only upon approval
    status: 'submitted',
    submittedAt: new Date().toISOString(),
    contributorName: profile.name,
    contributorHandle: profile.handle,
  };

  const updated = [newContribution, ...contributions];
  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_KEYS.CONTRIBUTIONS, JSON.stringify(updated));
    notifyStoreUpdate();
  }

  return newContribution;
}

export function updateContributionStatus(
  id: string,
  newStatus: ContributionStatus,
  reviewerNotes?: string
): Contribution | null {
  const contributions = getContributions();
  const index = contributions.findIndex((c) => c.id === id);
  if (index === -1) return null;

  const target = contributions[index];
  const pointsAwarded = newStatus === 'approved' ? DIFFICULTY_POINTS[target.difficulty] : 0;

  const updatedContribution: Contribution = {
    ...target,
    status: newStatus,
    points: pointsAwarded,
    reviewedAt: newStatus !== 'submitted' ? new Date().toISOString() : undefined,
    reviewerNotes: reviewerNotes !== undefined ? reviewerNotes : target.reviewerNotes,
  };

  contributions[index] = updatedContribution;

  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_KEYS.CONTRIBUTIONS, JSON.stringify(contributions));
    notifyStoreUpdate();
  }

  return updatedContribution;
}

export function resetContributorStore(): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STORAGE_KEYS.PROFILE, JSON.stringify(DEFAULT_PROFILE));
  localStorage.setItem(STORAGE_KEYS.CONTRIBUTIONS, JSON.stringify(DEFAULT_CONTRIBUTIONS));
  localStorage.setItem(STORAGE_KEYS.CERTIFICATES, JSON.stringify(DEFAULT_CERTIFICATES));
  notifyStoreUpdate();
}

export function calculateStats() {
  const contributions = getContributions();
  const profile = getProfile();
  const approvedList = contributions.filter((c) => c.status === 'approved');
  const totalPoints = approvedList.reduce((sum, c) => sum + (c.points || 0), 0);
  const approvedCount = approvedList.length;
  const submittedCount = contributions.filter((c) => c.status === 'submitted').length;
  const underReviewCount = contributions.filter((c) => c.status === 'under_review').length;
  const pendingCount = submittedCount + underReviewCount;
  const rejectedCount = contributions.filter((c) => c.status === 'rejected').length;

  const rank = computeGlobalRank(totalPoints, profile.handle);

  return {
    totalPoints,
    approvedCount,
    pendingCount,
    submittedCount,
    underReviewCount,
    rejectedCount,
    totalContributions: contributions.length,
    rank,
  };
}

export function getEligibility(): EligibilityStatus[] {
  const stats = calculateStats();

  const tiers: Array<{
    tier: CertificateTier;
    title: string;
    description: string;
    requiredApprovedPRs: number;
    requiredPoints: number;
  }> = [
    {
      tier: 'Beginner',
      title: 'Verified Open Source Contributor',
      description: 'Submit and merge at least 1 verified PR (100+ points) across any showcase repository.',
      requiredApprovedPRs: 1,
      requiredPoints: 100,
    },
    {
      tier: 'Advocate',
      title: 'Open Source Advocate Contributor',
      description: 'Accumulate 500+ points and 3 verified PRs demonstrating consistent quality & technical depth.',
      requiredApprovedPRs: 3,
      requiredPoints: 500,
    },
    {
      tier: 'Elite',
      title: 'CareerForge Elite Contributor',
      description: 'Achieve 1000+ points and 5 verified PRs solving advanced features across the ecosystem.',
      requiredApprovedPRs: 5,
      requiredPoints: 1000,
    },
  ];

  return tiers.map((t) => {
    const prRatio = Math.min(1, stats.approvedCount / t.requiredApprovedPRs);
    const ptsRatio = Math.min(1, stats.totalPoints / t.requiredPoints);
    const progressPercentage = Math.round(((prRatio + ptsRatio) / 2) * 100);
    const isEligible =
      stats.approvedCount >= t.requiredApprovedPRs && stats.totalPoints >= t.requiredPoints;

    return {
      ...t,
      progressPercentage,
      isEligible,
    };
  });
}

export function getCertificates(): Certificate[] {
  if (typeof window === 'undefined') return DEFAULT_CERTIFICATES;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CERTIFICATES);
    if (!raw) {
      localStorage.setItem(STORAGE_KEYS.CERTIFICATES, JSON.stringify(DEFAULT_CERTIFICATES));
      return DEFAULT_CERTIFICATES;
    }
    return JSON.parse(raw);
  } catch {
    return DEFAULT_CERTIFICATES;
  }
}

export function generateCertificate(tier: CertificateTier, nameOverride?: string): Certificate {
  const eligibility = getEligibility();
  const tierStatus = eligibility.find((item) => item.tier === tier);
  if (!tierStatus?.isEligible) {
    throw new Error(`Eligibility criteria not yet met for ${tier} certificate.`);
  }

  const certs = getCertificates();
  const profile = getProfile();
  const stats = calculateStats();

  const contributorName = nameOverride?.trim() || profile.name;
  let verificationId = '';
  const existingIds = new Set(
    [...certs, ...PUBLIC_REGISTRY_CERTIFICATES].map((c) => c.verificationId)
  );
  do {
    const randNum = Math.floor(1000 + Math.random() * 9000);
    verificationId = `CF-2026-${randNum}`;
  } while (existingIds.has(verificationId));

  const tierTitles: Record<CertificateTier, { title: string; desc: string }> = {
    Beginner: {
      title: 'Verified Open Source Contributor',
      desc: 'Officially credentialed for initiating real-world open-source contributions with verified engineering rigor.',
    },
    Advocate: {
      title: 'Open Source Advocate Contributor',
      desc: 'Officially credentialed for active multi-project contribution, peer code quality adherence, and ecosystem acceleration.',
    },
    Elite: {
      title: 'CareerForge Elite Contributor',
      desc: 'Highest engineering distinction awarded for mastery across enterprise showcases, advanced algorithms, and community leadership.',
    },
  };

  const id = `cert-${Date.now().toString(36)}`;
  const hash = `0x${Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('')}`;

  const newCert: Certificate = {
    id,
    verificationId,
    contributorName,
    contributorHandle: profile.handle,
    tier,
    title: tierTitles[tier].title,
    description: tierTitles[tier].desc,
    totalPoints: stats.totalPoints,
    approvedContributionsCount: stats.approvedCount,
    issueDate: new Date().toISOString().split('T')[0],
    hash,
    verificationUrl: `/verify/${verificationId}`,
  };

  const updated = [newCert, ...certs];
  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_KEYS.CERTIFICATES, JSON.stringify(updated));
    notifyStoreUpdate();
  }

  return newCert;
}

export function verifyCertificate(searchId: string): Certificate | null {
  const certs = [...getCertificates(), ...PUBLIC_REGISTRY_CERTIFICATES];
  let clean = searchId.trim();
  if (!clean) return null;

  clean = clean.split(/[?#]/)[0].trim();

  if (clean.includes('/')) {
    const segments = clean.split('/').filter(Boolean);
    clean = segments[segments.length - 1] || clean;
  }

  const normalized = clean.toUpperCase();

  const found = certs.find(
    (c) =>
      c.verificationId.toUpperCase() === normalized ||
      c.id.toUpperCase() === normalized ||
      c.hash.toUpperCase() === normalized
  );

  return found || null;
}

export function getSampleVerificationIds(): string[] {
  const userCerts = getCertificates().map((c) => c.verificationId);
  const pubCerts = PUBLIC_REGISTRY_CERTIFICATES.map((c) => c.verificationId);
  return Array.from(new Set([...userCerts, ...pubCerts])).slice(0, 4);
}
