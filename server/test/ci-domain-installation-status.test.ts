import { describe, expect, it } from 'vitest';
import { nextInstallationStatus } from '../src/modules/ci/domain/installation-status.js';

describe('nextInstallationStatus', () => {
  /** AC-79: the workflow on the default branch wins over every other fact. */
  it('AC-79 is active when the workflow exists on the default branch', () => {
    expect(nextInstallationStatus({ previous: 'pending', workflowOnDefault: true, prOpen: true })).toBe('active');
    expect(nextInstallationStatus({ previous: 'closed', workflowOnDefault: true, prOpen: false })).toBe('active');
  });

  /** AC-79: no workflow but an open PR is pending, whatever the previous status. */
  it('AC-79 is pending while the PR is open', () => {
    expect(nextInstallationStatus({ previous: 'active', workflowOnDefault: false, prOpen: true })).toBe('pending');
  });

  /** AC-79: a previously active installation without workflow and PR is removed. */
  it('AC-79 is removed when it was active and the workflow is gone', () => {
    expect(nextInstallationStatus({ previous: 'active', workflowOnDefault: false, prOpen: false })).toBe('removed');
  });

  /** AC-79: otherwise it is closed. */
  it('AC-79 is closed otherwise', () => {
    expect(nextInstallationStatus({ previous: 'pending', workflowOnDefault: false, prOpen: false })).toBe('closed');
    expect(nextInstallationStatus({ previous: 'removed', workflowOnDefault: false, prOpen: false })).toBe('closed');
  });
});
