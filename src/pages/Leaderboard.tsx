import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Search, Crown, Trophy, GitPullRequest, Sparkles, ArrowRight } from 'lucide-react';
import { getProfile, calculateStats } from '../lib/contributorStore';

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

const fallbackContributors: Contributor[] = [
  { rank: 1, name: 'AdityaNarayanPadhi', handle: '@AdityaNarayanPadhi', avatar: 'AN', mergedPRs: 475, points: 102125, tier: 'Grandmaster' },
  { rank: 2, name: 'souravranjanmirdha-sudo', handle: '@souravranjanmirdha-sudo', avatar: 'SR', mergedPRs: 359, points: 77185, tier: 'Grandmaster' },
  { rank: 3, name: 'Harshit214713', handle: '@Harshit214713', avatar: 'HB', mergedPRs: 137, points: 29455, tier: 'Grandmaster' },
  { rank: 4, name: 'divyanshAgarwal123', handle: '@divyanshAgarwal123', avatar: 'DA', mergedPRs: 106, points: 22790, tier: 'Grandmaster' },
  { rank: 5, name: 'Sarbajit-Sengupta', handle: '@Sarbajit-Sengupta', avatar: 'SS', mergedPRs: 25, points: 5375, tier: 'Elite Contributor' },
  { rank: 6, name: 'Anshuu2004', handle: '@Anshuu2004', avatar: 'AC', mergedPRs: 8, points: 1720, tier: 'Verified Contributor' },
  { rank: 7, name: 'kunal-yelgate', handle: '@kunal-yelgate', avatar: 'KY', mergedPRs: 5, points: 1075, tier: 'Verified Contributor' },
  { rank: 8, name: 'SwatiManjari', handle: '@SwatiManjari', avatar: 'SM', mergedPRs: 5, points: 1075, tier: 'Verified Contributor' },
  { rank: 9, name: 'shahkhushi0307', handle: '@shahkhushi0307', avatar: 'SK', mergedPRs: 2, points: 430, tier: 'Rising Star' },
  { rank: 10, name: 'Trunal2005', handle: '@Trunal2005', avatar: 'T2', mergedPRs: 2, points: 430, tier: 'Rising Star' },
  { rank: 11, name: 'Aaqibhafeezkhan', handle: '@Aaqibhafeezkhan', avatar: 'AK', mergedPRs: 2, points: 430, tier: 'Rising Star' },
  { rank: 12, name: 'riteshbonthalakoti', handle: '@riteshbonthalakoti', avatar: 'RB', mergedPRs: 1, points: 215, tier: 'Rising Star' },
  { rank: 13, name: 'sumittiwari1302', handle: '@sumittiwari1302', avatar: 'ST', mergedPRs: 1, points: 215, tier: 'Rising Star' },
  { rank: 14, name: 'yash-sharmaji', handle: '@yash-sharmaji', avatar: 'YS', mergedPRs: 1, points: 215, tier: 'Rising Star' },
  { rank: 15, name: 'chanchall26', handle: '@chanchall26', avatar: 'C2', mergedPRs: 1, points: 215, tier: 'Rising Star' },
];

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
              const points = prs * 215;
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

  // Merge the current user into contributors list if not present
  const mergedList: Contributor[] = [...contributors];
  const userIndex = mergedList.findIndex(
    (c) => c.handle.toLowerCase() === currentUserProfile.handle.toLowerCase()
  );

  const userPoints = currentUserStats.totalPoints;
  const userPRs = currentUserStats.approvedCount;

  if (userIndex !== -1) {
    mergedList[userIndex] = {
      ...mergedList[userIndex],
      points: Math.max(mergedList[userIndex].points, userPoints),
      mergedPRs: Math.max(mergedList[userIndex].mergedPRs, userPRs),
      tier: computeTier(Math.max(mergedList[userIndex].points, userPoints)),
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

  // Sort by points descending, then by mergedPRs descending
  const sortedData = mergedList
    .sort((a, b) => b.points - a.points || b.mergedPRs - a.mergedPRs)
    .map((item, idx) => ({ ...item, rank: idx + 1 }));

  const currentUserRankEntry = sortedData.find((c) => c.isCurrentUser);

  const filteredContributors = sortedData.filter((c) => {
    const matchesSearch =
      c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.handle.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.tier.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesTier =
      selectedTier === 'all' ||
      (selectedTier === 'Grandmaster' && c.tier === 'Grandmaster') ||
      (selectedTier === 'Elite' && (c.tier === 'Elite Contributor' || c.tier === 'Grandmaster')) ||
      (selectedTier === 'top10' && c.rank <= 10);

    return matchesSearch && matchesTier;
  });

  const top3 = sortedData.slice(0, 3);
  const rank1 = top3[0];
  const rank2 = top3[1];
  const rank3 = top3[2];

  const getTierBadge = (tier: Contributor['tier']) => {
    switch (tier) {
      case 'Grandmaster':
        return 'bg-purple-500/20 text-purple-300 border-purple-500/40';
      case 'Elite Contributor':
        return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
      case 'Verified Contributor':
        return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
      default:
        return 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40';
    }
  };

  return (
    <div className="px-4 sm:px-6 md:px-12 pt-4 sm:pt-8 pb-16 max-w-7xl mx-auto w-full relative z-10">
      {/* Current Contributor Highlight Callout */}
      {currentUserRankEntry && (
        <div className="liquid-glass rounded-2xl p-4 sm:p-5 mb-8 border border-amber-400/30 flex flex-col sm:flex-row items-center justify-between gap-4 animate-blur-fade-up">
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 flex items-center justify-center font-bold text-black font-mono text-lg shadow-lg flex-shrink-0">
              {currentUserRankEntry.avatar}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-white">{currentUserRankEntry.name}</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/30 font-bold">
                  YOU • RANK #{currentUserRankEntry.rank}
                </span>
              </div>
              <p className="text-xs text-gray-300 font-mono mt-0.5">
                {currentUserRankEntry.points.toLocaleString()} Points • {currentUserRankEntry.mergedPRs} Verified PRs • {currentUserRankEntry.tier}
              </p>
            </div>
          </div>
          <Link
            to="/dashboard"
            className="w-full sm:w-auto bg-amber-400 hover:bg-amber-300 text-black px-4 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all shadow-md active:scale-95 whitespace-nowrap"
          >
            <span>Submit PR to Climb Higher</span>
            <ArrowRight size={14} />
          </Link>
        </div>
      )}

      {/* Page Header */}
      <div className="text-center max-w-3xl mx-auto mb-8 sm:mb-10 animate-blur-fade-up" style={{ animationDelay: '100ms' }}>
        <div className="flex items-center justify-center gap-2 text-xs font-mono text-amber-400 mb-2 uppercase tracking-wider">
          <Trophy size={14} />
          <span>// VERIFIED CONTRIBUTOR HALL OF FAME</span>
        </div>
        <h1 className="text-2xl sm:text-4xl md:text-5xl font-bold tracking-tight text-white mb-3 break-words">
          Global Points &amp; Contributor Leaderboard
        </h1>
        <p className="text-gray-400 text-xs sm:text-sm md:text-base leading-relaxed font-light px-2 sm:px-0">
          Rankings are calculated dynamically based on verified, merged pull requests and difficulty levels (100 PTS Beginner, 250 PTS Intermediate, 500 PTS Advanced). Points unlock verifiable certificates of achievement.
          {lastUpdated && (
            <span className="block mt-1 text-xs font-mono text-amber-400/80">
              Last Synced: {new Date(lastUpdated).toLocaleString()}
            </span>
          )}
        </p>
      </div>

      {/* Podium Section for Top 3 */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6 mb-10 sm:mb-12 items-end max-w-4xl mx-auto animate-blur-fade-up" style={{ animationDelay: '200ms' }}>
        {/* Rank 2 (Silver) */}
        {rank2 && (
          <div className="liquid-glass rounded-2xl p-5 sm:p-6 text-center border border-gray-400/30 relative flex flex-col items-center order-2 sm:order-1">
            <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-gray-400/20 text-gray-200 border border-gray-400/40 mb-3 sm:mb-4">
              RANK #2
            </span>
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-gradient-to-br from-gray-300 to-gray-600 flex items-center justify-center text-lg sm:text-xl font-bold text-black mb-3 shadow-lg">
              {rank2.avatar}
            </div>
            <h3 className="text-base sm:text-lg font-bold text-white mb-0.5 truncate max-w-[200px]">{rank2.name}</h3>
            <p className="text-xs font-mono text-gray-400 mb-2 truncate max-w-[200px]">{rank2.handle}</p>
            <span className={`px-2 py-0.5 rounded text-[10px] font-mono border mb-2.5 ${getTierBadge(rank2.tier)}`}>
              {rank2.tier}
            </span>
            <div className="text-sm font-bold font-mono text-amber-300 mb-1">
              {rank2.points.toLocaleString()} PTS
            </div>
            <div className="text-xs font-mono text-gray-300 font-medium flex items-center gap-1.5">
              <GitPullRequest size={13} className="text-emerald-400" />
              <span>{rank2.mergedPRs} Merged PRs</span>
            </div>
          </div>
        )}

        {/* Rank 1 (Gold) */}
        {rank1 && (
          <div className="liquid-glass rounded-2xl p-6 sm:p-7 text-center border border-amber-400/50 relative flex flex-col items-center order-1 sm:order-2 transform sm:-translate-y-4 shadow-2xl shadow-amber-500/10">
            <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/50 mb-3 sm:mb-4 flex items-center gap-1">
              <Crown size={14} className="text-amber-400" />
              RANK #1 • CHAMPION
            </span>
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-gradient-to-br from-amber-300 to-amber-600 flex items-center justify-center text-xl sm:text-2xl font-extrabold text-black mb-3 shadow-xl ring-4 ring-amber-400/30">
              {rank1.avatar}
            </div>
            <h3 className="text-lg sm:text-xl font-bold text-amber-300 mb-0.5 truncate max-w-[220px]">{rank1.name}</h3>
            <p className="text-xs font-mono text-amber-400/80 mb-2 truncate max-w-[220px]">{rank1.handle}</p>
            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono border mb-2.5 font-bold ${getTierBadge(rank1.tier)}`}>
              {rank1.tier}
            </span>
            <div className="text-base sm:text-lg font-black font-mono text-white mb-1 flex items-center gap-1">
              <Sparkles size={14} className="text-amber-400" />
              <span>{rank1.points.toLocaleString()} PTS</span>
            </div>
            <div className="text-xs font-mono text-amber-300 font-semibold flex items-center gap-1.5">
              <GitPullRequest size={14} className="text-emerald-400" />
              <span>{rank1.mergedPRs} Merged PRs</span>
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
            <h3 className="text-base sm:text-lg font-bold text-white mb-0.5 truncate max-w-[200px]">{rank3.name}</h3>
            <p className="text-xs font-mono text-gray-400 mb-2 truncate max-w-[200px]">{rank3.handle}</p>
            <span className={`px-2 py-0.5 rounded text-[10px] font-mono border mb-2.5 ${getTierBadge(rank3.tier)}`}>
              {rank3.tier}
            </span>
            <div className="text-sm font-bold font-mono text-amber-300 mb-1">
              {rank3.points.toLocaleString()} PTS
            </div>
            <div className="text-xs font-mono text-gray-300 font-medium flex items-center gap-1.5">
              <GitPullRequest size={13} className="text-emerald-400" />
              <span>{rank3.mergedPRs} Merged PRs</span>
            </div>
          </div>
        )}
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4 mb-6 animate-blur-fade-up" style={{ animationDelay: '300ms' }}>
        <div className="relative flex-1 max-w-full sm:max-w-md">
          <Search size={18} className="absolute left-3.5 top-3 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search contributor by name, handle, or tier..."
            className="w-full bg-white/5 border border-white/10 rounded-xl py-2.5 pl-10 pr-4 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-white/30 backdrop-blur-md transition-colors min-h-[42px]"
          />
        </div>

        {/* Tier filter buttons */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
          <button
            type="button"
            onClick={() => setSelectedTier('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-all cursor-pointer whitespace-nowrap ${
              selectedTier === 'all'
                ? 'bg-white text-black font-semibold'
                : 'bg-white/5 text-gray-400 hover:text-white border border-white/10'
            }`}
          >
            All ({sortedData.length})
          </button>
          <button
            type="button"
            onClick={() => setSelectedTier('top10')}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-all cursor-pointer whitespace-nowrap ${
              selectedTier === 'top10'
                ? 'bg-amber-400 text-black font-semibold'
                : 'bg-white/5 text-gray-400 hover:text-white border border-white/10'
            }`}
          >
            Top 10
          </button>
          <button
            type="button"
            onClick={() => setSelectedTier('Grandmaster')}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-all cursor-pointer whitespace-nowrap ${
              selectedTier === 'Grandmaster'
                ? 'bg-purple-500 text-white font-semibold'
                : 'bg-white/5 text-gray-400 hover:text-white border border-white/10'
            }`}
          >
            Grandmasters (10k+ PTS)
          </button>
        </div>
      </div>

      {/* Leaderboard Table Container */}
      <div className="liquid-glass rounded-2xl border border-white/10 overflow-hidden mb-12 animate-blur-fade-up" style={{ animationDelay: '400ms' }}>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[340px]">
            <thead>
              <tr className="border-b border-white/10 bg-white/5 text-[11px] sm:text-xs font-mono text-gray-400 uppercase tracking-wider">
                <th className="py-3 sm:py-4 px-3 sm:px-6">Rank</th>
                <th className="py-3 sm:py-4 px-3 sm:px-6">Contributor</th>
                <th className="py-3 sm:py-4 px-3 sm:px-6">Tier</th>
                <th className="py-3 sm:py-4 px-3 sm:px-6">Points</th>
                <th className="py-3 sm:py-4 px-3 sm:px-6 text-right sm:text-left">Verified PRs</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 text-xs sm:text-sm">
              {filteredContributors.map((c) => {
                return (
                  <tr
                    key={c.handle}
                    className={`transition-colors group ${
                      c.isCurrentUser
                        ? 'bg-amber-400/10 hover:bg-amber-400/15 border-l-4 border-amber-400'
                        : 'hover:bg-white/5'
                    }`}
                  >
                    <td className="py-3 sm:py-4 px-3 sm:px-6 font-mono font-bold whitespace-nowrap">
                      {c.rank === 1 && <span className="text-amber-400 font-extrabold">#1</span>}
                      {c.rank === 2 && <span className="text-gray-300 font-bold">#2</span>}
                      {c.rank === 3 && <span className="text-amber-600 font-bold">#3</span>}
                      {c.rank > 3 && <span className="text-gray-500">#{c.rank}</span>}
                    </td>
                    <td className="py-3 sm:py-4 px-3 sm:px-6">
                      <div className="flex items-center gap-2 sm:gap-3">
                        <div
                          className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-xs font-bold font-mono border flex-shrink-0 ${
                            c.isCurrentUser
                              ? 'bg-amber-400 text-black border-amber-300 ring-2 ring-amber-400/30'
                              : c.rank === 1
                              ? 'bg-amber-500/20 text-amber-300 border-amber-400'
                              : 'bg-white/10 text-white border-white/20'
                          }`}
                        >
                          {c.avatar}
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-white group-hover:text-amber-300 transition-colors truncate max-w-[130px] xs:max-w-[180px] sm:max-w-none flex items-center gap-1.5">
                            <span>{c.name}</span>
                            {c.isCurrentUser && (
                              <span className="text-[9px] font-mono font-bold px-1.5 py-0.2 rounded bg-amber-400 text-black uppercase">
                                YOU
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] sm:text-xs font-mono text-gray-400 truncate max-w-[130px] xs:max-w-[180px] sm:max-w-none">
                            {c.handle}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 sm:py-4 px-3 sm:px-6 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-mono border ${getTierBadge(c.tier)}`}>
                        {c.tier}
                      </span>
                    </td>
                    <td className="py-3 sm:py-4 px-3 sm:px-6 font-mono font-bold text-amber-300 whitespace-nowrap">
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
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
