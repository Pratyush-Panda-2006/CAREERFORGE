import { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Trophy,
  GitPullRequest,
  CheckCircle2,
  Clock,
  AlertCircle,
  ExternalLink,
  Plus,
  Award,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  RefreshCw,
  X,
  Filter,
  Check,
  RotateCcw,
} from 'lucide-react';
import {
  getProfile,
  getContributions,
  addContribution,
  updateContributionStatus,
  calculateStats,
  getEligibility,
  updateProfile,
  computeGlobalRank,
  isValidGitHubPrUrl,
  isValidGitHubRepoUrl,
  canonicalizePrUrl,
  resetContributorStore,
  POINTS_PER_SYNCED_PR,
} from '../lib/contributorStore';
import type {
  Contribution,
  ContributionStatus,
  DifficultyLevel,
} from '../types/contributor';

type DashboardFilterTab = 'all' | 'pending' | 'completed' | ContributionStatus;

export default function Dashboard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [profile, setProfile] = useState(getProfile());
  const [contributions, setContributions] = useState<Contribution[]>(getContributions());
  const [stats, setStats] = useState(calculateStats());
  const [eligibility, setEligibility] = useState(getEligibility());

  const [activeTab, setActiveTab] = useState<DashboardFilterTab>('all');
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [leaderboardEntries, setLeaderboardEntries] = useState<
    Array<{ handle: string; points: number }> | undefined
  >(undefined);

  const [formData, setFormData] = useState({
    projectId: searchParams.get('project') || 'ecommerce-store',
    projectTitle: searchParams.get('projectTitle') || 'showcase/ecommerce-store',
    issueId: searchParams.get('issueId') || '',
    issueTitle: searchParams.get('issueTitle') || '',
    repoUrl: searchParams.get('repoUrl') || 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
    prUrl: '',
    difficulty: (searchParams.get('difficulty') as DifficultyLevel) || 'Beginner',
  });

  const [profileForm, setProfileForm] = useState({
    name: profile.name,
    handle: profile.handle,
    bio: profile.bio,
  });

  useEffect(() => {
    const handleStoreChange = () => {
      const nextProfile = getProfile();
      setProfile(nextProfile);
      setContributions(getContributions());
      setStats(calculateStats());
      setEligibility(getEligibility());
    };

    window.addEventListener('cf_contributor_store_change', handleStoreChange);
    return () => window.removeEventListener('cf_contributor_store_change', handleStoreChange);
  }, []);

  useEffect(() => {
    fetch(`/leaderboard.json?t=${Date.now()}`, { cache: 'no-store' })
      .then((res) => {
        if (!res.ok) throw new Error('Network error');
        return res.json();
      })
      .then((data) => {
        if (data && Array.isArray(data.contributors) && data.contributors.length > 0) {
          setLeaderboardEntries(
            data.contributors.map((item: { username: string; merged_prs?: number }) => ({
              handle: `@${item.username}`,
              points: (item.merged_prs || 0) * POINTS_PER_SYNCED_PR,
            }))
          );
        }
      })
      .catch(() => {
        // Fallback entries used automatically
      });
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSubmitModalOpen(false);
        setIsEditProfileOpen(false);
        setFormError(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Pre-fill submission modal when navigated from Projects page
  useEffect(() => {
    const project = searchParams.get('project');
    const issueTitle = searchParams.get('issueTitle');
    if (project || issueTitle) {
      const rawDifficulty = searchParams.get('difficulty');
      const validDifficulty: DifficultyLevel =
        rawDifficulty === 'Beginner' ||
        rawDifficulty === 'Intermediate' ||
        rawDifficulty === 'Advanced'
          ? rawDifficulty
          : 'Beginner';

      setFormData((prev) => ({
        ...prev,
        projectId: project || prev.projectId,
        projectTitle: searchParams.get('projectTitle') || prev.projectTitle,
        issueId: searchParams.get('issueId') || prev.issueId,
        issueTitle: issueTitle || prev.issueTitle,
        difficulty: validDifficulty,
      }));
      setFormError(null);
      setIsSubmitModalOpen(true);
    }
  }, [searchParams]);

  const showToast = (message: string) => {
    setStatusMessage(message);
    setTimeout(() => setStatusMessage(null), 4500);
  };

  const closeSubmitModal = () => {
    setIsSubmitModalOpen(false);
    setFormError(null);
    if (searchParams.toString()) {
      setSearchParams({}, { replace: true });
    }
  };

  const handleCreateSubmission = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedPr = formData.prUrl.trim();
    const trimmedRepo =
      formData.repoUrl.trim() || 'https://github.com/Pratyush-Panda-2006/CAREERFORGE';

    if (!isValidGitHubRepoUrl(trimmedRepo)) {
      setFormError('Please enter a valid GitHub Repository URL (e.g. https://github.com/owner/repo).');
      return;
    }

    if (!isValidGitHubPrUrl(trimmedPr)) {
      setFormError(
        'Please enter a valid GitHub Pull Request URL (e.g. https://github.com/owner/repo/pull/123).'
      );
      return;
    }

    const canonicalPr = canonicalizePrUrl(trimmedPr);
    if (contributions.some((c) => canonicalizePrUrl(c.prUrl) === canonicalPr)) {
      setFormError('This Pull Request URL has already been submitted to your tracker.');
      return;
    }

    addContribution({
      projectId: formData.projectId,
      projectTitle: formData.projectTitle,
      issueId: formData.issueId || `#${Math.floor(100 + Math.random() * 900)}`,
      issueTitle: formData.issueTitle || 'Contributed enhancement to showcase template',
      repoUrl: trimmedRepo,
      prUrl: trimmedPr,
      difficulty: formData.difficulty,
    });

    closeSubmitModal();
    showToast('Pull request submitted! Points will be awarded once verified.');
    setFormData({
      projectId: 'ecommerce-store',
      projectTitle: 'showcase/ecommerce-store',
      issueId: '',
      issueTitle: '',
      repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
      prUrl: '',
      difficulty: 'Beginner',
    });
  };

  const handleUpdateProfile = (e: React.FormEvent) => {
    e.preventDefault();
    updateProfile(profileForm);
    setIsEditProfileOpen(false);
    showToast('Profile updated across dashboard, leaderboard, and certificates.');
  };

  const handleStatusChange = (id: string, status: ContributionStatus) => {
    const notes =
      status === 'approved'
        ? 'Verified by automated CI and maintainer review. PR merged.'
        : status === 'rejected'
        ? 'Changes did not satisfy testing guidelines or code style requirements.'
        : status === 'under_review'
        ? 'Assigned to maintainer queue for code quality & test verification.'
        : undefined;

    updateContributionStatus(id, status, notes);
    showToast(
      status === 'approved'
        ? 'Contribution approved! Points and rankings have been updated.'
        : `Contribution status updated to ${status.replace('_', ' ')}.`
    );
  };

  const handleResetDemo = () => {
    resetContributorStore();
    showToast('Demo contributor workspace restored to default state.');
  };

  const filteredContributions = contributions.filter((c) => {
    if (activeTab === 'all') return true;
    if (activeTab === 'pending') return c.status === 'submitted' || c.status === 'under_review';
    if (activeTab === 'completed') return c.status === 'approved' || c.status === 'rejected';
    return c.status === activeTab;
  });

  const nextTier = eligibility.find((e) => !e.isEligible) || eligibility[eligibility.length - 1];
  const liveRank = computeGlobalRank(stats.totalPoints, profile.handle, leaderboardEntries);

  const pendingCount = contributions.filter(
    (c) => c.status === 'submitted' || c.status === 'under_review'
  ).length;
  const completedCount = contributions.filter(
    (c) => c.status === 'approved' || c.status === 'rejected'
  ).length;

  return (
    <div className="px-4 sm:px-6 md:px-12 pt-4 sm:pt-8 pb-16 max-w-7xl mx-auto w-full relative z-10">
      {/* Feedback Alert Toast */}
      {statusMessage && (
        <div className="fixed top-20 right-4 sm:right-8 z-[60] bg-amber-400 text-black px-4 py-3 rounded-xl font-medium text-xs sm:text-sm shadow-2xl flex items-center gap-2 animate-blur-fade-up">
          <Check size={16} />
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            aria-label="Dismiss notification"
            className="ml-2 hover:opacity-75 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Top Header & Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 sm:mb-8 animate-blur-fade-up">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono text-amber-400 mb-2 uppercase tracking-wider">
            <Trophy size={14} />
            <span>// CONTRIBUTOR PORTAL &amp; TRACKER</span>
          </div>
          <h1 className="text-2xl sm:text-4xl md:text-5xl font-bold tracking-tight text-white mb-2">
            Contributor Dashboard
          </h1>
          <p className="text-gray-400 text-xs sm:text-sm md:text-base leading-relaxed font-light">
            Track your open-source journey from submitted pull requests to verified points and industry credentials.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setIsSubmitModalOpen(true);
            }}
            className="bg-amber-400 hover:bg-amber-300 text-black px-5 py-2.5 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-lg shadow-amber-400/20 active:scale-95 cursor-pointer"
          >
            <Plus size={16} />
            <span>Submit Pull Request</span>
          </button>
          <Link
            to="/certificates"
            className="liquid-glass text-white px-4 py-2.5 rounded-full text-xs sm:text-sm font-medium flex items-center justify-center gap-2 hover:bg-white/10 transition-colors border border-white/10"
          >
            <Award size={16} className="text-purple-400" />
            <span>My Credentials</span>
          </Link>
        </div>
      </div>

      {/* Contributor Profile Banner */}
      <div
        className="liquid-glass rounded-2xl p-5 sm:p-6 mb-8 border border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-6 animate-blur-fade-up"
        style={{ animationDelay: '100ms' }}
      >
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-amber-300 to-amber-600 flex items-center justify-center text-xl sm:text-2xl font-extrabold text-black shadow-lg flex-shrink-0">
            {profile.avatar}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <h2 className="text-lg sm:text-2xl font-bold text-white">{profile.name}</h2>
              <span className="text-xs font-mono text-amber-400 bg-amber-400/10 px-2.5 py-0.5 rounded-full border border-amber-400/20">
                {profile.handle}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-gray-400 max-w-2xl font-light mb-2">
              {profile.bio}
            </p>
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-gray-500">
              <span>Joined {profile.joinedDate}</span>
              <span>•</span>
              <span className="text-emerald-400 flex items-center gap-1">
                <ShieldCheck size={12} /> Verified Profile
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start md:self-center">
          <button
            type="button"
            onClick={() => {
              setProfileForm({ name: profile.name, handle: profile.handle, bio: profile.bio });
              setIsEditProfileOpen(true);
            }}
            className="liquid-glass text-white px-4 py-2 rounded-xl text-xs font-mono hover:bg-white/10 transition-colors border border-white/15 cursor-pointer"
          >
            Edit Profile
          </button>
          <button
            type="button"
            onClick={handleResetDemo}
            title="Reset demo contributions and profile"
            className="bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white px-3 py-2 rounded-xl text-xs font-mono transition-colors border border-white/10 cursor-pointer flex items-center gap-1.5"
          >
            <RotateCcw size={12} />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* KPI Metrics Grid */}
      <div
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8 animate-blur-fade-up"
        style={{ animationDelay: '200ms' }}
      >
        <div className="liquid-glass rounded-2xl p-5 border border-white/10 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-mono text-gray-400 mb-3">
            <span>TOTAL POINTS</span>
            <Sparkles size={16} className="text-amber-400" />
          </div>
          <div className="text-3xl font-bold text-white font-mono">
            {stats.totalPoints.toLocaleString()}{' '}
            <span className="text-sm text-amber-400 font-normal">PTS</span>
          </div>
          <div className="text-[11px] font-mono text-emerald-400 mt-1">
            Awarded upon verification only
          </div>
        </div>

        <div className="liquid-glass rounded-2xl p-5 border border-white/10 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-mono text-gray-400 mb-3">
            <span>APPROVED PRS</span>
            <CheckCircle2 size={16} className="text-emerald-400" />
          </div>
          <div className="text-3xl font-bold text-white font-mono">{stats.approvedCount}</div>
          <div className="text-[11px] font-mono text-gray-400 mt-1">
            {stats.totalContributions} total submitted
          </div>
        </div>

        <div className="liquid-glass rounded-2xl p-5 border border-white/10 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-mono text-gray-400 mb-3">
            <span>GLOBAL RANK</span>
            <Trophy size={16} className="text-amber-400" />
          </div>
          <div className="text-3xl font-bold text-white font-mono">#{liveRank}</div>
          <Link
            to="/leaderboard"
            className="text-[11px] font-mono text-amber-400 hover:text-amber-300 mt-1 inline-flex items-center gap-1"
          >
            <span>View Leaderboard</span>
            <ArrowRight size={11} />
          </Link>
        </div>

        <div className="liquid-glass rounded-2xl p-5 border border-white/10 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-mono text-gray-400 mb-3">
            <span>PENDING REVIEW</span>
            <Clock size={16} className="text-cyan-400" />
          </div>
          <div className="text-3xl font-bold text-white font-mono">{stats.pendingCount}</div>
          <div className="text-[11px] font-mono text-gray-400 mt-1">
            {stats.rejectedCount} rejected • {stats.underReviewCount} in review
          </div>
        </div>
      </div>

      {/* Next Tier Progress Bar */}
      {nextTier && (
        <div
          className="liquid-glass rounded-2xl p-5 sm:p-6 mb-8 border border-amber-400/20 bg-amber-400/[0.02] flex flex-col md:flex-row md:items-center justify-between gap-4 animate-blur-fade-up"
          style={{ animationDelay: '300ms' }}
        >
          <div className="flex-1">
            <div className="flex items-center gap-2 text-xs font-mono text-amber-400 uppercase mb-1">
              <Award size={14} />
              <span>
                {nextTier.isEligible
                  ? `All Credential Tiers Unlocked: ${nextTier.title}`
                  : `Next Credential Target: ${nextTier.title}`}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-gray-300 font-light mb-3">
              Requires <strong>{nextTier.requiredApprovedPRs} approved PRs</strong> (
              {stats.approvedCount}/{nextTier.requiredApprovedPRs}) and{' '}
              <strong>{nextTier.requiredPoints} points</strong> ({stats.totalPoints}/
              {nextTier.requiredPoints}).
            </p>
            <div className="w-full bg-white/10 rounded-full h-2.5 overflow-hidden">
              <div
                className="bg-gradient-to-r from-amber-400 to-amber-500 h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, Math.max(5, nextTier.progressPercentage))}%` }}
              />
            </div>
          </div>
          <Link
            to="/certificates"
            className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition-colors whitespace-nowrap"
          >
            <span>View All Tiers</span>
            <ArrowRight size={14} />
          </Link>
        </div>
      )}

      {/* Contribution Tracking Section */}
      <div
        className="liquid-glass rounded-2xl border border-white/10 overflow-hidden mb-12 animate-blur-fade-up"
        style={{ animationDelay: '400ms' }}
      >
        <div className="p-4 sm:p-6 border-b border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-white mb-1 flex items-center gap-2">
              <GitPullRequest size={18} className="text-amber-400" />
              <span>Contribution History &amp; Pull Request Tracker</span>
            </h2>
            <p className="text-xs text-gray-400 font-light">
              Monitor pending and completed pull requests. Points are credited exclusively after maintainer verification.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'all', label: `All (${contributions.length})`, activeClass: 'bg-white text-black font-semibold' },
                { key: 'pending', label: `Pending (${pendingCount})`, activeClass: 'bg-cyan-400/20 text-cyan-200 border border-cyan-400/40 font-semibold' },
                { key: 'completed', label: `Completed (${completedCount})`, activeClass: 'bg-emerald-400/20 text-emerald-200 border border-emerald-400/40 font-semibold' },
                { key: 'submitted', label: `Submitted (${stats.submittedCount})`, activeClass: 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold' },
                { key: 'under_review', label: `In Review (${stats.underReviewCount})`, activeClass: 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-semibold' },
                { key: 'approved', label: `Approved (${stats.approvedCount})`, activeClass: 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold' },
                { key: 'rejected', label: `Rejected (${stats.rejectedCount})`, activeClass: 'bg-rose-500/20 text-rose-300 border border-rose-500/40 font-semibold' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-all cursor-pointer ${
                  activeTab === tab.key
                    ? tab.activeClass
                    : 'bg-white/5 text-gray-400 hover:text-white border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Contributions List */}
        {filteredContributions.length === 0 ? (
          <div className="p-12 text-center">
            <Filter size={32} className="text-gray-500 mx-auto mb-3" />
            <h3 className="text-base font-semibold text-white mb-1">No contributions found</h3>
            <p className="text-xs text-gray-400 max-w-sm mx-auto mb-4 font-light">
              There are no contributions in this filter category yet. Discover issues in the projects showcase to submit your first PR!
            </p>
            <button
              type="button"
              onClick={() => {
                setFormError(null);
                setIsSubmitModalOpen(true);
              }}
              className="bg-amber-400 hover:bg-amber-300 text-black px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            >
              Submit Pull Request
            </button>
          </div>
        ) : (
          <div className="divide-y divide-white/10">
            {filteredContributions.map((c) => {
              const statusConfig = {
                submitted: {
                  label: 'Submitted',
                  color: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
                  icon: Clock,
                },
                under_review: {
                  label: 'Under Review',
                  color: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30',
                  icon: RefreshCw,
                },
                approved: {
                  label: 'Approved & Merged',
                  color: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
                  icon: CheckCircle2,
                },
                rejected: {
                  label: 'Rejected',
                  color: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
                  icon: AlertCircle,
                },
              }[c.status];

              const StatusIcon = statusConfig.icon;

              return (
                <div
                  key={c.id}
                  className="p-4 sm:p-6 hover:bg-white/[0.02] transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-2 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-amber-300 bg-amber-400/10 px-2 py-0.5 rounded border border-amber-400/20">
                        {c.issueId || `#${c.prNumber}`}
                      </span>
                      <span className="text-xs font-mono text-gray-400">{c.projectTitle}</span>
                      <span className="text-xs px-2 py-0.5 rounded font-mono bg-white/5 text-gray-300 border border-white/10">
                        {c.difficulty}
                      </span>
                      <span
                        className={`text-xs px-2.5 py-0.5 rounded-full font-mono border flex items-center gap-1.5 ${statusConfig.color}`}
                      >
                        <StatusIcon size={12} />
                        <span>{statusConfig.label}</span>
                      </span>
                    </div>

                    <h3 className="text-sm sm:text-base font-semibold text-white">
                      {c.issueTitle}
                    </h3>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-gray-400">
                      <a
                        href={c.repoUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300 transition-colors"
                      >
                        <span>Repository</span>
                        <ExternalLink size={12} />
                      </a>
                      <a
                        href={c.prUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-amber-400 hover:text-amber-300 transition-colors"
                      >
                        <span>View PR #{c.prNumber || 'Link'}</span>
                        <ExternalLink size={12} />
                      </a>
                      <span>Submitted: {new Date(c.submittedAt).toLocaleDateString()}</span>
                      {c.reviewedAt && (
                        <span>Verified: {new Date(c.reviewedAt).toLocaleDateString()}</span>
                      )}
                    </div>

                    {c.reviewerNotes && (
                      <div className="text-xs text-gray-300 bg-white/5 p-2 rounded-lg border border-white/5 font-mono">
                        <strong className="text-amber-300 mr-1">// Reviewer Note:</strong>
                        {c.reviewerNotes}
                      </div>
                    )}
                  </div>

                  {/* Points & Workflow Verification Controls */}
                  <div className="flex flex-col sm:flex-row lg:flex-col items-start lg:items-end justify-between gap-3 border-t lg:border-t-0 pt-3 lg:pt-0 border-white/10">
                    <div className="text-left lg:text-right">
                      <div className="text-xs font-mono text-gray-400 uppercase">Points Earned</div>
                      <div
                        className={`text-lg sm:text-xl font-bold font-mono ${
                          c.status === 'approved' ? 'text-amber-300' : 'text-gray-500'
                        }`}
                      >
                        {c.status === 'approved' ? `+${c.points} PTS` : '0 PTS (Pending)'}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-mono text-zinc-500 mr-1 uppercase">
                        Review Workflow:
                      </span>
                      {c.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(c.id, 'approved')}
                          title="Simulate approval and award points"
                          className="px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-[11px] font-mono cursor-pointer flex items-center gap-1"
                        >
                          <Check size={12} />
                          <span>Approve &amp; Award</span>
                        </button>
                      )}
                      {c.status === 'submitted' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(c.id, 'under_review')}
                          title="Move to under review"
                          className="px-2.5 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 text-[11px] font-mono cursor-pointer"
                        >
                          Review
                        </button>
                      )}
                      {c.status !== 'rejected' && c.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(c.id, 'rejected')}
                          title="Mark as rejected"
                          className="px-2.5 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-[11px] font-mono cursor-pointer"
                        >
                          Reject
                        </button>
                      )}
                      {(c.status === 'approved' || c.status === 'rejected') && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(c.id, 'under_review')}
                          title="Reopen contribution for review"
                          className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-gray-400 text-[11px] font-mono cursor-pointer"
                        >
                          Reopen
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Submit PR Modal */}
      {isSubmitModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="submit-pr-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
        >
          <div className="liquid-glass border border-white/20 rounded-2xl p-6 sm:p-8 max-w-lg w-full bg-black/90 shadow-2xl relative animate-fade-rise">
            <button
              type="button"
              onClick={closeSubmitModal}
              aria-label="Close modal"
              className="absolute top-4 right-4 text-gray-400 hover:text-white cursor-pointer"
            >
              <X size={20} />
            </button>

            <div className="mb-5">
              <span className="text-xs font-mono text-amber-400 uppercase tracking-wider block mb-1">
                // CONTRIBUTION SUBMISSION
              </span>
              <h2 id="submit-pr-title" className="text-xl sm:text-2xl font-bold text-white">
                Submit GitHub Pull Request
              </h2>
              <p className="text-xs text-gray-400 mt-1">
                Enter your pull request URL. Points are automatically credited to your contributor profile upon verification.
              </p>
            </div>

            {formError && (
              <div
                role="alert"
                className="mb-4 p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs font-mono text-rose-300 flex items-start gap-2"
              >
                <AlertCircle size={15} className="flex-shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleCreateSubmission} className="space-y-4">
              <div>
                <label className="block text-xs font-mono text-gray-300 mb-1.5">
                  Showcase Project
                </label>
                <input
                  type="text"
                  value={formData.projectTitle}
                  onChange={(e) => setFormData({ ...formData, projectTitle: e.target.value })}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-400"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-mono text-gray-300 mb-1.5">
                  Issue Title / Feature Solved
                </label>
                <input
                  type="text"
                  value={formData.issueTitle}
                  onChange={(e) => setFormData({ ...formData, issueTitle: e.target.value })}
                  placeholder="e.g. Implement Product Quick View Modal Dialog"
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-400"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-mono text-gray-300 mb-1.5">
                    Issue ID (Optional)
                  </label>
                  <input
                    type="text"
                    value={formData.issueId}
                    onChange={(e) => setFormData({ ...formData, issueId: e.target.value })}
                    placeholder="#102"
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-mono text-gray-300 mb-1.5">
                    Difficulty Level
                  </label>
                  <select
                    value={formData.difficulty}
                    onChange={(e) =>
                      setFormData({ ...formData, difficulty: e.target.value as DifficultyLevel })
                    }
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-400"
                  >
                    <option value="Beginner" className="bg-black text-white">
                      Beginner (100 PTS)
                    </option>
                    <option value="Intermediate" className="bg-black text-white">
                      Intermediate (250 PTS)
                    </option>
                    <option value="Advanced" className="bg-black text-white">
                      Advanced (500 PTS)
                    </option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-mono text-gray-300 mb-1.5">
                  GitHub Repository URL
                </label>
                <input
                  type="url"
                  value={formData.repoUrl}
                  onChange={(e) => setFormData({ ...formData, repoUrl: e.target.value })}
                  placeholder="https://github.com/Pratyush-Panda-2006/CAREERFORGE"
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-400 font-mono"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-mono text-gray-300 mb-1.5">
                  GitHub Pull Request URL
                </label>
                <input
                  type="url"
                  value={formData.prUrl}
                  onChange={(e) => setFormData({ ...formData, prUrl: e.target.value })}
                  placeholder="https://github.com/Pratyush-Panda-2006/CAREERFORGE/pull/..."
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-400 font-mono"
                  required
                />
              </div>

              <div className="p-3 rounded-xl bg-amber-400/5 border border-amber-400/20 text-[11px] font-mono text-amber-300">
                Notice: Points are strictly awarded following maintainer code review and verification.
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={closeSubmitModal}
                  className="px-4 py-2 rounded-xl text-xs font-mono text-gray-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="bg-amber-400 hover:bg-amber-300 text-black px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer shadow-lg active:scale-95 transition-all"
                >
                  Submit for Verification
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Profile Modal */}
      {isEditProfileOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-profile-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
        >
          <div className="liquid-glass border border-white/20 rounded-2xl p-6 sm:p-8 max-w-md w-full bg-black/90 shadow-2xl relative animate-fade-rise">
            <button
              type="button"
              onClick={() => setIsEditProfileOpen(false)}
              aria-label="Close modal"
              className="absolute top-4 right-4 text-gray-400 hover:text-white cursor-pointer"
            >
              <X size={20} />
            </button>

            <div className="mb-5">
              <span className="text-xs font-mono text-amber-400 uppercase tracking-wider block mb-1">
                // CONTRIBUTOR SETTINGS
              </span>
              <h2 id="edit-profile-title" className="text-xl font-bold text-white">
                Edit Profile
              </h2>
            </div>

            <form onSubmit={handleUpdateProfile} className="space-y-4">
              <div>
                <label className="block text-xs font-mono text-gray-300 mb-1.5">
                  Full Name (on Certificates)
                </label>
                <input
                  type="text"
                  value={profileForm.name}
                  onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-400"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-mono text-gray-300 mb-1.5">
                  GitHub Handle
                </label>
                <input
                  type="text"
                  value={profileForm.handle}
                  onChange={(e) => setProfileForm({ ...profileForm, handle: e.target.value })}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-400 font-mono"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-mono text-gray-300 mb-1.5">
                  Bio / Focus
                </label>
                <textarea
                  value={profileForm.bio}
                  onChange={(e) => setProfileForm({ ...profileForm, bio: e.target.value })}
                  rows={3}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsEditProfileOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-mono text-gray-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="bg-amber-400 hover:bg-amber-300 text-black px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer shadow-lg active:scale-95 transition-all"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
