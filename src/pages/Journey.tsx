import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Award, ArrowDownToLine, ArrowLeft, ArrowRight, BadgeCheck, Check, CheckCircle2,
  Circle, ExternalLink, GitBranch, LockKeyhole, Search, Share2, ShieldCheck,
  Trophy,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { projectsData } from './Projects';
import { getContributorJourney, saveContributorJourney, subscribeToJourneyChanges } from '../lib/contributorJourney';
import type { ContributorJourney, TrackedProject } from '../lib/contributorJourney';

const REPOSITORY = 'Pratyush-Panda-2006/CAREERFORGE';
const GITHUB_REPO_URL = `https://github.com/${REPOSITORY}`;
const STEPS = ['Read contribution guide', 'Pick an issue', 'Create a branch', 'Submit pull request', 'Get PR merged'];

interface GitHubIssue {
  number: number;
  title: string;
  html_url: string;
  labels: { name: string }[];
}

interface GitHubIssueSearch {
  total_count: number;
  items: GitHubIssue[];
}

interface LeaderboardContributor {
  rank: number;
  username: string;
  merged_prs: number;
  points?: number;
  profile_url?: string;
}

interface MergedPullRequest {
  title: string;
  body: string | null;
  labels: { name: string }[];
}

interface MergedPullRequestSearch {
  total_count: number;
  incomplete_results: boolean;
  items: MergedPullRequest[];
}

interface VerifiedMetrics {
  points: number;
  mergedPullRequests: number;
}

interface CertificateRecord {
  id: string;
  status: 'valid' | 'revoked' | 'expired';
  contributor: string;
  project: string;
  summary: string;
  skills: string[];
  points: number;
  issuedAt: string;
}

const certificateRecords: CertificateRecord[] = [];
const EXCLUDED_CONTRIBUTORS = new Set(['harshbok69-bit', 'Pratyush-Panda-2006', 'Pratyush-Panda']);

async function fetchVerifiedMetrics(username: string, signal: AbortSignal): Promise<VerifiedMetrics> {
  const query = `repo:${REPOSITORY} is:pr is:merged author:${username}`;
  const firstResponse = await fetch(`https://api.github.com/search/issues?q=${encodeURIComponent(query)}&per_page=100&page=1`, {
    headers: { Accept: 'application/vnd.github+json' },
    signal,
  });
  if (!firstResponse.ok) throw new Error(`GitHub returned ${firstResponse.status} while looking up merged pull requests.`);
  const firstPage = await firstResponse.json() as MergedPullRequestSearch;
  if (firstPage.incomplete_results) throw new Error('GitHub returned an incomplete pull request result set.');
  if (firstPage.total_count > 1000) throw new Error('GitHub search cannot return every result for this contributor. Ask a maintainer for a verified total.');

  const pullRequests = [...firstPage.items];
  const pages = Math.ceil(firstPage.total_count / 100);
  for (let page = 2; page <= pages; page += 1) {
    const response = await fetch(`https://api.github.com/search/issues?q=${encodeURIComponent(query)}&per_page=100&page=${page}`, {
      headers: { Accept: 'application/vnd.github+json' },
      signal,
    });
    if (!response.ok) throw new Error(`GitHub returned ${response.status} while loading merged pull requests.`);
    const data = await response.json() as MergedPullRequestSearch;
    if (data.incomplete_results) throw new Error('GitHub returned an incomplete pull request result set.');
    pullRequests.push(...data.items);
  }

  const eligible = pullRequests.filter((pullRequest) => {
    const labels = pullRequest.labels.map((label) => label.name.toLowerCase());
    const text = `${pullRequest.title} ${pullRequest.body ?? ''}`.toLowerCase();
    const hasEvent = labels.includes('nsoc26') || text.includes('nsoc');
    const hasLevel = labels.some((label) => ['level1', 'level2', 'level3'].includes(label))
      || ['level1', 'level2', 'level3'].some((level) => text.includes(level));
    return hasEvent && hasLevel;
  });
  const points = eligible.reduce((total, pullRequest) => {
    const labels = pullRequest.labels.map((label) => label.name.toLowerCase());
    const text = `${pullRequest.title} ${pullRequest.body ?? ''}`.toLowerCase();
    if (labels.includes('level3') || text.includes('level3')) return total + 10;
    if (labels.includes('level2') || text.includes('level2')) return total + 5;
    return total + 3;
  }, 0);

  return { points, mergedPullRequests: eligible.length };
}

function useJourney() {
  const [journey, setJourney] = useState<ContributorJourney>(() => getContributorJourney());
  useEffect(() => subscribeToJourneyChanges(() => setJourney(getContributorJourney())), []);
  return journey;
}

function updateJourney(update: (current: ContributorJourney) => ContributorJourney) {
  saveContributorJourney(update(getContributorJourney()));
}

function ProjectDetail() {
  const { slug = '' } = useParams();
  const project = projectsData.find((item) => item.id === slug);
  const journey = useJourney();
  const tracked = journey.trackedProjects[slug];
  const [issues, setIssues] = useState<GitHubIssue[]>([]);
  const [issueCount, setIssueCount] = useState<number | null>(null);
  const [issueStatus, setIssueStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    if (!project) return;
    const controller = new AbortController();
    const query = `repo:${REPOSITORY} is:issue is:open "${project.id}"`;
    fetch(`https://api.github.com/search/issues?q=${encodeURIComponent(query)}&per_page=10`, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
        return response.json() as Promise<GitHubIssueSearch>;
      })
      .then((result) => {
        setIssues(result.items);
        setIssueCount(result.total_count);
        setIssueStatus('ready');
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setIssueStatus('error');
      });
    return () => controller.abort();
  }, [project]);

  if (!project) {
    return <JourneyNotFound />;
  }

  const startTracking = (title = '', url = '') => {
    updateJourney((current) => ({
      ...current,
      trackedProjects: {
        ...current.trackedProjects,
        [slug]: current.trackedProjects[slug] ?? {
          startedAt: new Date().toISOString(),
          issueTitle: title,
          issueUrl: url,
          checklist: STEPS.map(() => false),
        },
      },
    }));
    if (tracked && title) {
      updateJourney((current) => ({
        ...current,
        trackedProjects: {
          ...current.trackedProjects,
          [slug]: { ...current.trackedProjects[slug], issueTitle: title, issueUrl: url },
        },
      }));
    }
  };

  const toggleStep = (index: number) => {
    if (!tracked) return;
    const checklist = [...tracked.checklist];
    checklist[index] = !checklist[index];
    updateJourney((current) => ({
      ...current,
      trackedProjects: { ...current.trackedProjects, [slug]: { ...tracked, checklist } },
    }));
  };

  const searchIssuesUrl = `${GITHUB_REPO_URL}/issues?q=${encodeURIComponent(`is:issue is:open "${project.id}"`)}`;

  return (
    <div className="journey-page">
      <Link to="/projects" className="journey-back"><ArrowLeft size={16} /> All projects</Link>
      <header className="journey-heading journey-heading-left">
        <p className="journey-eyebrow"><GitBranch size={14} /> PROJECT DETAIL</p>
        <h1>{project.title.replace('showcase/', '')}</h1>
        <p>{project.description}</p>
      </header>

      <div className="journey-detail-grid">
        <div className="journey-detail-main">
          <section className="journey-panel">
            <h2>Project overview</h2>
            <p>Maintained in the <code>public/showcase/{project.id}/</code> directory of CAREERFORGE.</p>
            <div className="journey-tags">{project.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>
            <p className="journey-notice">Difficulty, suggested tasks and estimated time are demo metadata. Review the live issue and repository contribution guide before starting.</p>
            <h3>Contribution guidelines</h3>
            <ol className="journey-guidelines">
              <li>Read the repository <a href={`${GITHUB_REPO_URL}/blob/main/CONTRIBUTING.md`} target="_blank" rel="noreferrer">contribution guide <ExternalLink size={13} /></a>.</li>
              <li>Confirm the issue is open and discuss your approach before you begin.</li>
              <li>Keep changes within this project’s showcase folder.</li>
              <li>Open a pull request that links the issue and follow the repository review process.</li>
            </ol>
            <h3>Required skills</h3>
            <p>{project.tags.join(' · ')}</p>
          </section>

          <section className="journey-panel">
            <div className="journey-section-title">
              <div><h2>Open GitHub issues</h2><p>Live results from the public GitHub API, matched to this project.</p></div>
              {issueCount !== null && <span className="journey-count">{issueCount} open</span>}
            </div>
            {issueStatus === 'loading' && <p className="journey-inline-state" role="status">Loading live issues…</p>}
            {issueStatus === 'error' && <p className="journey-inline-state" role="alert">Couldn’t load live issues. Try the repository issue search directly.</p>}
            {issueStatus === 'ready' && issues.length === 0 && <p className="journey-inline-state">No matching open issues were found. Browse all repository issues or check back later.</p>}
            {issues.length > 0 && (
              <ul className="journey-issue-list">
                {issues.map((issue) => (
                  <li key={issue.number}>
                    <a href={issue.html_url} target="_blank" rel="noreferrer">
                      <span><strong>#{issue.number}</strong> {issue.title}</span><ExternalLink size={15} />
                    </a>
                    <div className="journey-tags">{issue.labels.map((item) => <span key={item.name}>{item.name}</span>)}</div>
                    <button className="journey-text-button" type="button" onClick={() => startTracking(issue.title, issue.html_url)}>Track this issue</button>
                  </li>
                ))}
              </ul>
            )}
            <a className="journey-button journey-button-secondary" href={searchIssuesUrl} target="_blank" rel="noreferrer">Open GitHub Issue Search <ExternalLink size={15} /></a>
            {project.issues.length > 0 && (
              <details className="journey-demo-details">
                <summary>View {project.issues.length} illustrative task ideas (demo data)</summary>
                <ul>{project.issues.map((issue) => <li key={issue.id}>{issue.title} <span>{issue.level}</span></li>)}</ul>
              </details>
            )}
          </section>
        </div>

        <aside className="journey-detail-aside">
          <section className="journey-panel journey-track-panel">
            <p className="journey-eyebrow">YOUR CONTRIBUTION</p>
            <h2>{tracked ? 'Project tracked' : 'Ready to get started?'}</h2>
            <p>{tracked ? 'Your checklist is saved in this browser. Progress is self-reported, not GitHub-verified.' : 'Track this project to save your checklist and follow your progress on the dashboard.'}</p>
            <button type="button" className="journey-button journey-button-primary journey-full-button" onClick={() => startTracking()}>
              {tracked ? <><Check size={16} /> Tracking this project</> : <>Track this project <ArrowRight size={16} /></>}
            </button>
            <a className="journey-button journey-button-secondary journey-full-button" href={searchIssuesUrl} target="_blank" rel="noreferrer">Open GitHub Issue <ExternalLink size={15} /></a>
            <a className="journey-repo-link" href={GITHUB_REPO_URL} target="_blank" rel="noreferrer"><GitBranch size={16} /> View repository</a>
          </section>

          {tracked && (
            <section className="journey-panel">
              <h2>Contribution checklist</h2>
              {tracked.issueTitle && <p className="journey-selected-issue">{tracked.issueUrl ? <a href={tracked.issueUrl} target="_blank" rel="noreferrer">{tracked.issueTitle} <ExternalLink size={12} /></a> : tracked.issueTitle}</p>}
              <p className="journey-muted-small">Saved locally · self-reported only</p>
              <ul className="journey-checklist">
                {STEPS.map((step, index) => (
                  <li key={step}>
                    <label>
                      <input type="checkbox" checked={tracked.checklist[index] ?? false} onChange={() => toggleStep(index)} />
                      <span>{tracked.checklist[index] ? <CheckCircle2 size={18} /> : <Circle size={18} />}</span>
                      <span>{step}{index === STEPS.length - 1 ? ' · not verified' : ''}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <p className="journey-notice">Checking “Get PR merged” does not award points or verify a merge. Verified rewards require a trusted GitHub integration.</p>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

export function Dashboard() {
  const journey = useJourney();
  const [username, setUsername] = useState(journey.githubUsername);
  const [notice, setNotice] = useState('');
  const [verifiedMetrics, setVerifiedMetrics] = useState<VerifiedMetrics | null>(null);
  const [metricsStatus, setMetricsStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [metricsError, setMetricsError] = useState('');
  const [rank, setRank] = useState<number | null>(null);
  const tracked = Object.entries(journey.trackedProjects);
  const recommendation = projectsData.find((project) => !journey.trackedProjects[project.id]) ?? projectsData[0];

  useEffect(() => setUsername(journey.githubUsername), [journey.githubUsername]);

  useEffect(() => {
    const handle = journey.githubUsername;
    if (!handle) {
      setVerifiedMetrics(null);
      setMetricsStatus('idle');
      setRank(null);
      return;
    }

    const controller = new AbortController();
    if (EXCLUDED_CONTRIBUTORS.has(handle)) {
      setMetricsError('This account is excluded from the contributor leaderboard.');
      setMetricsStatus('error');
    } else {
      setMetricsStatus('loading');
      setMetricsError('');
      fetchVerifiedMetrics(handle, controller.signal)
        .then((metrics) => {
          setVerifiedMetrics(metrics);
          setMetricsStatus('ready');
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === 'AbortError') return;
          setMetricsError(error instanceof Error ? error.message : 'Unable to verify merged pull requests.');
          setMetricsStatus('error');
        });
    }

    fetch('/leaderboard.json', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Leaderboard request failed (${response.status})`);
        return response.json() as Promise<{ contributors?: LeaderboardContributor[] }>;
      })
      .then((data) => {
        const index = data.contributors?.findIndex((person) => person.username.toLowerCase() === handle.toLowerCase()) ?? -1;
        setRank(index >= 0 ? index + 1 : null);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setRank(null);
      });

    return () => controller.abort();
  }, [journey.githubUsername]);

  const saveUsername = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const clean = username.trim().replace(/^@/, '');
    if (!/^[a-zA-Z0-9-]{1,39}$/.test(clean)) {
      setNotice('Enter a valid GitHub username (letters, numbers, and hyphens).');
      return;
    }
    updateJourney((current) => ({ ...current, githubUsername: clean }));
    setNotice('Username saved on this device. It is not authenticated with GitHub.');
  };

  const togglePrivacy = () => updateJourney((current) => ({ ...current, hideFromLeaderboard: !current.hideFromLeaderboard }));
  const setProgress = (slug: string, project: TrackedProject, index: number, checked: boolean) => {
    const checklist = [...project.checklist];
    checklist[index] = checked;
    updateJourney((current) => ({
      ...current,
      trackedProjects: { ...current.trackedProjects, [slug]: { ...project, checklist } },
    }));
  };

  return (
    <div className="journey-page">
      <header className="journey-heading journey-heading-left">
        <p className="journey-eyebrow"><GitBranch size={14} /> CONTRIBUTOR WORKSPACE</p>
        <h1>Your contribution journey.</h1>
        <p>Keep your project checklist and milestones together. This browser-only preview does not verify GitHub activity.</p>
      </header>

      <section className="journey-auth-card">
        <div className="journey-auth-icon"><GitBranch size={22} /></div>
        <div>
          <p className="journey-eyebrow">{journey.githubUsername ? 'USERNAME SAVED · NOT AUTHENTICATED' : 'SIGN IN / CONNECT GITHUB'}</p>
          <h2>{journey.githubUsername ? `@${journey.githubUsername}` : 'Connect a GitHub username'}</h2>
          <p>OAuth sign-in is not configured in this frontend. Entering a username saves it locally only; it does not prove account ownership or grant verified contributor status.</p>
        </div>
        <form className="journey-connect-form" onSubmit={saveUsername}>
          <label htmlFor="github-username">GitHub username</label>
          <div><input id="github-username" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="your-handle" /><button className="journey-button journey-button-primary" type="submit">Save locally</button></div>
          {notice && <p role="status">{notice}</p>}
        </form>
      </section>

      <section className="journey-stat-grid" aria-label="Contributor stats">
        <article className="journey-stat-card"><span>Verified points</span><strong>{metricsStatus === 'ready' ? verifiedMetrics?.points : metricsStatus === 'loading' ? 'Loading…' : 'Unavailable'}</strong><small>{metricsStatus === 'error' ? metricsError : journey.githubUsername ? 'Merged PR labels from the public GitHub API; username ownership is not verified.' : 'Save a GitHub username to check merged PR labels.'}</small></article>
        <article className="journey-stat-card"><span>Current rank</span><strong>{rank ? `#${rank}` : '—'}</strong><small>Public all-time merged-PR snapshot; rank may lag behind GitHub.</small></article>
        <article className="journey-stat-card"><span>Verified contributions</span><strong>{metricsStatus === 'ready' ? verifiedMetrics?.mergedPullRequests : metricsStatus === 'loading' ? 'Loading…' : '—'}</strong><small>Public merged PRs carrying NSoC and level labels.</small></article>
        <article className="journey-stat-card"><span>Certificates</span><strong>0</strong><small>No certificate records are issued yet.</small></article>
      </section>

      <div className="journey-dashboard-grid">
        <section className="journey-panel">
          <div className="journey-section-title"><div><h2>Progress timeline</h2><p>Tracked projects and locally saved checklist progress.</p></div><Link to="/projects" className="journey-text-button">Find a project <ArrowRight size={14} /></Link></div>
          {tracked.length === 0 ? (
            <div className="journey-inline-state">No projects tracked yet. Browse the directory and select “Track this project” to begin.</div>
          ) : (
            <div className="journey-timeline">
              {tracked.map(([slug, item]) => {
                const project = projectsData.find((candidate) => candidate.id === slug);
                if (!project) return null;
                const done = item.checklist.filter(Boolean).length;
                return (
                  <article className="journey-timeline-item" key={slug}>
                    <div className="journey-timeline-dot"><GitBranch size={14} /></div>
                    <div className="journey-section-title"><div><h3><Link to={`/projects/${slug}`}>{project.title.replace('showcase/', '')}</Link></h3><p>Started {new Date(item.startedAt).toLocaleDateString()}</p></div><span className="journey-count">{done}/{STEPS.length} steps</span></div>
                    {item.issueTitle && <p className="journey-muted-small">{item.issueTitle}</p>}
                    <div className="journey-progress"><span style={{ width: `${(done / STEPS.length) * 100}%` }} /></div>
                    <ul className="journey-mini-checklist">
                      {STEPS.map((step, index) => <li key={step}><label><input type="checkbox" checked={item.checklist[index] ?? false} onChange={(event) => setProgress(slug, item, index, event.target.checked)} />{step}</label></li>)}
                    </ul>
                    <p className="journey-muted-small">Self-reported progress · no verified merge or points</p>
                  </article>
                );
              })}
            </div>
          )}
        </section>
        <aside className="journey-panel journey-recommendation">
          <p className="journey-eyebrow">RECOMMENDED NEXT</p>
          <h2>{recommendation.title.replace('showcase/', '')}</h2>
          <p>{recommendation.description}</p>
          <div className="journey-tags">{recommendation.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>
          <p className="journey-notice">Demo recommendation · based on beginner-friendly catalog metadata, not a saved skills profile.</p>
          <Link to={`/projects/${recommendation.id}`} className="journey-button journey-button-primary">Explore project <ArrowRight size={15} /></Link>
        </aside>
      </div>

      <section className="journey-panel journey-privacy-panel">
        <div><h2>Public profile visibility</h2><p>Save a local preference to hide a matching entry in this browser. The published GitHub snapshot cannot be changed from this frontend.</p></div>
        <label className="journey-checkbox"><input type="checkbox" checked={journey.hideFromLeaderboard} onChange={togglePrivacy} /> Hide my matching profile here</label>
      </section>
    </div>
  );
}

export function LeaderboardPage() {
  const journey = useJourney();
  const [period, setPeriod] = useState<'weekly' | 'monthly' | 'all-time'>('all-time');
  const [contributors, setContributors] = useState<LeaderboardContributor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/leaderboard.json', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Leaderboard request failed (${response.status})`);
        return response.json();
      })
      .then((data: { contributors?: LeaderboardContributor[] }) => {
        if (!Array.isArray(data.contributors)) throw new Error('Leaderboard data is not in the expected format.');
        setContributors(data.contributors);
        setLoading(false);
      })
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === 'AbortError') return;
        setError(reason instanceof Error ? reason.message : 'Unable to load leaderboard data.');
        setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const visible = useMemo(() => {
    const matching = contributors
      .filter((person) => person.username.toLowerCase().includes(query.toLowerCase()))
      .filter((person) => !(journey.hideFromLeaderboard && person.username.toLowerCase() === journey.githubUsername.toLowerCase()));
    return matching;
  }, [contributors, journey.hideFromLeaderboard, journey.githubUsername, query]);
  const rank = contributors.findIndex((person) => person.username.toLowerCase() === journey.githubUsername.toLowerCase()) + 1;

  return (
    <div className="journey-page">
      <header className="journey-heading">
        <p className="journey-eyebrow"><Trophy size={14} /> CONTRIBUTOR LEADERBOARD</p>
        <h1>Recognizing real contributions.</h1>
        <p>The all-time snapshot reports merged pull requests from GitHub. Points, weekly/monthly history, badges and rank movement are not published by this repository.</p>
        <p className="journey-notice">Source: public CAREERFORGE GitHub snapshot. This is not a points ranking. Counts and ranks are real snapshot data; no demo rankings are mixed in.</p>
      </header>

      <div className="journey-tabs" role="tablist" aria-label="Leaderboard period">
        {(['weekly', 'monthly', 'all-time'] as const).map((item) => <button key={item} role="tab" aria-selected={period === item} className={period === item ? 'active' : ''} onClick={() => setPeriod(item)}>{item.replace('-', ' ')}</button>)}
      </div>

      <section className="journey-rank-card">
        <div className="journey-rank-icon"><Trophy size={20} /></div>
        <div><p className="journey-eyebrow">YOUR RANK</p><h2>{journey.githubUsername ? (rank ? `#${rank}` : 'Not ranked in this snapshot') : 'Connect a GitHub username'}</h2><p>{journey.githubUsername ? `@${journey.githubUsername} · identity is not verified by this page` : 'Rank lookup uses the locally saved username and does not authenticate it.'}</p></div>
        {journey.githubUsername && <Link to="/dashboard" className="journey-button journey-button-secondary">Profile settings <ArrowRight size={15} /></Link>}
      </section>

      {period !== 'all-time' ? (
        <div className="journey-empty">No {period} snapshots are available. The repository publishes an all-time merged-PR snapshot only.</div>
      ) : loading ? (
        <div className="journey-empty" role="status">Loading GitHub leaderboard…</div>
      ) : error ? (
        <div className="journey-empty" role="alert">Couldn’t load the public leaderboard: {error} <button type="button" className="journey-text-button" onClick={() => window.location.reload()}>Retry</button></div>
      ) : (
        <section className="journey-panel journey-leaderboard">
          <label className="journey-search"><Search size={17} aria-hidden="true" /><span className="sr-only">Search contributors</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search contributors…" /></label>
          {journey.hideFromLeaderboard && <p className="journey-notice">Your matching entry is hidden in this browser only. To change the published snapshot, contact repository maintainers.</p>}
          <div className="journey-table-wrap">
            <table>
              <thead><tr><th>Rank</th><th>Contributor</th><th>Points</th><th>Merged PRs</th><th>Badges</th><th>Movement</th></tr></thead>
              <tbody>
                {visible.map((person, index) => (
                  <tr key={person.username}>
                    <td>#{person.rank || index + 1}</td>
                    <td><a href={person.profile_url ?? `https://github.com/${person.username}`} target="_blank" rel="noreferrer">{person.username} <ExternalLink size={13} /></a></td>
                    <td>{typeof person.points === 'number' ? person.points : 'Not published'}</td><td>{person.merged_prs}</td><td>Not published</td><td>—</td>
                  </tr>
                ))}
                {visible.length === 0 && <tr><td colSpan={6}>No contributors match this search.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <p className="journey-muted-small">Opt-out and hide controls here affect only your local view. The repository snapshot is generated publicly from GitHub.</p>
    </div>
  );
}

export function CertificatesPage() {
  const navigate = useNavigate();
  const [certificateId, setCertificateId] = useState('');
  const [message, setMessage] = useState('');
  const journey = useJourney();

  const searchCertificate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const clean = certificateId.trim();
    if (!clean) {
      setMessage('Enter a certificate ID to verify.');
      return;
    }
    navigate(`/certificates/${encodeURIComponent(clean)}`);
  };

  return (
    <div className="journey-page">
      <header className="journey-heading">
        <p className="journey-eyebrow"><Award size={14} /> CERTIFICATE HUB</p>
        <h1>Credentials you can verify.</h1>
        <p>Look up a public certificate by ID, or view certificates associated with your contributor account.</p>
      </header>

      <section className="journey-panel journey-verify-search">
        <div className="journey-section-title"><div><h2>Verify a certificate</h2><p>Searches the public certificate registry. No sign-in required.</p></div><ShieldCheck size={25} /></div>
        <form onSubmit={searchCertificate}>
          <label htmlFor="certificate-id">Certificate ID</label>
          <div><input id="certificate-id" value={certificateId} onChange={(event) => setCertificateId(event.target.value)} placeholder="e.g. CF-…" /><button type="submit" className="journey-button journey-button-primary"><Search size={15} /> Verify ID</button></div>
          {message && <p role="alert">{message}</p>}
        </form>
      </section>

      <section className="journey-panel">
        <div className="journey-section-title"><div><h2>Your certificates</h2><p>{journey.githubUsername ? `For locally saved username @${journey.githubUsername}` : 'Connect a GitHub username from your dashboard to personalize this view.'}</p></div><Award size={22} /></div>
        {certificateRecords.length === 0 ? (
          <div className="journey-empty journey-empty-inner"><LockKeyhole size={22} /><h3>No issued certificates</h3><p>This installation has no verified certificate records. We will not generate sample certificates or label unverified work as earned credentials.</p><Link to="/projects" className="journey-button journey-button-secondary">Explore projects <ArrowRight size={15} /></Link></div>
        ) : certificateRecords.map((record) => <CertificateCard key={record.id} certificate={record} />)}
      </section>
    </div>
  );
}

function CertificateCard({ certificate }: { certificate: CertificateRecord }) {
  const url = `${window.location.origin}/certificates/${encodeURIComponent(certificate.id)}`;
  const [copyStatus, setCopyStatus] = useState('');
  const download = () => {
    const text = `${certificate.contributor}\n${certificate.project}\n${certificate.summary}\nCertificate ID: ${certificate.id}\nIssued: ${certificate.issuedAt}`;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    link.download = `${certificate.id}.txt`;
    link.click();
    URL.revokeObjectURL(link.href);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopyStatus('Verification link copied.');
    } catch {
      setCopyStatus('Could not access the clipboard. Copy the verification URL from your browser.');
    }
  };
  return (
    <article className="journey-certificate-card">
      <div><p className="journey-eyebrow">CERTIFICATE · {certificate.id}</p><h3>{certificate.contributor} · {certificate.project}</h3><p>{certificate.summary}</p><div className="journey-tags">{certificate.skills.map((skill) => <span key={skill}>{skill}</span>)}</div><p>{certificate.issuedAt} · {certificate.points} points · {certificate.status}</p></div>
      <div className="journey-card-actions"><button className="journey-button journey-button-secondary" type="button" onClick={download}><ArrowDownToLine size={15} /> Download</button><button className="journey-button journey-button-secondary" type="button" onClick={() => void copy()}><Share2 size={15} /> Copy link</button><a className="journey-button journey-button-secondary" href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`} target="_blank" rel="noreferrer">Share on LinkedIn <ExternalLink size={14} /></a></div>
      {copyStatus && <p role="status">{copyStatus}</p>}
    </article>
  );
}

export function CertificateVerification() {
  const { certificateId = '' } = useParams();
  const record = certificateRecords.find((item) => item.id.toLowerCase() === certificateId.toLowerCase());
  const verificationUrl = `${window.location.origin}/certificates/${encodeURIComponent(certificateId)}`;
  const [copyStatus, setCopyStatus] = useState('');
  const copyVerificationUrl = async () => {
    try {
      await navigator.clipboard.writeText(verificationUrl);
      setCopyStatus('Verification link copied.');
    } catch {
      setCopyStatus('Could not access the clipboard. Copy the verification URL from your browser.');
    }
  };

  return (
    <div className="journey-page">
      <Link to="/certificates" className="journey-back"><ArrowLeft size={16} /> Certificate hub</Link>
      <header className="journey-heading journey-heading-left">
        <p className="journey-eyebrow"><BadgeCheck size={14} /> PUBLIC CERTIFICATE VERIFICATION</p>
        <h1>Certificate record</h1>
        <p>This public page does not require an account. It never displays email addresses or private GitHub data.</p>
      </header>
      <section className="journey-panel journey-verification-card">
        <div className="journey-verification-content">
          <div className={`journey-verification-status ${record?.status ?? 'not-found'}`}>
            {record ? <CheckCircle2 size={18} /> : <LockKeyhole size={18} />}
            {record ? `Certificate ${record.status}` : 'No certificate record found'}
          </div>
          <dl>
            <div><dt>Contributor</dt><dd>{record?.contributor ?? 'Unavailable'}</dd></div>
            <div><dt>Project</dt><dd>{record?.project ?? 'Unavailable'}</dd></div>
            <div><dt>Contribution summary</dt><dd>{record?.summary ?? 'This ID is not present in the public certificate registry.'}</dd></div>
            <div><dt>Skills</dt><dd>{record?.skills.join(', ') ?? 'Unavailable'}</dd></div>
            <div><dt>Points earned</dt><dd>{record?.points ?? 'Unavailable'}</dd></div>
            <div><dt>Issue date</dt><dd>{record?.issuedAt ?? 'Unavailable'}</dd></div>
            <div><dt>Certificate ID</dt><dd>{certificateId}</dd></div>
          </dl>
          {record && <div className="journey-card-actions"><button className="journey-button journey-button-secondary" type="button" onClick={() => void copyVerificationUrl()}>Copy verification link</button><a className="journey-button journey-button-secondary" href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(verificationUrl)}`} target="_blank" rel="noreferrer">Share on LinkedIn <ExternalLink size={14} /></a></div>}
          {copyStatus && <p role="status">{copyStatus}</p>}
        </div>
        <div className="journey-qr"><QRCodeSVG value={verificationUrl} size={160} bgColor="#ffffff" fgColor="#101415" level="M" title={`QR code for certificate ${certificateId}`} /><p>Scan to open this verification page</p></div>
      </section>
      {!record && <p className="journey-notice">A missing record is not a valid, revoked, or expired certificate. No certificate records have been issued by this installation.</p>}
    </div>
  );
}

export function JourneyNotFound() {
  return <div className="journey-page journey-not-found"><h1>Page not found</h1><p>This CareerForge page does not exist.</p><Link to="/" className="journey-button journey-button-primary">Return home <ArrowRight size={15} /></Link></div>;
}

export { ProjectDetail };
