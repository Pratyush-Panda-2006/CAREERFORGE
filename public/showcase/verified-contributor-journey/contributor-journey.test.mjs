import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const memoryStorage = new Map();
globalThis.localStorage = {
  getItem: (key) => (memoryStorage.has(key) ? memoryStorage.get(key) : null),
  setItem: (key, value) => memoryStorage.set(key, String(value)),
  removeItem: (key) => memoryStorage.delete(key),
  clear: () => memoryStorage.clear(),
};

const store = await import('./contributor-store.js');
const catalog = await import('./projects-data.js');

describe('Verified Contributor Journey (#4553)', () => {
  beforeEach(() => {
    memoryStorage.clear();
  });

  it('validates GitHub repository and PR URLs and detects canonical duplicates', () => {
    assert.equal(
      store.isValidGitHubRepoUrl('https://github.com/Pratyush-Panda-2006/CAREERFORGE'),
      true
    );
    assert.equal(store.isValidGitHubRepoUrl('https://github.com/only-owner'), false);

    assert.equal(
      store.isValidGitHubPrUrl('https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/4553'),
      true
    );
    assert.equal(
      store.isValidGitHubPrUrl(
        'https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/4553/files?w=1'
      ),
      true
    );
    assert.equal(
      store.isValidGitHubPrUrl('https://github.com/Pratyush-Panda-2006/CAREERFORGE/issues/4553'),
      false
    );

    assert.equal(
      store.canonicalizePrUrl(
        'https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/4553/files?w=1'
      ),
      store.canonicalizePrUrl('https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/4553')
    );
  });

  it('rejects malformed or duplicate PR submissions', () => {
    assert.throws(
      () =>
        store.addContribution({
          projectId: 'ecommerce-store',
          projectTitle: 'showcase/ecommerce-store',
          issueTitle: 'Invalid PR URL',
          repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
          prUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE/issues/101',
          difficulty: 'Beginner',
        }),
      /Invalid GitHub pull request URL/
    );

    store.addContribution({
      projectId: 'ecommerce-store',
      projectTitle: 'showcase/ecommerce-store',
      issueTitle: 'Add Cart Item Quantity Controls',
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
          prUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/4999/commits',
          difficulty: 'Beginner',
        }),
      /already been submitted/
    );
  });

  it('awards points strictly upon approval and revokes points if status moves away from approved', () => {
    const initialStats = store.calculateStats();
    assert.equal(initialStats.totalPoints, 850);
    assert.equal(initialStats.approvedCount, 3);

    const created = store.addContribution({
      projectId: 'docs-portal',
      projectTitle: 'showcase/docs-portal',
      issueId: '#601',
      issueTitle: 'Add One-Click Copy Button to Code Blocks',
      repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
      prUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/5001',
      difficulty: 'Intermediate',
    });

    assert.equal(created.status, 'submitted');
    assert.equal(created.points, 0);
    assert.equal(store.calculateStats().totalPoints, 850);

    const underReview = store.updateContributionStatus(created.id, 'under_review');
    assert.equal(underReview.status, 'under_review');
    assert.equal(underReview.points, 0);
    assert.equal(store.calculateStats().totalPoints, 850);

    const approved = store.updateContributionStatus(created.id, 'approved', 'LGTM!');
    assert.equal(approved.status, 'approved');
    assert.equal(approved.points, store.DIFFICULTY_POINTS.Intermediate);
    assert.equal(store.calculateStats().totalPoints, 850 + 250);
    assert.equal(store.calculateStats().approvedCount, 4);

    const rejected = store.updateContributionStatus(created.id, 'rejected', 'Needs tests');
    assert.equal(rejected.status, 'rejected');
    assert.equal(rejected.points, 0);
    assert.equal(store.calculateStats().totalPoints, 850);
  });

  it('syncs verified contributor points and handle onto the global leaderboard', () => {
    store.updateProfile({ name: 'Divya Gavali', handle: 'divya-dev' });
    const beforeRank = store.calculateStats().rank;

    const added = store.addContribution({
      projectId: 'developer-portfolio',
      projectTitle: 'showcase/developer-portfolio',
      issueId: '#503',
      issueTitle: 'Add Distributed Architecture Graph Visualizer',
      repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
      prUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/5105',
      difficulty: 'Advanced',
    });
    store.updateContributionStatus(added.id, 'approved');

    const leaderboard = store.getLeaderboardEntries();
    const userRow = leaderboard.find((e) => e.isCurrentUser);
    assert.ok(userRow);
    assert.equal(userRow.handle, '@divya-dev');
    assert.equal(userRow.points, 850 + 500);
    assert.equal(userRow.mergedPRs, 4);
    assert.equal(userRow.rank, store.calculateStats().rank);
    assert.ok(userRow.rank <= beforeRank);
  });

  it('gates certificate generation on eligibility criteria and verifies by ID, hash, or URL', () => {
    // Initially 850 pts & 3 approved PRs -> eligible for Beginner & Advocate, NOT Elite (requires 5 PRs & 1000 pts)
    const eligibilityBefore = store.getEligibility();
    assert.equal(eligibilityBefore.find((e) => e.tier === 'Beginner').isEligible, true);
    assert.equal(eligibilityBefore.find((e) => e.tier === 'Advocate').isEligible, true);
    assert.equal(eligibilityBefore.find((e) => e.tier === 'Elite').isEligible, false);

    assert.throws(() => store.generateCertificate('Elite'), /Not yet eligible for Elite/);

    // Approve 2 more PRs (reaching 5 approved PRs & 1100+ points) to unlock Elite
    const pr4 = store.addContribution({
      projectId: 'saas-launchpad',
      projectTitle: 'showcase/saas-launchpad',
      issueTitle: 'ROI Calculator',
      repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
      prUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/5201',
      difficulty: 'Intermediate',
    });
    const pr5 = store.addContribution({
      projectId: 'docs-portal',
      projectTitle: 'showcase/docs-portal',
      issueTitle: 'Copy Code Action',
      repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
      prUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/5202',
      difficulty: 'Beginner',
    });
    store.updateContributionStatus(pr4.id, 'approved');
    store.updateContributionStatus(pr5.id, 'approved');

    const cert = store.generateCertificate('Elite', 'Alex Rivera');
    assert.match(cert.verificationId, /^CF-2026-\d{4}$/);
    assert.equal(cert.totalPoints, 1200);
    assert.equal(cert.approvedContributionsCount, 5);

    // Verify by ID, lowercase hash, query link, and hash-route URL
    assert.equal(store.verifyCertificate(cert.verificationId)?.id, cert.id);
    assert.equal(store.verifyCertificate(cert.hash)?.id, cert.id);
    assert.equal(
      store.verifyCertificate(
        `https://careerforge.dev/showcase/verified-contributor-journey/index.html?view=verify&id=${cert.verificationId}#verify/${cert.verificationId}`
      )?.id,
      cert.id
    );
    assert.equal(store.verifyCertificate('CERT-DOES-NOT-EXIST'), null);
  });

  it('filters showcase projects and beginner-friendly issues accurately', () => {
    const beginnerOnly = catalog.filterProjectsAndIssues(catalog.PROJECTS_CATALOG, {
      beginnerOnly: true,
    });
    assert.ok(beginnerOnly.length > 0);
    for (const proj of beginnerOnly) {
      for (const issue of proj.issues) {
        assert.ok(issue.beginnerFriendly || issue.difficulty === 'Beginner');
      }
    }

    const searchById = catalog.filterProjectsAndIssues(catalog.PROJECTS_CATALOG, {
      query: '#601',
    });
    assert.equal(searchById.length, 1);
    assert.equal(searchById[0].id, 'docs-portal');
    assert.equal(searchById[0].issues[0].id, '#601');
  });
});
