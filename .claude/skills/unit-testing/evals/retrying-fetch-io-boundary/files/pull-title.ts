import { isDraftTitle, normalizeTitle } from './format.js';

export interface PullTitle {
  number: number;
  title: string;
  draft: boolean;
}

export interface FetchPullTitleOptions {
  retries?: number;
  baseDelayMs?: number;
}

export class GitHubHttpError extends Error {
  constructor(readonly status: number) {
    super(`GitHub responded with ${status}`);
    this.name = 'GitHubHttpError';
  }
}

export async function fetchPullTitle(
  owner: string,
  repo: string,
  number: number,
  opts: FetchPullTitleOptions = {},
): Promise<PullTitle> {
  const retries = opts.retries ?? 2;
  const baseDelayMs = opts.baseDelayMs ?? 500;
  const url = `https://api.github.com/repos/${owner}/${repo}/pulls/${number}`;

  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { accept: 'application/vnd.github+json' } });
    if (res.ok) {
      const body = (await res.json()) as { number: number; title: string; draft?: boolean };
      return {
        number: body.number,
        title: normalizeTitle(body.title),
        draft: Boolean(body.draft) || isDraftTitle(body.title),
      };
    }
    if (res.status < 500 || attempt >= retries) {
      throw new GitHubHttpError(res.status);
    }
    await new Promise((resolve) => setTimeout(resolve, baseDelayMs * 2 ** attempt));
  }
}
