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
    description: 'Awarded for demonstrating continuous engineering excellence, resolving intermediate/advanced showcase issues, and accumulating over 850 verified points.',
    totalPoints: 850,
    approvedContributionsCount: 3,
    issueDate: '2026-03-26',
    hash: '0x8f2a64c7e19b0235ad491f63bc0d15e',
    verificationUrl: '/verify/CERT-2026-8942',
  },
];

// Helper to notify listeners of state updates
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
  const next = { ...current, ...updated };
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

export function addContribution(
  data: {
    projectId: string;
    projectTitle: string;
    issueId?: string;
    issueTitle: string;
    repoUrl: string;
    prUrl: string;
    difficulty: DifficultyLevel;
  }
): Contribution {
  const contributions = getContributions();
  const profile = getProfile();

  const id = `pr-${Date.now().toString(36)}`;
  // Extract PR number from URL if possible
  const prMatch = data.prUrl.match(/\/pull\/(\d+)/i);
  const prNumber = prMatch ? parseInt(prMatch[1], 10) : Math.floor(4000 + Math.random() * 900);

  const newContribution: Contribution = {
    id,
    projectId: data.projectId,
    projectTitle: data.projectTitle,
    issueId: data.issueId || `#${Math.floor(100 + Math.random() * 899)}`,
    issueTitle: data.issueTitle,
    repoUrl: data.repoUrl || 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
    prUrl: data.prUrl,
    prNumber,
    difficulty: data.difficulty,
    points: 0, // 0 until approved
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

export function calculateStats() {
  const contributions = getContributions();
  const approvedList = contributions.filter((c) => c.status === 'approved');
  const totalPoints = approvedList.reduce((sum, c) => sum + (c.points || 0), 0);
  const approvedCount = approvedList.length;
  const pendingCount = contributions.filter((c) => c.status === 'submitted' || c.status === 'under_review').length;
  const rejectedCount = contributions.filter((c) => c.status === 'rejected').length;

  // Compute calculated rank based on points
  let rank = 12;
  if (totalPoints >= 1500) rank = 4;
  else if (totalPoints >= 1000) rank = 5;
  else if (totalPoints >= 700) rank = 7;
  else if (totalPoints >= 400) rank = 9;

  return {
    totalPoints,
    approvedCount,
    pendingCount,
    rejectedCount,
    totalContributions: contributions.length,
    rank,
  };
}

export function getEligibility(): EligibilityStatus[] {
  const stats = calculateStats();

  const tiers: {
    tier: CertificateTier;
    title: string;
    description: string;
    requiredApprovedPRs: number;
    requiredPoints: number;
  }[] = [
    {
      tier: 'Beginner',
      title: 'Verified Open Source Contributor',
      description: 'Awarded to developers who submit and pass their first verified open-source pull request.',
      requiredApprovedPRs: 1,
      requiredPoints: 100,
    },
    {
      tier: 'Advocate',
      title: 'Open Source Advocate Contributor',
      description: 'Awarded for completing 3+ verified PRs across multiple showcase projects with 500+ points.',
      requiredApprovedPRs: 3,
      requiredPoints: 500,
    },
    {
      tier: 'Elite',
      title: 'CareerForge Elite Contributor',
      description: 'Awarded for mastery in complex showcase architectures with 5+ approved contributions and 1,000+ points.',
      requiredApprovedPRs: 5,
      requiredPoints: 1000,
    },
  ];

  return tiers.map((t) => {
    const prProgress = Math.min(100, (stats.approvedCount / t.requiredApprovedPRs) * 100);
    const pointProgress = Math.min(100, (stats.totalPoints / t.requiredPoints) * 100);
    const progressPercentage = Math.round((prProgress + pointProgress) / 2);
    const isEligible = stats.approvedCount >= t.requiredApprovedPRs && stats.totalPoints >= t.requiredPoints;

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

const PUBLIC_REGISTRY_CERTIFICATES: Certificate[] = [
  {
    id: 'cert-pub-1',
    verificationId: 'CERT-2026-1001',
    contributorName: 'AdityaNarayanPadhi',
    contributorHandle: '@AdityaNarayanPadhi',
    tier: 'Elite',
    title: 'CareerForge Elite Contributor',
    description: 'Awarded for top-ranked open-source engineering excellence across 475 verified pull requests.',
    totalPoints: 102125,
    approvedContributionsCount: 475,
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
    description: 'Awarded for sustained architectural contributions across 359 merged pull requests.',
    totalPoints: 77185,
    approvedContributionsCount: 359,
    issueDate: '2026-03-29',
    hash: '0x3c7d55b2a091e4f8b6123984c7d10a2e',
    verificationUrl: '/verify/CERT-2026-1002',
  },
];

export function generateCertificate(tier: CertificateTier, nameOverride?: string): Certificate {
  const certs = getCertificates();
  const profile = getProfile();
  const stats = calculateStats();

  const contributorName = nameOverride?.trim() || profile.name;
  let verificationId = '';
  const existingIds = new Set([...certs, ...PUBLIC_REGISTRY_CERTIFICATES].map((c) => c.verificationId));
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

  // Support pasting a full URL like https://.../verify/CERT-2026-8942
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
