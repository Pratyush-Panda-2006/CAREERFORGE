import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Search, Crown, Trophy, GitPullRequest, Sparkles, ArrowRight } from 'lucide-react';
import {
  getProfile,
  calculateStats,
  FALLBACK_LEADERBOARD_ENTRIES,
  POINTS_PER_SYNCED_PR,
} from '../lib/contributorStore';

interface Contributor {
  rank: number;
  name: string;
  handle: string;
  avatar: string;
  mergedPRs: number;
  points: number;
  tier: 'Grandmaster' | 'Elite Contributor' | 'Verified Contributor' | 'Rising Star';
  isCurrentUser?: boolean;
}

function computeTier(points: number): Contributor['tier'] {
  if (points >= 10000) return 'Grandmaster';
  if (points >= 2500) return 'Elite Contributor';
  if (points >= 500) return 'Verified Contributor';
  return 'Rising Star';
}

const fallbackContributors: Contributor[] = FALLBACK_LEADERBOARD_ENTRIES.map((c) => {
  const points = c.mergedPRs * POINTS_PER_SYNCED_PR;
  return {
    ...c,
    points,
    tier: computeTier(points),
  };
});

export default function Leaderboard() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTier, setSelectedTier] = useState<string>('all');
  const [contributors, setContributors] = useState<Contributor[]>(fallbackContributors);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const [currentUserProfile, setCurrentUserProfile] = useState(getProfile());
  const [currentUserStats, setCurrentUserStats] = useState(calculateStats());

  useEffect(() => {
    const handleStoreChange = () => {
      setCurrentUserProfile(getProfile());
      setCurrentUserStats(calculateStats());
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
          const parsed: Contributor[] = data.contributors.map(
            (item: { rank?: number; username: string; merged_prs?: number }) => {
              const prs = item.merged_prs || 0;
              const points = prs * POINTS_PER_SYNCED_PR;
              return {
                rank: 0,
                name: item.username,
                handle: `@${item.username}`,
                avatar: item.username ? item.username.substring(0, 2).toUpperCase() : 'OS',
                mergedPRs: prs,
                points,
                tier: computeTier(points),
              };
            }
          );
          setContributors(parsed);
          if (data.last_updated) setLastUpdated(data.last_updated);
        }
      })
      .catch(() => {
        // Fallback data remains active on fetch error
      });
  }, []);

  // Merge the current user into contributors list based on verified contributions
  const mergedList: Contributor[] = [...contributors];
  const userIndex = mergedList.findIndex(
    (c) => c.handle.toLowerCase() === currentUserProfile.handle.toLowerCase()
  );

  const userPoints = currentUserStats.totalPoints;
  const userPRs = currentUserStats.approvedCount;

  if (userIndex !== -1) {
    const updatedPoints = Math.max(mergedList[userIndex].points, userPoints);
    mergedList[userIndex] = {
      ...mergedList[userIndex],
      points: updatedPoints,
      mergedPRs: Math.max(mergedList[userIndex].mergedPRs, userPRs),
      tier: computeTier(updatedPoints),
      isCurrentUser: true,
    };
  } else if (userPRs > 0 || userPoints > 0) {
    mergedList.push({
      rank: 0,
      name: currentUserProfile.name,
      handle: currentUserProfile.handle,
      avatar: currentUserProfile.avatar,
      mergedPRs: userPRs,
      points: userPoints,
      tier: computeTier(userPoints),
      isCurrentUser: true,
    });
  }

  const sortedData = mergedList
    .sort((a, b) => b.points - a.points || b.mergedPRs - a.mergedPRs)
    .map((item, idx) => ({ ...item, rank: idx + 1 }));

  const currentUserRankEntry = sortedData.find((c) => c.isCurrentUser);

  const filteredContributors = sortedData.filter((c) => {
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !query ||
      c.name.toLowerCase().includes(query) ||
      c.handle.toLowerCase().includes(query) ||
      c.tier.toLowerCase().includes(query);

    const matchesTier =
      selectedTier === 'all' ||
      (selectedTier === 'Grandmaster' && c.tier === 'Grandmaster') ||
      (selectedTier === 'Elite Contributor' && c.tier === 'Elite Contributor') ||
      (selectedTier === 'Verified Contributor' && c.tier === 'Verified Contributor') ||
      (selectedTier === 'Rising Star' && c.tier === 'Rising Star');

    return matchesSearch && matchesTier;
  });

  const top3 = sortedData.slice(0, 3);
  const rank1 = top3[0];
  const rank2 = top3[1];
  const rank3 = top3[2];

  const getTierBadgeStyle = (tier: Contributor['tier']) => {
    switch (tier) {
      case 'Grandmaster':
        return 'bg-amber-400/20 text-amber-300 border-amber-400/40';
      case 'Elite Contributor':
        return 'bg-purple-500/20 text-purple-300 border-purple-500/40';
      case 'Verified Contributor':
        return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
      default:
        return 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40';
    }
  };

  return (
    <div className="px-4 sm:px-6 md:px-12 pt-4 sm:pt-8 pb-16 max-w-7xl mx-auto w-full relative z-10">
      {/* Page Header */}
      <div
        className="text-center max-w-3xl mx-auto mb-8 sm:mb-10 animate-blur-fade-up"
        style={{ animationDelay: '100ms' }}
      >
        <div className="flex items-center justify-center gap-2 text-xs font-mono text-amber-400 mb-2 uppercase tracking-wider">
          <Trophy size={14} />
          <span>// HALL OF FAME &amp; VERIFIED POINTS</span>
        </div>
        <h1 className="text-2xl sm:text-4xl md:text-5xl font-bold tracking-tight text-white mb-3 break-words">
          Global Contributor Leaderboard
        </h1>
        <p className="text-gray-400 text-xs sm:text-sm md:text-base leading-relaxed font-light px-2 sm:px-0">
          Rankings are calculated from verified pull requests and difficulty-weighted points (
          <span className="text-emerald-300 font-mono">Beginner 100</span> •{' '}
          <span className="text-cyan-300 font-mono">Intermediate 250</span> •{' '}
          <span className="text-purple-300 font-mono">Advanced 500</span>).
          {lastUpdated && (
            <span className="block mt-1 text-xs font-mono text-amber-400/80">
              Last Synced: {new Date(lastUpdated).toLocaleString()}
            </span>
          )}
        </p>
      </div>

      {/* Personal Rank Banner */}
      <div className="liquid-glass rounded-2xl p-4 sm:p-5 mb-8 border border-amber-400/30 bg-amber-400/[0.04] flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-blur-fade-up">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-amber-400/20 border border-amber-400/40 flex items-center justify-center font-bold font-mono text-amber-300 text-sm flex-shrink-0">
            {currentUserProfile.avatar}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-white">{currentUserProfile.name}</span>
              <span className="text-xs font-mono text-gray-400">{currentUserProfile.handle}</span>
              <span className="text-[11px] font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-full">
                {currentUserRankEntry
                  ? `Rank #${currentUserRankEntry.rank}`
                  : 'Submit & verify a PR to rank'}
              </span>
            </div>
            <div className="text-xs font-mono text-gray-400 mt-0.5">
              Verified Score:{' '}
              <strong className="text-amber-300">{currentUserStats.totalPoints} PTS</strong> •
              Approved PRs:{' '}
              <strong className="text-white">{currentUserStats.approvedCount}</strong>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <Link
            to="/dashboard"
            className="bg-amber-400 hover:bg-amber-300 text-black px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all shadow-md active:scale-95 whitespace-nowrap"
          >
            <span>Track My PRs</span>
            <ArrowRight size={13} />
          </Link>
          <Link
            to="/certificates"
            className="liquid-glass text-white hover:bg-white/10 px-4 py-2 rounded-xl text-xs font-medium border border-white/15 whitespace-nowrap"
          >
            Certificates
          </Link>
        </div>
      </div>

      {/* Podium Section for Top 3 */}
      <div
        className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6 mb-10 sm:mb-12 items-end max-w-4xl mx-auto animate-blur-fade-up"
        style={{ animationDelay: '200ms' }}
      >
        {/* Rank 2 (Silver) */}
        {rank2 && (
          <div className="liquid-glass rounded-2xl p-5 sm:p-6 text-center border border-gray-400/30 relative flex flex-col items-center order-2 sm:order-1">
            <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-gray-400/20 text-gray-200 border border-gray-400/40 mb-3 sm:mb-4">
              RANK #2
            </span>
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-gradient-to-br from-gray-300 to-gray-600 flex items-center justify-center text-lg sm:text-xl font-bold text-black mb-3 shadow-lg">
              {rank2.avatar}
            </div>
            <h3 className="text-base sm:text-lg font-bold text-white mb-0.5 truncate max-w-[200px]">
              {rank2.name}
            </h3>
            <p className="text-xs font-mono text-gray-400 mb-2 truncate max-w-[200px]">
              {rank2.handle}
            </p>
            <div className="text-sm font-mono font-bold text-amber-300 mb-1 flex items-center gap-1">
              <Sparkles size={13} />
              <span>{rank2.points.toLocaleString()} PTS</span>
            </div>
            <div className="text-xs font-mono text-gray-300 font-medium flex items-center gap-1.5">
              <GitPullRequest size={13} className="text-emerald-400" />
              <span>{rank2.mergedPRs} Verified PRs</span>
            </div>
          </div>
        )}

        {/* Rank 1 (Gold) */}
        {rank1 && (
          <div className="liquid-glass rounded-2xl p-6 sm:p-7 text-center border border-amber-400/50 relative flex flex-col items-center order-1 sm:order-2 transform sm:-translate-y-4 shadow-2xl shadow-amber-500/10">
            <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/50 mb-3 sm:mb-4 flex items-center gap-1">
              <Crown size={14} className="text-amber-400" />
              RANK #1
            </span>
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-gradient-to-br from-amber-300 to-amber-600 flex items-center justify-center text-xl sm:text-2xl font-extrabold text-black mb-3 shadow-xl ring-4 ring-amber-400/30">
              {rank1.avatar}
            </div>
            <h3 className="text-lg sm:text-xl font-bold text-amber-300 mb-0.5 truncate max-w-[220px]">
              {rank1.name}
            </h3>
            <p className="text-xs font-mono text-amber-400/80 mb-2 truncate max-w-[220px]">
              {rank1.handle}
            </p>
            <div className="text-base font-mono font-extrabold text-amber-300 mb-1 flex items-center gap-1">
              <Sparkles size={14} />
              <span>{rank1.points.toLocaleString()} PTS</span>
            </div>
            <div className="text-xs sm:text-sm font-mono text-amber-200 font-semibold flex items-center gap-1.5">
              <GitPullRequest size={14} className="text-emerald-400" />
              <span>{rank1.mergedPRs} Verified PRs</span>
            </div>
          </div>
        )}

        {/* Rank 3 (Bronze) */}
        {rank3 && (
          <div className="liquid-glass rounded-2xl p-5 sm:p-6 text-center border border-amber-700/30 relative flex flex-col items-center order-3">
            <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-amber-800/30 text-amber-400 border border-amber-700/40 mb-3 sm:mb-4">
              RANK #3
            </span>
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-gradient-to-br from-amber-600 to-amber-900 flex items-center justify-center text-lg sm:text-xl font-bold text-white mb-3 shadow-lg">
              {rank3.avatar}
            </div>
            <h3 className="text-base sm:text-lg font-bold text-white mb-0.5 truncate max-w-[200px]">
              {rank3.name}
            </h3>
            <p className="text-xs font-mono text-gray-400 mb-2 truncate max-w-[200px]">
              {rank3.handle}
            </p>
            <div className="text-sm font-mono font-bold text-amber-300 mb-1 flex items-center gap-1">
              <Sparkles size={13} />
              <span>{rank3.points.toLocaleString()} PTS</span>
            </div>
            <div className="text-xs font-mono text-gray-300 font-medium flex items-center gap-1.5">
              <GitPullRequest size={13} className="text-emerald-400" />
              <span>{rank3.mergedPRs} Verified PRs</span>
            </div>
          </div>
        )}
      </div>

      {/* Filter & Search Bar */}
      <div
        className="flex flex-col md:flex-row gap-3 justify-between items-stretch md:items-center mb-6 animate-blur-fade-up"
        style={{ animationDelay: '300ms' }}
      >
        <div className="relative flex-1 max-w-full md:max-w-md">
          <Search size={18} className="absolute left-3.5 top-3 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search contributor by name, handle, or tier..."
            className="w-full bg-white/5 border border-white/10 rounded-xl py-2.5 pl-10 pr-4 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-white/30 backdrop-blur-md transition-colors min-h-[42px]"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
          {['all', 'Grandmaster', 'Elite Contributor', 'Verified Contributor', 'Rising Star'].map(
            (tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => setSelectedTier(tier)}
                className={`px-3 py-1.5 rounded-xl text-xs font-mono whitespace-nowrap transition-all cursor-pointer ${
                  selectedTier === tier
                    ? 'bg-white text-black font-semibold'
                    : 'bg-white/5 text-gray-400 hover:text-white border border-white/10'
                }`}
              >
                {tier === 'all' ? 'All Tiers' : tier}
              </button>
            )
          )}
        </div>
      </div>

      {/* Leaderboard Table Container */}
      <div
        className="liquid-glass rounded-2xl border border-white/10 overflow-hidden mb-12 animate-blur-fade-up"
        style={{ animationDelay: '400ms' }}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[460px]">
            <thead>
              <tr className="border-b border-white/10 bg-white/5 text-[11px] sm:text-xs font-mono text-gray-400 uppercase tracking-wider">
                <th className="py-3 sm:py-4 px-3 sm:px-6">Rank</th>
                <th className="py-3 sm:py-4 px-3 sm:px-6">Contributor</th>
                <th className="py-3 sm:py-4 px-3 sm:px-6 hidden md:table-cell">Tier</th>
                <th className="py-3 sm:py-4 px-3 sm:px-6">Verified Points</th>
                <th className="py-3 sm:py-4 px-3 sm:px-6 text-right sm:text-left">Merged PRs</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 text-xs sm:text-sm">
              {filteredContributors.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 px-6 text-center text-gray-400 font-mono text-xs">
                    No contributors matched your search or tier filter.
                  </td>
                </tr>
              ) : (
                filteredContributors.map((c) => {
                  const rankNumber = c.rank;
                  return (
                    <tr
                      key={c.handle}
                      className={`hover:bg-white/5 transition-colors group ${
                        c.isCurrentUser ? 'bg-amber-400/[0.06]' : ''
                      }`}
                    >
                      <td className="py-3 sm:py-4 px-3 sm:px-6 font-mono font-bold whitespace-nowrap">
                        {rankNumber === 1 && <span className="text-amber-400">#1</span>}
                        {rankNumber === 2 && <span className="text-gray-300">#2</span>}
                        {rankNumber === 3 && <span className="text-amber-600">#3</span>}
                        {rankNumber > 3 && <span className="text-gray-500">#{rankNumber}</span>}
                      </td>
                      <td className="py-3 sm:py-4 px-3 sm:px-6">
                        <div className="flex items-center gap-2 sm:gap-3">
                          <div
                            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-xs font-bold font-mono border flex-shrink-0 ${
                              rankNumber === 1
                                ? 'bg-amber-500/20 text-amber-300 border-amber-400'
                                : c.isCurrentUser
                                ? 'bg-amber-400/20 text-amber-300 border-amber-400'
                                : 'bg-white/10 text-white border-white/20'
                            }`}
                          >
                            {c.avatar}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-white group-hover:text-amber-300 transition-colors flex items-center gap-2 truncate max-w-[160px] xs:max-w-[200px] sm:max-w-none">
                              <span className="truncate">{c.name}</span>
                              {c.isCurrentUser && (
                                <span className="text-[10px] font-mono bg-amber-400 text-black px-1.5 py-0.5 rounded font-bold flex-shrink-0">
                                  YOU
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] sm:text-xs font-mono text-gray-400 truncate max-w-[160px] xs:max-w-[200px] sm:max-w-none">
                              {c.handle}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 sm:py-4 px-3 sm:px-6 hidden md:table-cell">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold border whitespace-nowrap ${getTierBadgeStyle(
                            c.tier
                          )}`}
                        >
                          {c.tier}
                        </span>
                      </td>
                      <td className="py-3 sm:py-4 px-3 sm:px-6 font-mono text-amber-300 font-bold whitespace-nowrap">
                        {c.points.toLocaleString()} PTS
                      </td>
                      <td className="py-3 sm:py-4 px-3 sm:px-6 font-mono text-gray-300 whitespace-nowrap text-right sm:text-left">
                        <div className="inline-flex items-center gap-1.5 font-bold">
                          <GitPullRequest size={14} className="text-emerald-400" />
                          <span>{c.mergedPRs}</span>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
