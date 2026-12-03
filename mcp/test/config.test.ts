import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

describe('loadConfig', () => {
  it('uses the defaults for an empty environment', () => {
    const { config, warnings } = loadConfig({});
    expect(config).toEqual({ apiUrl: 'http://localhost:3001', webUrl: 'http://localhost:3000', runTimeoutMs: 600_000 });
    expect(warnings).toEqual([]);
  });

  it('reads and normalises the URLs', () => {
    const { config } = loadConfig({
      DEVDIGEST_API_URL: ' http://127.0.0.1:3101/// ',
      DEVDIGEST_WEB_URL: 'https://studio.local:3100/',
    });
    expect(config.apiUrl).toBe('http://127.0.0.1:3101');
    expect(config.webUrl).toBe('https://studio.local:3100');
  });

  it('falls back with a warning for non-http(s) or invalid URLs', () => {
    for (const bad of ['ftp://x.y', 'localhost:3001', 'not a url', 'file:///etc/passwd', 'javascript:alert(1)']) {
      const { config, warnings } = loadConfig({ DEVDIGEST_API_URL: bad });
      expect(config.apiUrl).toBe('http://localhost:3001');
      expect(warnings.join(' ')).toContain('DEVDIGEST_API_URL');
    }
  });

  it('accepts a budget inside the range', () => {
    expect(loadConfig({ DEVDIGEST_MCP_RUN_TIMEOUT_MS: '120000' }).config.runTimeoutMs).toBe(120_000);
  });

  it('clamps an out-of-range budget with a warning', () => {
    const low = loadConfig({ DEVDIGEST_MCP_RUN_TIMEOUT_MS: '5' });
    expect(low.config.runTimeoutMs).toBe(10_000);
    expect(low.warnings).toHaveLength(1);
    const high = loadConfig({ DEVDIGEST_MCP_RUN_TIMEOUT_MS: '99999999' });
    expect(high.config.runTimeoutMs).toBe(1_500_000);
    expect(high.warnings).toHaveLength(1);
  });

  it('uses the default budget with a warning for a non-numeric value', () => {
    for (const bad of ['abc', '-5', '1.5', '1e6']) {
      const { config, warnings } = loadConfig({ DEVDIGEST_MCP_RUN_TIMEOUT_MS: bad });
      expect(config.runTimeoutMs).toBe(600_000);
      expect(warnings).toHaveLength(1);
    }
  });

  it('treats blank values as unset', () => {
    const { config, warnings } = loadConfig({ DEVDIGEST_API_URL: '  ', DEVDIGEST_MCP_RUN_TIMEOUT_MS: '' });
    expect(config.apiUrl).toBe('http://localhost:3001');
    expect(warnings).toEqual([]);
  });
});
