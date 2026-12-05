import { describe, it, expect } from 'vitest';
import { logStartupWarnings } from '../src/app';
import { loadConfig, parseContextFolders, DEFAULT_CONTEXT_FOLDERS } from '../src/platform/config';

const DEFAULTS = [...DEFAULT_CONTEXT_FOLDERS];

describe('parseContextFolders', () => {
  it('returns the default without a warning when unset (AC-10)', () => {
    expect(parseContextFolders(undefined)).toEqual({ folders: DEFAULTS, warning: null });
  });

  it.each(['', ' , ,, ', ','])('falls back with a warning for empty value %j (AC-84)', (raw) => {
    const r = parseContextFolders(raw);
    expect(r.folders).toEqual(DEFAULTS);
    expect(r.warning).toBeTruthy();
  });

  it.each(['docs,../x', 'a/b', 'a\\b', '..'])('falls back with a warning for %j (AC-84)', (raw) => {
    const r = parseContextFolders(raw);
    expect(r.folders).toEqual(DEFAULTS);
    expect(r.warning).toContain('PROJECT_CONTEXT_FOLDERS');
  });

  it('trims and dedupes case-insensitively, keeping the first spelling', () => {
    expect(parseContextFolders(' Docs , specs , docs ')).toEqual({
      folders: ['Docs', 'specs'],
      warning: null,
    });
  });

  it('is wired into loadConfig', () => {
    const cfg = loadConfig({ PROJECT_CONTEXT_FOLDERS: '../x' } as NodeJS.ProcessEnv);
    expect(cfg.contextFolders).toEqual(DEFAULTS);
    expect(cfg.contextFoldersWarning).toBeTruthy();
    const ok = loadConfig({} as NodeJS.ProcessEnv);
    expect(ok.contextFolders).toEqual(DEFAULTS);
    expect(ok.contextFoldersWarning).toBeNull();
  });
});

describe('logStartupWarnings', () => {
  it('logs exactly one warning for an invalid PROJECT_CONTEXT_FOLDERS (AC-84)', () => {
    const calls: { obj: object; msg: string }[] = [];
    const cfg = loadConfig({ PROJECT_CONTEXT_FOLDERS: '../x' } as NodeJS.ProcessEnv);
    logStartupWarnings({ warn: (obj, msg) => void calls.push({ obj, msg }) }, cfg);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.msg).toContain('PROJECT_CONTEXT_FOLDERS');
    expect(calls[0]!.obj).toEqual({ folders: DEFAULTS });
  });

  it('does not log when the value is valid or unset', () => {
    const calls: unknown[] = [];
    const log = { warn: () => void calls.push(1) };
    logStartupWarnings(log, loadConfig({} as NodeJS.ProcessEnv));
    logStartupWarnings(log, loadConfig({ PROJECT_CONTEXT_FOLDERS: 'docs' } as NodeJS.ProcessEnv));
    expect(calls).toHaveLength(0);
  });
});
