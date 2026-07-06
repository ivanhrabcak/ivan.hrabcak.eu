export interface Repo {
  name: string;
  description: string | null;
  url: string;
  stars: number;
  language: string | null;
  updatedAt: string;
  note?: string;
}

interface GitHubApiRepo {
  name: string;
  description: string | null;
  html_url: string;
  stargazers_count: number;
  language: string | null;
  pushed_at: string;
  fork: boolean;
  archived: boolean;
}

const GITHUB_USER = 'ivanhrabcak';
const FEATURED_COUNT = 6;

// Repos that live outside the personal account (transferred to an org, or a
// fork of a project worth crediting) but should still be featured — fetched
// individually by full name and merged in below.
const PINNED_REPOS: { fullName: string; note?: string }[] = [
  { fullName: 'EdupageAPI/edupage-api' },
  { fullName: 'ivanhrabcak/spevnikovac-3000' },
  { fullName: 'aydenp/Ultrasound', note: 'Contributor' },
];

// Own repos that should never be auto-featured (e.g. superseded/duplicate projects).
const EXCLUDED_REPOS = new Set(['cdupage']);

// Unauthenticated GitHub API calls are capped at 60/hour, shared across
// anything on the same IP (easy to exhaust during local dev, since dev mode
// re-fetches on every request, or on a CI runner that shares an IP with other
// jobs). Set GITHUB_TOKEN in the build environment (a plain PAT with no
// scopes is enough for public repo reads) to raise that to 5000/hour.
const AUTH_HEADERS: Record<string, string> = {
  Accept: 'application/vnd.github+json',
  ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
};

async function fetchRepo(fullName: string): Promise<GitHubApiRepo | null> {
  const res = await fetch(`https://api.github.com/repos/${fullName}`, {
    headers: AUTH_HEADERS,
  });
  if (!res.ok) {
    console.warn(`GitHub API responded ${res.status} for pinned repo ${fullName}`);
    return null;
  }
  return (await res.json()) as GitHubApiRepo;
}

// Runs at build time only — Astro fetches this once during `astro build`,
// so the deployed page never calls the GitHub API from the browser.
export async function getFeaturedRepos(): Promise<Repo[]> {
  try {
    const res = await fetch(`https://api.github.com/users/${GITHUB_USER}/repos?per_page=100&type=owner`, {
      headers: AUTH_HEADERS,
    });

    if (!res.ok) {
      console.warn(`GitHub API responded ${res.status}, skipping project fetch`);
      return [];
    }

    const pinnedRepos = (
      await Promise.all(
        PINNED_REPOS.map(async ({ fullName, note }) => {
          const repo = await fetchRepo(fullName);
          return repo ? { repo, note } : null;
        }),
      )
    ).filter((r): r is { repo: GitHubApiRepo; note?: string } => r !== null);

    const pinnedNames = new Set(pinnedRepos.map(({ repo }) => repo.name));

    const ownRepos = ((await res.json()) as GitHubApiRepo[])
      .filter(
        (r) => !r.fork && !r.archived && !pinnedNames.has(r.name) && !EXCLUDED_REPOS.has(r.name),
      )
      .sort((a, b) => b.stargazers_count - a.stargazers_count)
      .map((r) => ({ repo: r, note: undefined as string | undefined }));

    // Pinned repos are always featured; remaining slots go to the
    // highest-starred own repos, then the whole set is sorted for display.
    const remainingSlots = Math.max(FEATURED_COUNT - pinnedRepos.length, 0);
    const combined = [...pinnedRepos, ...ownRepos.slice(0, remainingSlots)];

    return combined
      .sort((a, b) => b.repo.stargazers_count - a.repo.stargazers_count)
      .map(({ repo, note }) => ({
        name: repo.name,
        description: repo.description,
        url: repo.html_url,
        stars: repo.stargazers_count,
        language: repo.language,
        updatedAt: repo.pushed_at,
        note,
      }));
  } catch (err) {
    console.warn('Failed to fetch GitHub repos at build time:', err);
    return [];
  }
}
