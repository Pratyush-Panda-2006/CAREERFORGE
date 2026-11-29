import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Code2, ExternalLink, Search, SlidersHorizontal, Tag, Terminal } from 'lucide-react';
import { projectsData } from './Projects';

const difficultyFor = (index: number) => index % 3 === 0 ? 'Beginner' : index % 3 === 1 ? 'Intermediate' : 'Advanced';

export default function ProjectDirectory() {
  const [query, setQuery] = useState('');
  const [difficulty, setDifficulty] = useState('all');
  const [stack, setStack] = useState('all');
  const [label, setLabel] = useState('all');
  const [time, setTime] = useState('all');
  const [bounty, setBounty] = useState('all');
  const [beginnerFriendly, setBeginnerFriendly] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setLoading(false), 120);
    return () => window.clearTimeout(timer);
  }, []);

  const stacks = useMemo(() => [...new Set(projectsData.flatMap((project) => project.tags))].sort(), []);
  const filteredProjects = projectsData.filter((project, index) => {
    const isBeginner = index % 2 === 0;
    const hours = index % 3 === 0 ? 1 : index % 3 === 1 ? 3 : 6;
    const searchable = [
      project.title,
      project.description,
      project.categoryLabel,
      'Pratyush-Panda-2006 CAREERFORGE',
      ...project.tags,
    ].join(' ').toLowerCase();

    return searchable.includes(query.toLowerCase())
      && (difficulty === 'all' || difficultyFor(index) === difficulty)
      && (stack === 'all' || project.tags.includes(stack))
      && (label === 'all' || (label === 'good-first-issue' && isBeginner) || (label === 'help-wanted' && !isBeginner))
      && (time === 'all' || (time === '1' ? hours <= 1 : time === '3' ? hours <= 3 : hours > 3))
      && (bounty === 'all' || bounty === 'unpaid')
      && (!beginnerFriendly || isBeginner);
  });

  return (
    <div className="journey-page">
      <header className="journey-heading">
        <p className="journey-eyebrow"><Terminal size={14} /> OPEN SOURCE, ONE ISSUE AT A TIME</p>
        <h1>Find your next contribution.</h1>
        <p>Explore the CAREERFORGE showcase, choose a project that fits your skills, and follow your contribution from issue to merged PR.</p>
        <p className="journey-notice">Demo catalog: difficulty, time, bounty and sample issue ideas are illustrative. Follow the live GitHub issue link for current issues. No bounties are offered through this directory.</p>
      </header>

      <section className="journey-filter-panel" aria-label="Project search and filters">
        <label className="journey-search">
          <Search size={18} aria-hidden="true" />
          <span className="sr-only">Search projects, organizations, technologies, or keywords</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search projects, organizations, technologies…" />
        </label>
        <div className="journey-filters">
          <label>Difficulty
            <select value={difficulty} onChange={(event) => setDifficulty(event.target.value)}>
              <option value="all">Any difficulty</option><option>Beginner</option><option>Intermediate</option><option>Advanced</option>
            </select>
          </label>
          <label>Tech stack
            <select value={stack} onChange={(event) => setStack(event.target.value)}>
              <option value="all">Any technology</option>{stacks.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <label>Issue label
            <select value={label} onChange={(event) => setLabel(event.target.value)}>
              <option value="all">Any label</option><option value="good-first-issue">Good first issue</option><option value="help-wanted">Help wanted</option>
            </select>
          </label>
          <label>Estimated time
            <select value={time} onChange={(event) => setTime(event.target.value)}>
              <option value="all">Any duration</option><option value="1">Up to 1 hour</option><option value="3">Up to 3 hours</option><option value="more">Over 3 hours</option>
            </select>
          </label>
          <label>Bounty
            <select value={bounty} onChange={(event) => setBounty(event.target.value)}>
              <option value="all">Paid or unpaid</option><option value="paid">Paid</option><option value="unpaid">Unpaid</option>
            </select>
          </label>
          <label className="journey-checkbox"><input type="checkbox" checked={beginnerFriendly} onChange={(event) => setBeginnerFriendly(event.target.checked)} /> Beginner-friendly</label>
        </div>
        <p className="journey-results-count"><SlidersHorizontal size={15} aria-hidden="true" /> {filteredProjects.length} projects</p>
      </section>

      {loading ? (
        <div className="journey-empty" role="status">Loading project catalog…</div>
      ) : filteredProjects.length === 0 ? (
        <div className="journey-empty" role="status">No projects match those filters. Try broadening your search.</div>
      ) : (
        <div className="journey-project-grid">
          {filteredProjects.map((project) => {
            const projectIndex = projectsData.indexOf(project);
            const isBeginner = projectIndex % 2 === 0;
            const issueSearch = `https://github.com/Pratyush-Panda-2006/CAREERFORGE/issues?q=is%3Aissue+is%3Aopen+${encodeURIComponent(project.id)}`;
            return (
              <article className="journey-project-card" key={project.id}>
                <div className="journey-card-top">
                  <span className="journey-category">{project.categoryLabel}</span>
                  <span className="journey-demo-tag">Demo metadata</span>
                </div>
                <h2><Code2 size={20} aria-hidden="true" />{project.title.replace('showcase/', '')}</h2>
                <p className="journey-project-org">Pratyush-Panda-2006 · CAREERFORGE</p>
                <p className="journey-card-description">{project.description}</p>
                <div className="journey-tags">{project.tags.map((item) => <span key={item}><Tag size={11} aria-hidden="true" />{item}</span>)}</div>
                <div className="journey-card-meta">
                  <span>{difficultyFor(projectIndex)}{isBeginner ? ' · Beginner-friendly' : ''}</span>
                  <span>Estimated time: {[1, 3, 6][projectIndex % 3]}h · Demo</span>
                  <span>Open issues (Demo Data): {project.activeIssuesCount}</span>
                  <span>No bounty · rewards not configured</span>
                </div>
                <div className="journey-card-actions">
                  <Link className="journey-button journey-button-primary" to={`/projects/${project.id}`}>View Project <ExternalLink size={15} /></Link>
                  <a className="journey-button journey-button-secondary" href={issueSearch} target="_blank" rel="noreferrer">Live GitHub issues <ExternalLink size={15} /></a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
