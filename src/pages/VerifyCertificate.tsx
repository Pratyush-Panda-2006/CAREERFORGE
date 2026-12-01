import { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  ShieldAlert,
  Search,
  CheckCircle2,
  Download,
  Copy,
  Check,
  Award,
  Calendar,
  Hash,
  UserCheck,
  GitPullRequest,
  Sparkles,
  ArrowLeft,
} from 'lucide-react';
import { verifyCertificate, getSampleVerificationIds } from '../lib/contributorStore';
import { downloadCertificateImage } from '../lib/certificateRenderer';
import type { Certificate } from '../types/contributor';

export default function VerifyCertificate() {
  const { id } = useParams<{ id?: string }>();
  const navigate = useNavigate();

  const [query, setQuery] = useState(id || '');
  const [searchedQuery, setSearchedQuery] = useState(id || '');
  const [result, setResult] = useState<Certificate | null>(() => (id ? verifyCertificate(id) : null));
  const [hasSearched, setHasSearched] = useState<boolean>(Boolean(id));
  const [copied, setCopied] = useState(false);

  const sampleIds = getSampleVerificationIds();

  useEffect(() => {
    if (id) {
      setQuery(id);
      setSearchedQuery(id);
      setResult(verifyCertificate(id));
      setHasSearched(true);
    } else {
      setHasSearched(false);
      setResult(null);
    }
  }, [id]);

  const runVerification = (inputValue: string) => {
    const trimmed = inputValue.trim();
    if (!trimmed) return;
    setSearchedQuery(trimmed);
    const found = verifyCertificate(trimmed);
    setResult(found);
    setHasSearched(true);

    if (found) {
      navigate(`/verify/${found.verificationId}`, { replace: true });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runVerification(query);
  };

  const handleSampleClick = (sampleId: string) => {
    setQuery(sampleId);
    runVerification(sampleId);
  };

  const handleCopyUrl = async () => {
    if (!result) return;
    const url = `${window.location.origin}/verify/${result.verificationId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="px-4 sm:px-6 md:px-12 pt-4 sm:pt-8 pb-16 max-w-5xl mx-auto w-full relative z-10">
      {/* Back Link */}
      <div className="mb-6 animate-blur-fade-up">
        <Link
          to="/certificates"
          className="inline-flex items-center gap-1.5 text-xs font-mono text-gray-400 hover:text-white transition-colors"
        >
          <ArrowLeft size={14} />
          <span>Back to Certificates Portal</span>
        </Link>
      </div>

      {/* Header */}
      <div
        className="text-center max-w-2xl mx-auto mb-8 sm:mb-10 animate-blur-fade-up"
        style={{ animationDelay: '100ms' }}
      >
        <div className="flex items-center justify-center gap-2 text-xs font-mono text-emerald-400 mb-2 uppercase tracking-wider">
          <ShieldCheck size={15} />
          <span>// PUBLIC CREDENTIAL REGISTRY</span>
        </div>
        <h1 className="text-2xl sm:text-4xl md:text-5xl font-bold tracking-tight text-white mb-3 break-words">
          Verify Contributor Certificate
        </h1>
        <p className="text-gray-400 text-xs sm:text-sm md:text-base leading-relaxed font-light">
          Recruiters and hiring teams can validate the authenticity of any CareerForge open-source achievement using a Certificate ID, verification link, or cryptographic signature.
        </p>
      </div>

      {/* Verification Search Box */}
      <div
        className="liquid-glass rounded-2xl sm:rounded-3xl p-5 sm:p-8 border border-white/15 mb-8 shadow-2xl animate-blur-fade-up"
        style={{ animationDelay: '200ms' }}
      >
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search size={18} className="absolute left-4 top-3.5 text-gray-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Enter Certificate ID (e.g. CERT-2026-8942) or paste verification link..."
              className="w-full bg-white/5 border border-white/15 rounded-xl py-3 pl-11 pr-4 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-amber-400 font-mono transition-colors min-h-[46px]"
            />
          </div>
          <button
            type="submit"
            className="bg-amber-400 hover:bg-amber-300 text-black font-semibold px-6 py-3 rounded-xl text-xs sm:text-sm flex items-center justify-center gap-2 transition-all shadow-lg active:scale-95 cursor-pointer min-h-[46px] whitespace-nowrap"
          >
            <ShieldCheck size={17} />
            <span>Verify Credential</span>
          </button>
        </form>

        {/* Sample IDs for quick testing */}
        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-mono text-gray-500 text-[11px]">Try verified IDs:</span>
          {sampleIds.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => handleSampleClick(sample)}
              className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-amber-300 font-mono text-[11px] transition-colors cursor-pointer"
            >
              {sample}
            </button>
          ))}
        </div>
      </div>

      {/* Verification Result Display */}
      {hasSearched && result && (
        <div className="liquid-glass rounded-3xl p-6 sm:p-10 border border-emerald-500/40 shadow-2xl shadow-emerald-500/10 animate-fade-rise">
          {/* Authentic Banner */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 mb-6 border-b border-white/10">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 flex-shrink-0">
                <CheckCircle2 size={26} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold text-emerald-400 uppercase tracking-wider">
                    STATUS: VERIFIED &amp; AUTHENTIC
                  </span>
                </div>
                <h2 className="text-xl sm:text-2xl font-bold text-white mt-0.5">
                  Valid CareerForge Contributor Credential
                </h2>
              </div>
            </div>

            <span className="px-3.5 py-1.5 rounded-full text-xs font-mono font-bold bg-amber-400/15 text-amber-300 border border-amber-400/30 self-start sm:self-center">
              {result.tier.toUpperCase()} TIER
            </span>
          </div>

          {/* Certificate Details Card */}
          <div className="bg-black/60 border border-white/10 rounded-2xl p-5 sm:p-7 mb-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Left: Recipient & Achievement */}
              <div className="space-y-4">
                <div>
                  <div className="text-[11px] font-mono text-gray-500 uppercase tracking-wider mb-1 flex items-center gap-1.5">
                    <UserCheck size={13} className="text-amber-400" />
                    <span>Awarded Contributor</span>
                  </div>
                  <div
                    className="text-2xl sm:text-3xl font-bold text-white"
                    style={{ fontFamily: "'Instrument Serif', serif" }}
                  >
                    {result.contributorName}
                  </div>
                  <div className="text-xs font-mono text-gray-400 mt-0.5">
                    {result.contributorHandle}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] font-mono text-gray-500 uppercase tracking-wider mb-1 flex items-center gap-1.5">
                    <Award size={13} className="text-cyan-400" />
                    <span>Achievement Credential</span>
                  </div>
                  <div className="text-base sm:text-lg font-semibold text-cyan-300">
                    {result.title}
                  </div>
                  <p className="text-xs text-gray-400 font-light mt-1 leading-relaxed">
                    {result.description}
                  </p>
                </div>
              </div>

              {/* Right: Metadata & Proof */}
              <div className="bg-white/[0.03] border border-white/10 rounded-xl p-4 sm:p-5 grid grid-cols-2 gap-4 self-start">
                <div>
                  <div className="text-[10px] font-mono text-gray-500 uppercase mb-1">
                    Verification ID
                  </div>
                  <div className="text-sm font-mono font-bold text-amber-300 break-all">
                    {result.verificationId}
                  </div>
                </div>

                <div>
                  <div className="text-[10px] font-mono text-gray-500 uppercase mb-1 flex items-center gap-1">
                    <Calendar size={11} />
                    <span>Issue Date</span>
                  </div>
                  <div className="text-sm font-mono text-white">{result.issueDate}</div>
                </div>

                <div>
                  <div className="text-[10px] font-mono text-gray-500 uppercase mb-1 flex items-center gap-1">
                    <Sparkles size={11} className="text-amber-400" />
                    <span>Verified Points</span>
                  </div>
                  <div className="text-sm font-mono font-bold text-emerald-400">
                    {result.totalPoints.toLocaleString()} PTS
                  </div>
                </div>

                <div>
                  <div className="text-[10px] font-mono text-gray-500 uppercase mb-1 flex items-center gap-1">
                    <GitPullRequest size={11} className="text-emerald-400" />
                    <span>Approved PRs</span>
                  </div>
                  <div className="text-sm font-mono font-bold text-white">
                    {result.approvedContributionsCount} Merged
                  </div>
                </div>

                <div className="col-span-2 pt-3 border-t border-white/10">
                  <div className="text-[10px] font-mono text-gray-500 uppercase mb-1 flex items-center gap-1">
                    <Hash size={11} />
                    <span>Cryptographic Signature</span>
                  </div>
                  <div className="text-[11px] font-mono text-gray-300 break-all bg-black/50 px-2.5 py-1.5 rounded-lg border border-white/5">
                    {result.hash}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Actions Footer */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="text-xs font-mono text-gray-400">
              Issuing Authority:{' '}
              <strong className="text-white">CareerForge Open Source Ecosystem</strong>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <button
                type="button"
                onClick={handleCopyUrl}
                className="liquid-glass text-white hover:bg-white/10 px-4 py-2.5 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 border border-white/15 cursor-pointer"
              >
                {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                <span>{copied ? 'Verification Link Copied' : 'Copy Verification Link'}</span>
              </button>
              <button
                type="button"
                onClick={() => downloadCertificateImage(result)}
                className="bg-amber-400 hover:bg-amber-300 text-black px-5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 shadow-lg active:scale-95 transition-all cursor-pointer"
              >
                <Download size={14} />
                <span>Download Certificate PNG</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Not Found State */}
      {hasSearched && !result && (
        <div className="liquid-glass rounded-3xl p-8 sm:p-10 border border-rose-500/40 text-center animate-fade-rise">
          <div className="w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-center text-rose-400 mx-auto mb-4">
            <ShieldAlert size={28} />
          </div>
          <div className="text-xs font-mono font-bold text-rose-400 uppercase tracking-wider mb-1">
            STATUS: UNVERIFIED / NOT FOUND
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-white mb-2">
            No Certificate Found for &ldquo;{searchedQuery}&rdquo;
          </h2>
          <p className="text-xs sm:text-sm text-gray-400 max-w-md mx-auto mb-6 font-light">
            The certificate ID or verification signature could not be matched in the CareerForge registry. Please double-check the ID or try one of the verified sample IDs above.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setHasSearched(false);
              navigate('/verify', { replace: true });
            }}
            className="bg-white/10 hover:bg-white/15 text-white px-5 py-2.5 rounded-xl text-xs font-mono border border-white/15 cursor-pointer"
          >
            Clear Search
          </button>
        </div>
      )}
    </div>
  );
}
