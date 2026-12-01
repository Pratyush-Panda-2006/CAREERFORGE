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
  POINTS_PER_SYNCED_PR,
} from '../lib/contributorStore';
import type {
  Contribution,
  ContributionStatus,
  DifficultyLevel,
} from '../types/contributor';

export default function Dashboard() {
  const [searchParams] = useSearchParams();
  const [profile, setProfile] = useState(getProfile());
  const [contributions, setContributions] = useState<Contribution[]>(getContributions());
  const [stats, setStats] = useState(calculateStats());
  const [eligibility, setEligibility] = useState(getEligibility());

  const [activeTab, setActiveTab] = useState<'all' | ContributionStatus>('all');
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [leaderboardEntries, setLeaderboardEntries] = useState<Array<{ handle: string; points: number }> | undefined>(
    undefined
  );

  // Form State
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

  // Listen to store updates
  useEffect(() => {
    const handleStoreChange = () => {
      setProfile(getProfile());
      setContributions(getContributions());
      setStats(calculateStats());
      setEligibility(getEligibility());
    };

    window.addEventListener('cf_contributor_store_change', handleStoreChange);
    return () => window.removeEventListener('cf_contributor_store_change', handleStoreChange);
  }, []);

  // Fetch synced leaderboard data so Dashboard rank matches Leaderboard page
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

  // Close modals on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSubmitModalOpen(false);
        setIsEditProfileOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Pre-fill if navigated from Projects page
  useEffect(() => {
    const project = searchParams.get('project');
    const issueTitle = searchParams.get('issueTitle');
    if (project || issueTitle) {
      setFormData((prev) => ({
        ...prev,
        projectId: project || prev.projectId,
        projectTitle: searchParams.get('projectTitle') || prev.projectTitle,
        issueId: searchParams.get('issueId') || prev.issueId,
        issueTitle: issueTitle || prev.issueTitle,
        difficulty: (searchParams.get('difficulty') as DifficultyLevel) || prev.difficulty,
      }));
      setIsSubmitModalOpen(true);
    }
  }, [searchParams]);

  const handleCreateSubmission = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedPr = formData.prUrl.trim();
    const trimmedRepo = formData.repoUrl.trim() || 'https://github.com/Pratyush-Panda-2006/CAREERFORGE';

    if (!isValidGitHubRepoUrl(trimmedRepo)) {
      setStatusMessage('Please enter a valid GitHub Repository URL (e.g. https://github.com/owner/repo).');
      setTimeout(() => setStatusMessage(null), 5000);
      return;
    }

    if (!isValidGitHubPrUrl(trimmedPr)) {
      setStatusMessage('Please enter a valid GitHub Pull Request URL (e.g. https://github.com/owner/repo/pull/123).');
      setTimeout(() => setStatusMessage(null), 5000);
      return;
    }

    const normalizedPr = trimmedPr.replace(/\/+$/, '').toLowerCase();
    if (contributions.some((c) => c.prUrl.replace(/\/+$/, '').toLowerCase() === normalizedPr)) {
      setStatusMessage('This Pull Request URL has already been submitted to your tracker.');
      setTimeout(() => setStatusMessage(null), 5000);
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

    setIsSubmitModalOpen(false);
    setStatusMessage('Pull request submitted successfully! It is now queued for verification.');
    setFormData({
      projectId: 'ecommerce-store',
      projectTitle: 'showcase/ecommerce-store',
      issueId: '',
      issueTitle: '',
      repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
      prUrl: '',
      difficulty: 'Beginner',
    });

    setTimeout(() => setStatusMessage(null), 5000);
  };

  const handleUpdateProfile = (e: React.FormEvent) => {
    e.preventDefault();
    updateProfile(profileForm);
    setIsEditProfileOpen(false);
    setStatusMessage('Profile updated successfully.');
    setTimeout(() => setStatusMessage(null), 3000);
  };

  const handleStatusChange = (id: string, status: ContributionStatus) => {
    const notes =
      status === 'approved'
        ? 'Verified by automated CI and maintainer review. PR merged.'
        : status === 'rejected'
        ? 'Changes did not satisfy testing guidelines or code style requirements.'
        : undefined;

    updateContributionStatus(id, status, notes);
    setStatusMessage(
      status === 'approved'
        ? 'Contribution approved! Points and rankings have been updated.'
        : `Contribution status updated to ${status}.`
    );
    setTimeout(() => setStatusMessage(null), 4000);
  };

  const filteredContributions = contributions.filter((c) => {
    if (activeTab === 'all') return true;
    return c.status === activeTab;
  });

  const nextTier = eligibility.find((e) => !e.isEligible) || eligibility[eligibility.length - 1];
  const liveRank = computeGlobalRank(stats.totalPoints, profile.handle, leaderboardEntries);

  return (
    <div className="px-4 sm:px-6 md:px-12 pt-4 sm:pt-8 pb-16 max-w-7xl mx-auto w-full relative z-10">
      {/* Feedback Alert Toast */}
      {statusMessage && (
        <div className="fixed top-20 right-4 sm:right-8 z-50 bg-amber-400 text-black px-4 py-3 rounded-xl font-medium text-xs sm:text-sm shadow-2xl flex items-center gap-2 animate-blur-fade-up">
          <Check size={16} />
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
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

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setIsSubmitModalOpen(true)}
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
      <div className="liquid-glass rounded-2xl p-5 sm:p-6 mb-8 border border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-6 animate-blur-fade-up" style={{ animationDelay: '100ms' }}>
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-amber-400/20 to-amber-600/30 border border-amber-400/40 flex items-center justify-center text-xl sm:text-2xl font-bold font-mono text-amber-300 shadow-xl flex-shrink-0">
            {profile.avatar}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <h2 className="text-lg sm:text-2xl font-bold text-white">{profile.name}</h2>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-amber-400/10 text-amber-300 border border-amber-400/20">
                RANK #{liveRank}
              </span>
            </div>
            <p className="text-xs sm:text-sm font-mono text-gray-400 mb-2">{profile.handle} • Member since {profile.joinedDate}</p>
            <p className="text-xs text-gray-300 font-light max-w-xl line-clamp-2">{profile.bio}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start md:self-center">
          <button
            type="button"
            onClick={() => {
              setProfileForm({ name: profile.name, handle: profile.handle, bio: profile.bio });
              setIsEditProfileOpen(true);
            }}
            className="text-xs font-mono text-zinc-400 hover:text-white px-3 py-1.5 rounded-lg border border-white/10 hover:border-white/20 transition-colors"
          >
            Edit Profile
          </button>
        </div>
      </div>

      {/* 4 Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6 mb-8 animate-blur-fade-up" style={{ animationDelay: '200ms' }}>
        {/* Total Points */}
        <div className="liquid-glass rounded-2xl p-4 sm:p-5 border border-amber-400/30 shadow-lg shadow-amber-500/5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-mono text-amber-400 uppercase tracking-wider">Total Points</span>
            <Sparkles size={16} className="text-amber-400" />
          </div>
          <div className="text-2xl sm:text-4xl font-extrabold text-white mb-1">
            {stats.totalPoints}
          </div>
          <div className="text-[11px] text-gray-400 font-light">
            Awarded on approval only
          </div>
        </div>

        {/* Approved PRs */}
        <div className="liquid-glass rounded-2xl p-4 sm:p-5 border border-emerald-500/30">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-mono text-emerald-400 uppercase tracking-wider">Verified PRs</span>
            <CheckCircle2 size={16} className="text-emerald-400" />
          </div>
          <div className="text-2xl sm:text-4xl font-extrabold text-white mb-1">
            {stats.approvedCount}
          </div>
          <div className="text-[11px] text-gray-400 font-light">
            Merged into upstream
          </div>
        </div>

        {/* Pending / Under Review */}
        <div className="liquid-glass rounded-2xl p-4 sm:p-5 border border-cyan-500/30">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-mono text-cyan-400 uppercase tracking-wider">In Review</span>
            <Clock size={16} className="text-cyan-400" />
          </div>
          <div className="text-2xl sm:text-4xl font-extrabold text-white mb-1">
            {stats.pendingCount}
          </div>
          <div className="text-[11px] text-gray-400 font-light">
            Queued for maintainer review
          </div>
        </div>

        {/* Global Rank */}
        <div className="liquid-glass rounded-2xl p-4 sm:p-5 border border-purple-500/30">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-mono text-purple-400 uppercase tracking-wider">Global Rank</span>
            <Trophy size={16} className="text-purple-400" />
          </div>
          <div className="text-2xl sm:text-4xl font-extrabold text-white mb-1">
            #{liveRank}
          </div>
          <div className="text-[11px] text-gray-400 font-light">
            Among active contributors
          </div>
        </div>
      </div>

      {/* Progress to Next Certificate Banner */}
      {nextTier && (
        <div className="liquid-glass rounded-2xl p-5 sm:p-6 mb-8 border border-white/10 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 animate-blur-fade-up" style={{ animationDelay: '300ms' }}>
          <div className="flex-1">
            <div className="flex items-center gap-2 text-xs font-mono text-amber-400 uppercase tracking-wider mb-1.5">
              <ShieldCheck size={14} />
              <span>Next Credential Target: {nextTier.title}</span>
            </div>
            <p className="text-xs sm:text-sm text-gray-300 font-light mb-3">
              Requires <strong>{nextTier.requiredApprovedPRs} approved PRs</strong> ({stats.approvedCount}/{nextTier.requiredApprovedPRs}) and <strong>{nextTier.requiredPoints} points</strong> ({stats.totalPoints}/{nextTier.requiredPoints}).
            </p>
            {/* Progress Bar */}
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
      <div className="liquid-glass rounded-2xl border border-white/10 overflow-hidden mb-12 animate-blur-fade-up" style={{ animationDelay: '400ms' }}>
        {/* Table / List Header with Filter Tabs */}
        <div className="p-4 sm:p-6 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-white mb-1 flex items-center gap-2">
              <GitPullRequest size={18} className="text-amber-400" />
              <span>Contribution History &amp; Pull Request Tracker</span>
            </h2>
            <p className="text-xs text-gray-400 font-light">
              Submit, monitor, and inspect automated verification on all repository contributions.
            </p>
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-all cursor-pointer ${
                activeTab === 'all'
                  ? 'bg-white text-black font-semibold'
                  : 'bg-white/5 text-gray-400 hover:text-white'
              }`}
            >
              All ({contributions.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('approved')}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-all cursor-pointer ${
                activeTab === 'approved'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold'
                  : 'bg-white/5 text-gray-400 hover:text-white'
              }`}
            >
              Approved ({contributions.filter((c) => c.status === 'approved').length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('under_review')}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-all cursor-pointer ${
                activeTab === 'under_review'
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-semibold'
                  : 'bg-white/5 text-gray-400 hover:text-white'
              }`}
            >
              In Review ({contributions.filter((c) => c.status === 'under_review').length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('submitted')}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-all cursor-pointer ${
                activeTab === 'submitted'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold'
                  : 'bg-white/5 text-gray-400 hover:text-white'
              }`}
            >
              Submitted ({contributions.filter((c) => c.status === 'submitted').length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('rejected')}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-all cursor-pointer ${
                activeTab === 'rejected'
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 font-semibold'
                  : 'bg-white/5 text-gray-400 hover:text-white'
              }`}
            >
              Rejected ({contributions.filter((c) => c.status === 'rejected').length})
            </button>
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
              onClick={() => setIsSubmitModalOpen(true)}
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

                  {/* Points & Workflow Simulation Controls */}
                  <div className="flex flex-col sm:flex-row lg:flex-col items-start lg:items-end justify-between gap-3 border-t lg:border-t-0 pt-3 lg:pt-0 border-white/10">
                    <div className="text-right">
                      <div className="text-xs font-mono text-gray-400 uppercase">Points Earned</div>
                      <div
                        className={`text-lg sm:text-xl font-bold font-mono ${
                          c.status === 'approved' ? 'text-amber-300' : 'text-gray-500'
                        }`}
                      >
                        {c.status === 'approved' ? `+${c.points} PTS` : '0 PTS (Pending)'}
                      </div>
                    </div>

                    {/* Simulation Controls for testing review workflows */}
                    <div className="flex items-center gap-1.5">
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
                      {c.status === 'approved' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(c.id, 'under_review')}
                          title="Revert status to under review"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="liquid-glass border border-white/20 rounded-2xl p-6 sm:p-8 max-w-lg w-full bg-black/90 shadow-2xl relative animate-fade-rise">
            <button
              type="button"
              onClick={() => setIsSubmitModalOpen(false)}
              aria-label="Close modal"
              className="absolute top-4 right-4 text-gray-400 hover:text-white cursor-pointer"
            >
              <X size={20} />
            </button>

            <div className="mb-5">
              <span className="text-xs font-mono text-amber-400 uppercase tracking-wider block mb-1">
                // CONTRIBUTION SUBMISSION
              </span>
              <h2 className="text-xl sm:text-2xl font-bold text-white">
                Submit GitHub Pull Request
              </h2>
              <p className="text-xs text-gray-400 mt-1">
                Enter your pull request URL. Points will be automatically credited to your contributor profile upon verification.
              </p>
            </div>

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

              <div className="grid grid-cols-2 gap-3">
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
                    onChange={(e) => setFormData({ ...formData, difficulty: e.target.value as DifficultyLevel })}
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-400"
                  >
                    <option value="Beginner" className="bg-black text-white">Beginner (100 PTS)</option>
                    <option value="Intermediate" className="bg-black text-white">Intermediate (250 PTS)</option>
                    <option value="Advanced" className="bg-black text-white">Advanced (500 PTS)</option>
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
                  onClick={() => setIsSubmitModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-mono text-gray-400 hover:text-white"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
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
              <h2 className="text-xl font-bold text-white">Edit Profile</h2>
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
                  className="px-4 py-2 rounded-xl text-xs font-mono text-gray-400 hover:text-white"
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
