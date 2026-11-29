export interface TrackedProject {
  startedAt: string;
  issueTitle: string;
  issueUrl: string;
  checklist: boolean[];
}

export interface ContributorJourney {
  trackedProjects: Record<string, TrackedProject>;
  githubUsername: string;
  hideFromLeaderboard: boolean;
}

const STORAGE_KEY = 'careerforge-contributor-journey';
const CHANGE_EVENT = 'careerforge-journey-change';

const emptyJourney = (): ContributorJourney => ({
  trackedProjects: {},
  githubUsername: '',
  hideFromLeaderboard: false,
});

export function getContributorJourney(): ContributorJourney {
  const saved = window.localStorage.getItem(STORAGE_KEY);
  return saved ? JSON.parse(saved) as ContributorJourney : emptyJourney();
}

export function saveContributorJourney(journey: ContributorJourney): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(journey));
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function subscribeToJourneyChanges(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}
