import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  Download,
  Share2,
  ShieldCheck,
  CheckCircle2,
  Lock,
  Unlock,
  Copy,
  Check,
  Sparkles,
  ArrowRight,
  ExternalLink,
  Search,
  X,
} from 'lucide-react';
import {
  getProfile,
  calculateStats,
  getEligibility,
  getCertificates,
  generateCertificate,
} from '../lib/contributorStore';
import { downloadCertificateImage } from '../lib/certificateRenderer';
import type { Certificate, CertificateTier } from '../types/contributor';

export default function Certificates() {
  const [profile, setProfile] = useState(getProfile());
  const [stats, setStats] = useState(calculateStats());
  const [eligibility, setEligibility] = useState(getEligibility());
  const [certificates, setCertificates] = useState<Certificate[]>(getCertificates());

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [recipientName, setRecipientName] = useState(profile.name);
  const [selectedTierToMint, setSelectedTierToMint] = useState<CertificateTier | null>(null);

  useEffect(() => {
    const handleStoreChange = () => {
      const nextProfile = getProfile();
      setProfile(nextProfile);
      setStats(calculateStats());
      setEligibility(getEligibility());
      setCertificates(getCertificates());
      setRecipientName(nextProfile.name);
    };

    window.addEventListener('cf_contributor_store_change', handleStoreChange);
    return () => window.removeEventListener('cf_contributor_store_change', handleStoreChange);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedTierToMint(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTierToMint) return;
    try {
      const cert = generateCertificate(selectedTierToMint, recipientName);
      setSelectedTierToMint(null);
      showToast(`Certificate ${cert.verificationId} generated and registered for public verification!`);
    } catch (err) {
      setSelectedTierToMint(null);
      showToast(err instanceof Error ? err.message : 'Unable to generate certificate yet.');
    }
  };

  const handleCopyVerificationLink = async (cert: Certificate) => {
    const url = `${window.location.origin}/verify/${cert.verificationId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(cert.id);
      showToast('Verification link copied to clipboard!');
      setTimeout(() => setCopiedId(null), 2500);
    } catch {
      showToast(`Verification URL: ${url}`);
    }
  };

  const handleShare = async (cert: Certificate) => {
    const url = `${window.location.origin}/verify/${cert.verificationId}`;
    const shareText = `I earned the "${cert.title}" credential on CareerForge with ${cert.totalPoints} verified points across ${cert.approvedContributionsCount} approved PRs! Verify my certificate: ${url}`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: `CareerForge Certificate — ${cert.title}`,
          text: shareText,
          url,
        });
        return;
      } catch {
        // Fallback to clipboard
      }
    }

    try {
      await navigator.clipboard.writeText(shareText);
      showToast('Shareable achievement message & verification link copied!');
    } catch {
      showToast(`Share URL: ${url}`);
    }
  };

  const getTierColors = (tier: CertificateTier) => {
    switch (tier) {
      case 'Elite':
        return {
          badge: 'bg-purple-500/20 text-purple-300 border-purple-500/40',
          border: 'border-purple-500/40',
          glow: 'shadow-purple-500/10',
          accent: 'text-purple-400',
        };
      case 'Advocate':
        return {
          badge: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
          border: 'border-amber-400/40',
          glow: 'shadow-amber-500/10',
          accent: 'text-amber-400',
        };
      default:
        return {
          badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
          border: 'border-emerald-500/40',
          glow: 'shadow-emerald-500/10',
          accent: 'text-emerald-400',
        };
    }
  };

  return (
    <div className="px-4 sm:px-6 md:px-12 pt-4 sm:pt-8 pb-16 max-w-7xl mx-auto w-full relative z-10">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-20 right-4 sm:right-8 z-[60] bg-emerald-400 text-black px-4 py-3 rounded-xl font-medium text-xs sm:text-sm shadow-2xl flex items-center gap-2 animate-blur-fade-up">
          <CheckCircle2 size={16} />
          <span>{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            aria-label="Dismiss notification"
            className="ml-2 hover:opacity-75 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8 animate-blur-fade-up">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono text-amber-400 mb-2 uppercase tracking-wider">
            <Award size={14} />
            <span>// VERIFIABLE CAREER CREDENTIALS</span>
          </div>
          <h1 className="text-2xl sm:text-4xl md:text-5xl font-bold tracking-tight text-white mb-3 break-words">
            Contributor Certificates &amp; Proof
          </h1>
          <p className="text-gray-400 max-w-2xl text-xs sm:text-sm md:text-base leading-relaxed font-light">
            Unlock official open-source engineering certificates as you merge verified pull requests and accumulate points. Every credential receives a unique verification ID for recruiters.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            to="/verify"
            className="liquid-glass text-white px-4 py-2.5 rounded-full text-xs sm:text-sm font-medium flex items-center justify-center gap-2 hover:bg-white/10 transition-colors border border-white/15"
          >
            <Search size={15} className="text-cyan-400" />
            <span>Verify a Certificate ID</span>
          </Link>
          <Link
            to="/dashboard"
            className="bg-amber-400 hover:bg-amber-300 text-black px-5 py-2.5 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-lg active:scale-95"
          >
            <span>Submit More PRs</span>
            <ArrowRight size={15} />
          </Link>
        </div>
      </div>

      {/* Current Contributor Summary Bar */}
      <div
        className="liquid-glass rounded-2xl p-4 sm:p-5 mb-8 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-blur-fade-up"
        style={{ animationDelay: '100ms' }}
      >
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-amber-400/20 border border-amber-400/40 flex items-center justify-center font-bold font-mono text-amber-300 text-base flex-shrink-0">
            {profile.avatar}
          </div>
          <div>
            <div className="text-sm sm:text-base font-bold text-white">{profile.name}</div>
            <div className="text-xs font-mono text-gray-400">
              {profile.handle} •{' '}
              <span className="text-amber-300 font-semibold">
                {stats.totalPoints} Verified Points
              </span>{' '}
              •{' '}
              <span className="text-emerald-400 font-semibold">
                {stats.approvedCount} Approved PRs
              </span>
            </div>
          </div>
        </div>
        <div className="text-xs font-mono text-gray-400 bg-white/5 px-3 py-2 rounded-xl border border-white/10">
          Issued Credentials: <strong className="text-white">{certificates.length}</strong>
        </div>
      </div>

      {/* Eligibility Tiers Section */}
      <div className="mb-12 animate-blur-fade-up" style={{ animationDelay: '200ms' }}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <Sparkles size={18} className="text-amber-400" />
            <span>Certificate Eligibility Milestones</span>
          </h2>
          <span className="text-xs font-mono text-gray-400">Earn points via approved PRs</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
          {eligibility.map((item) => {
            const colors = getTierColors(item.tier);
            const alreadyIssuedForTier = certificates.some(
              (c) =>
                c.tier === item.tier &&
                c.contributorHandle.toLowerCase() === profile.handle.toLowerCase()
            );

            return (
              <div
                key={item.tier}
                className={`liquid-glass rounded-2xl p-5 sm:p-6 border flex flex-col justify-between transition-all ${
                  item.isEligible ? colors.border : 'border-white/10'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-3 gap-2">
                    <span
                      className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold border ${colors.badge}`}
                    >
                      {item.tier.toUpperCase()} TIER
                    </span>
                    {item.isEligible ? (
                      <span className="text-[11px] font-mono text-emerald-400 flex items-center gap-1 bg-emerald-500/10 px-2.5 py-0.5 rounded-full border border-emerald-500/30">
                        <Unlock size={12} />
                        <span>Eligible</span>
                      </span>
                    ) : (
                      <span className="text-[11px] font-mono text-gray-400 flex items-center gap-1 bg-white/5 px-2.5 py-0.5 rounded-full border border-white/10">
                        <Lock size={12} />
                        <span>Locked</span>
                      </span>
                    )}
                  </div>

                  <h3 className="text-base sm:text-lg font-bold text-white mb-1.5">{item.title}</h3>
                  <p className="text-xs text-gray-400 font-light leading-relaxed mb-4">
                    {item.description}
                  </p>

                  {/* Criteria Progress */}
                  <div className="space-y-2 mb-5">
                    <div className="flex items-center justify-between text-[11px] font-mono">
                      <span className="text-gray-400">Approved PRs</span>
                      <span
                        className={
                          stats.approvedCount >= item.requiredApprovedPRs
                            ? 'text-emerald-400 font-bold'
                            : 'text-white'
                        }
                      >
                        {Math.min(stats.approvedCount, item.requiredApprovedPRs)} /{' '}
                        {item.requiredApprovedPRs}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono">
                      <span className="text-gray-400">Verified Points</span>
                      <span
                        className={
                          stats.totalPoints >= item.requiredPoints
                            ? 'text-emerald-400 font-bold'
                            : 'text-white'
                        }
                      >
                        {Math.min(stats.totalPoints, item.requiredPoints)} / {item.requiredPoints}{' '}
                        PTS
                      </span>
                    </div>
                    <div className="w-full bg-white/10 rounded-full h-2 overflow-hidden mt-1">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          item.isEligible ? 'bg-emerald-400' : 'bg-amber-400'
                        }`}
                        style={{ width: `${item.progressPercentage}%` }}
                      />
                    </div>
                  </div>
                </div>

                {item.isEligible ? (
                  <button
                    type="button"
                    onClick={() => {
                      setRecipientName(profile.name);
                      setSelectedTierToMint(item.tier);
                    }}
                    className="w-full bg-amber-400 hover:bg-amber-300 text-black px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all shadow-lg active:scale-95 cursor-pointer"
                  >
                    <Award size={15} />
                    <span>
                      {alreadyIssuedForTier ? 'Generate New Certificate' : 'Generate Certificate'}
                    </span>
                  </button>
                ) : (
                  <Link
                    to="/projects"
                    className="w-full bg-white/5 hover:bg-white/10 text-gray-300 border border-white/10 px-4 py-2.5 rounded-xl text-xs font-mono flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <span>
                      Need {Math.max(0, item.requiredPoints - stats.totalPoints)} more PTS
                    </span>
                    <ArrowRight size={13} />
                  </Link>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Earned Certificates Gallery */}
      <div className="animate-blur-fade-up" style={{ animationDelay: '300ms' }}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
          <h2 className="text-lg sm:text-2xl font-bold text-white flex items-center gap-2">
            <ShieldCheck size={20} className="text-emerald-400" />
            <span>Your Verified Certificates ({certificates.length})</span>
          </h2>
          <p className="text-xs text-gray-400 font-light">
            Download high-resolution credentials or share verification links with recruiters.
          </p>
        </div>

        {certificates.length === 0 ? (
          <div className="liquid-glass rounded-2xl p-10 text-center border border-white/10">
            <Award size={36} className="text-gray-500 mx-auto mb-3" />
            <h3 className="text-base font-semibold text-white mb-1">
              No certificates generated yet
            </h3>
            <p className="text-xs text-gray-400 max-w-md mx-auto mb-5 font-light">
              Once you meet an eligibility milestone above, click &ldquo;Generate Certificate&rdquo; to mint your verifiable credential.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {certificates.map((cert) => {
              const colors = getTierColors(cert.tier);
              const isCopied = copiedId === cert.id;

              return (
                <div
                  key={cert.id}
                  className={`liquid-glass rounded-3xl p-5 sm:p-7 border ${colors.border} shadow-2xl ${colors.glow} flex flex-col justify-between relative overflow-hidden`}
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
                      <span
                        className={`px-3 py-1 rounded-full text-[11px] font-mono font-bold border ${colors.badge}`}
                      >
                        {cert.tier.toUpperCase()} CREDENTIAL
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 rounded-full">
                        <ShieldCheck size={13} />
                        <span>VERIFIED</span>
                      </span>
                    </div>

                    {/* Certificate Inner Frame */}
                    <div className="bg-black/60 border border-amber-400/25 rounded-2xl p-5 sm:p-6 mb-5 text-center relative">
                      <div className="text-[10px] font-mono text-amber-400 uppercase tracking-[0.2em] mb-2">
                        CAREERFORGE CERTIFICATE OF ACHIEVEMENT
                      </div>
                      <h3
                        className="text-2xl sm:text-3xl font-bold text-white mb-1"
                        style={{ fontFamily: "'Instrument Serif', serif" }}
                      >
                        {cert.contributorName}
                      </h3>
                      <div className="text-xs font-mono text-gray-400 mb-3">
                        {cert.contributorHandle}
                      </div>
                      <div className={`text-sm sm:text-base font-semibold mb-2 ${colors.accent}`}>
                        {cert.title}
                      </div>
                      <p className="text-xs text-gray-400 font-light leading-relaxed max-w-md mx-auto mb-4">
                        {cert.description}
                      </p>

                      {/* Credential Metadata Grid */}
                      <div className="grid grid-cols-1 xs:grid-cols-3 gap-2 pt-4 border-t border-white/10 text-left">
                        <div>
                          <div className="text-[10px] font-mono text-gray-500 uppercase">
                            Certificate ID
                          </div>
                          <div className="text-xs font-mono font-bold text-amber-300 truncate">
                            {cert.verificationId}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-mono text-gray-500 uppercase">
                            Issue Date
                          </div>
                          <div className="text-xs font-mono text-white">{cert.issueDate}</div>
                        </div>
                        <div>
                          <div className="text-[10px] font-mono text-gray-500 uppercase">Proof</div>
                          <div className="text-xs font-mono text-emerald-400">
                            {cert.totalPoints} PTS • {cert.approvedContributionsCount} PRs
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <button
                      type="button"
                      onClick={() => downloadCertificateImage(cert)}
                      className="bg-amber-400 hover:bg-amber-300 text-black px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                    >
                      <Download size={14} />
                      <span>Download</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopyVerificationLink(cert)}
                      className="liquid-glass text-white hover:bg-white/10 px-3 py-2.5 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 border border-white/10 cursor-pointer"
                    >
                      {isCopied ? (
                        <Check size={14} className="text-emerald-400" />
                      ) : (
                        <Copy size={14} />
                      )}
                      <span>{isCopied ? 'Copied' : 'Copy Link'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleShare(cert)}
                      className="liquid-glass text-white hover:bg-white/10 px-3 py-2.5 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 border border-white/10 cursor-pointer"
                    >
                      <Share2 size={14} className="text-cyan-400" />
                      <span>Share</span>
                    </button>

                    <Link
                      to={`/verify/${cert.verificationId}`}
                      className="liquid-glass text-emerald-300 hover:bg-emerald-500/10 px-3 py-2.5 rounded-xl text-xs font-mono font-semibold flex items-center justify-center gap-1.5 border border-emerald-500/30"
                    >
                      <span>Verify</span>
                      <ExternalLink size={13} />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Generate Certificate Confirmation Modal */}
      {selectedTierToMint && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="mint-cert-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
        >
          <div className="liquid-glass border border-white/20 rounded-2xl p-6 sm:p-8 max-w-md w-full bg-black/90 shadow-2xl relative animate-fade-rise">
            <button
              type="button"
              onClick={() => setSelectedTierToMint(null)}
              aria-label="Close modal"
              className="absolute top-4 right-4 text-gray-400 hover:text-white cursor-pointer"
            >
              <X size={20} />
            </button>

            <div className="mb-5">
              <span className="text-xs font-mono text-amber-400 uppercase tracking-wider block mb-1">
                // ISSUE VERIFIABLE CREDENTIAL
              </span>
              <h2 id="mint-cert-title" className="text-xl font-bold text-white">
                Generate {selectedTierToMint} Certificate
              </h2>
              <p className="text-xs text-gray-400 mt-1">
                A unique Verification ID and public verification URL will be issued permanently.
              </p>
            </div>

            <form onSubmit={handleGenerate} className="space-y-4">
              <div>
                <label className="block text-xs font-mono text-gray-300 mb-1.5">
                  Recipient Full Name
                </label>
                <input
                  type="text"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-400"
                  required
                />
              </div>

              <div className="p-3 rounded-xl bg-white/5 border border-white/10 text-xs font-mono text-gray-300 space-y-1">
                <div>
                  GitHub Handle: <span className="text-amber-300">{profile.handle}</span>
                </div>
                <div>
                  Verified Proof:{' '}
                  <span className="text-emerald-400">
                    {stats.totalPoints} PTS • {stats.approvedCount} Approved PRs
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedTierToMint(null)}
                  className="px-4 py-2 rounded-xl text-xs font-mono text-gray-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="bg-amber-400 hover:bg-amber-300 text-black px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer shadow-lg active:scale-95 transition-all"
                >
                  Issue Certificate
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
