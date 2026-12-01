export type ContributionStatus = 'submitted' | 'under_review' | 'approved' | 'rejected';

export type DifficultyLevel = 'Beginner' | 'Intermediate' | 'Advanced';

export interface Contribution {
  id: string;
  projectId: string;
  projectTitle: string;
  issueId?: string;
  issueTitle: string;
  repoUrl: string;
  prUrl: string;
  prNumber?: number;
  difficulty: DifficultyLevel;
  points: number; // Awarded strictly upon approval
  status: ContributionStatus;
  submittedAt: string;
  reviewedAt?: string;
  reviewerNotes?: string;
  contributorName: string;
  contributorHandle: string;
}

export type CertificateTier = 'Beginner' | 'Advocate' | 'Elite';

export interface Certificate {
  id: string;
  verificationId: string;
  contributorName: string;
  contributorHandle: string;
  tier: CertificateTier;
  title: string;
  description: string;
  totalPoints: number;
  approvedContributionsCount: number;
  issueDate: string;
  hash: string;
  verificationUrl: string;
}

export interface ContributorProfile {
  name: string;
  handle: string;
  avatar: string;
  bio: string;
  joinedDate: string;
}

export interface EligibilityStatus {
  tier: CertificateTier;
  title: string;
  description: string;
  requiredApprovedPRs: number;
  requiredPoints: number;
  isEligible: boolean;
  progressPercentage: number;
}
