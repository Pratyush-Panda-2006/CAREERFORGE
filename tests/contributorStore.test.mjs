import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Lightweight browser localStorage + window polyfill for Node test execution
const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, val) => storage.set(key, String(val)),
  removeItem: (key) => storage.delete(key),
  clear: () => storage.clear(),
};
globalThis.window = {
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
  location: { origin: 'https://careerforge.test' },
};
if (typeof globalThis.CustomEvent === 'undefined') {
  globalThis.CustomEvent = class CustomEvent {
    constructor(type) {
      this.type = type;
    }
  };
}

const store = await import('../src/lib/contributorStore.ts');

describe('Verified Contributor Journey Store (#4553)', () => {
  beforeEach(() => {
    storage.clear();
  });

  it('validates GitHub repository and pull request URLs strictly and detects canonical duplicates', () => {
    assert.equal(store.isValidGitHubRepoUrl('https://github.com/Pratyush-Panda-2006/CAREERFORGE'), true);
    assert.equal(store.isValidGitHubRepoUrl('https://github.com/owner'), false);

    assert.equal(
      store.isValidGitHubPrUrl('https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/4553'),
      true
    );
    assert.equal(
      store.isValidGitHubPrUrl('https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/4553/files'),
      true
    );
    assert.equal(store.isValidGitHubPrUrl('https://github.com/Pratyush-Panda-2006/CAREERFORGE'), false);
    assert.equal(store.isValidGitHubPrUrl('https://github.com/Pratyush-Panda-2006/CAREERFORGE/issues/1'), false);

    assert.equal(
      store.canonicalizePrUrl('https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/4553/files?w=1'),
      store.canonicalizePrUrl('https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/4553')
    );
  });

  it('rejects duplicate or malformed PR submissions', () => {
    assert.throws(
      () =>
        store.addContribution({
          projectId: 'ecommerce-store',
          projectTitle: 'showcase/ecommerce-store',
          issueTitle: 'Bad URL test',
          repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
          prUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE/issues/4553',
          difficulty: 'Beginner',
        }),
      /Invalid GitHub pull request URL/
    );

    store.addContribution({
      projectId: 'ecommerce-store',
      projectTitle: 'showcase/ecommerce-store',
      issueTitle: 'Valid PR',
      repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
      prUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/4999',
      difficulty: 'Beginner',
    });

    assert.throws(
      () =>
        store.addContribution({
          projectId: 'ecommerce-store',
          projectTitle: 'showcase/ecommerce-store',
          issueTitle: 'Duplicate PR variant',
          repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
          prUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/4999/files',
          difficulty: 'Beginner',
        }),
      /already been submitted/
    );
  });

  it('awards points only after a submitted PR is approved', () => {
    const initialStats = store.calculateStats();
    assert.equal(initialStats.totalPoints, 850);
    assert.equal(initialStats.approvedCount, 3);

    const created = store.addContribution({
      projectId: 'ecommerce-store',
      projectTitle: 'showcase/ecommerce-store',
      issueId: '#109',
      issueTitle: 'Add Keyboard Shortcuts',
      repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
      prUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/4901',
      difficulty: 'Intermediate',
    });

    assert.equal(created.status, 'submitted');
    assert.equal(created.points, 0);
    assert.equal(created.prNumber, 4901);

    // Submitted does not award points
    assert.equal(store.calculateStats().totalPoints, 850);

    // Moving to under_review still awards 0 points
    const underReview = store.updateContributionStatus(created.id, 'under_review');
    assert.equal(underReview?.status, 'under_review');
    assert.equal(underReview?.points, 0);
    assert.equal(store.calculateStats().totalPoints, 850);

    // Approving awards Intermediate difficulty points (250)
    const approved = store.updateContributionStatus(created.id, 'approved');
    assert.equal(approved?.status, 'approved');
    assert.equal(approved?.points, 250);
    assert.equal(store.calculateStats().totalPoints, 1100);
    assert.equal(store.calculateStats().approvedCount, 4);

    // Rejecting or reopening removes awarded points
    const rejected = store.updateContributionStatus(created.id, 'rejected', 'Needs unit tests');
    assert.equal(rejected?.points, 0);
    assert.equal(store.calculateStats().totalPoints, 850);
    assert.equal(store.calculateStats().rejectedCount, 1);
  });

  it('updates profile initials and normalizes GitHub handle', () => {
    const updated = store.updateProfile({
      name: 'Priya Sharma',
      handle: 'priyasharma',
    });
    assert.equal(updated.name, 'Priya Sharma');
    assert.equal(updated.handle, '@priyasharma');
    assert.equal(updated.avatar, 'PS');
  });

  it('enforces eligibility before minting and verifies generated & registry certificates', () => {
    // Seeded 3 approved PRs and 850 PTS -> Beginner & Advocate eligible, Elite locked
    let eligibility = store.getEligibility();
    assert.equal(eligibility.find((e) => e.tier === 'Beginner')?.isEligible, true);
    assert.equal(eligibility.find((e) => e.tier === 'Advocate')?.isEligible, true);
    assert.equal(eligibility.find((e) => e.tier === 'Elite')?.isEligible, false);

    assert.throws(
      () => store.generateCertificate('Elite', 'Alex Rivera'),
      /Eligibility criteria not yet met/
    );

    // Add & approve 2 more Beginner PRs (total 5 approved PRs, 1050 PTS -> Elite unlocked)
    for (const num of [4902, 4903]) {
      const c = store.addContribution({
        projectId: 'agency-studio',
        projectTitle: 'showcase/agency-studio',
        issueTitle: `Feature ${num}`,
        repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
        prUrl: `https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/${num}`,
        difficulty: 'Beginner',
      });
      store.updateContributionStatus(c.id, 'approved');
    }

    eligibility = store.getEligibility();
    assert.equal(eligibility.find((e) => e.tier === 'Elite')?.isEligible, true);

    const cert = store.generateCertificate('Elite', 'Alex Rivera');
    assert.match(cert.verificationId, /^CF-2026-\d{4}$/);
    assert.equal(cert.totalPoints, 1050);
    assert.equal(cert.approvedContributionsCount, 5);

    // Verify by ID, full URL with query params, and hash
    assert.equal(store.verifyCertificate(cert.verificationId)?.id, cert.id);
    assert.equal(
      store.verifyCertificate(`https://careerforge.dev/verify/${cert.verificationId}?utm=linkedin`)?.id,
      cert.id
    );
    assert.equal(store.verifyCertificate(cert.hash)?.id, cert.id);

    // Public registry certificates verify cleanly
    assert.equal(store.verifyCertificate('CERT-2026-1001')?.contributorName, 'AdityaNarayanPadhi');
    assert.equal(store.verifyCertificate('CERT-DOES-NOT-EXIST'), null);
  });

  it('computes consistent global rank against leaderboard entries', () => {
    const rankLow = store.computeGlobalRank(850, '@alexrivera');
    const rankTop = store.computeGlobalRank(200000, '@alexrivera');
    assert.equal(rankLow, 16);
    assert.equal(rankTop, 1);
  });
});
