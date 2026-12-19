import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { main, resolvePostAs } from './index.js';

describe('resolvePostAs', () => {
  it('AC-24: accepts the three modes and falls back to github_review for anything else', () => {
    expect(resolvePostAs('github_review')).toBe('github_review');
    expect(resolvePostAs('pr_comment')).toBe('pr_comment');
    expect(resolvePostAs('none')).toBe('none');
    expect(resolvePostAs('bogus')).toBe('github_review');
    expect(resolvePostAs(undefined)).toBe('github_review');
  });
});

describe('main (AC-73 secret canary)', () => {
  const canary = 'sk-or-CANARY-main-9876543210';
  const ghCanary = 'ghp_CANARY_main_zyx';
  let dir: string;
  let out: string[];

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'devdigest-runner-main-'));
    mkdirSync(path.join(dir, 'agents'), { recursive: true });
    writeFileSync(
      path.join(dir, 'agents', 'a.yaml'),
      'name: "A"\nprovider: "openrouter"\nmodel: "m"\nsystem_prompt: "p"\nskills: []\nstrategy: "single-pass"\nci_fail_on: "critical"\n',
    );
    writeFileSync(
      path.join(dir, 'event.json'),
      JSON.stringify({ pull_request: { number: 1, title: 't', body: 'b', head: { sha: 'b'.repeat(40) } } }),
    );
    out = [];
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void out.push(a.join(' ')));
    vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void out.push(a.join(' ')));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(`upstream echoed ${canary} and ${ghCanary}`, { status: 500 })),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    rmSync(dir, { recursive: true, force: true });
  });

  it('AC-73: neither the result file nor stdout/stderr contain the secret values when the GitHub call fails', async () => {
    const resultPath = path.join(dir, 'result.json');
    const code = await main({
      DEVDIGEST_DIR: dir,
      DEVDIGEST_RESULT_PATH: resultPath,
      DEVDIGEST_POST_AS: 'none',
      OPENROUTER_API_KEY: canary,
      GITHUB_TOKEN: ghCanary,
      GITHUB_REPOSITORY: 'acme/widgets',
      GITHUB_REPOSITORY_ID: '1',
      GITHUB_RUN_ID: '2',
      GITHUB_RUN_ATTEMPT: '1',
      GITHUB_EVENT_PATH: path.join(dir, 'event.json'),
    });

    expect(code).toBe(1);
    const logged = out.join('\n');
    expect(logged).toContain('FAILED');
    expect(logged).not.toContain(canary);
    expect(logged).not.toContain(ghCanary);
    if (existsSync(resultPath)) {
      expect(readFileSync(resultPath, 'utf8')).not.toContain(canary);
    }
  });
});
