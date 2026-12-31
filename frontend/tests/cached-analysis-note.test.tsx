import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CachedAnalysisNote } from '@/components/map/cached-analysis-note';
import type { RepoSummary } from '@/types/ditto';

function repoWith(indexedAt: string): RepoSummary {
  return {
    id: 'repo-1',
    owner: 'acme',
    name: 'widgets',
    commit: 'abc1234',
    indexedAt,
  };
}

function setRestrictedMode(value: string | undefined) {
  vi.stubEnv('RESTRICTED_MODE', value);
  vi.stubEnv('NEXT_PUBLIC_RESTRICTED_MODE', undefined);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('CachedAnalysisNote', () => {
  it('renders the note in restricted mode', () => {
    setRestrictedMode('true');
    const { container } = render(<CachedAnalysisNote repo={repoWith('2026-03-05T12:00:00Z')} />);

    expect(container).not.toBeEmptyDOMElement();
    expect(screen.getByText(/re-analysis is disabled on the hosted demo to conserve credits/i)).toBeInTheDocument();
  });

  it('renders nothing at all outside restricted mode', () => {
    setRestrictedMode('false');
    const { container } = render(<CachedAnalysisNote repo={repoWith('2026-03-05T12:00:00Z')} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('formats the indexed date as an en-GB day month year', () => {
    setRestrictedMode('true');
    render(<CachedAnalysisNote repo={repoWith('2026-03-05T12:00:00Z')} />);

    expect(screen.getByText('05 Mar 2026')).toBeInTheDocument();
  });

  it('prints the UTC date for a timestamp a positive-offset zone would roll over', () => {
    setRestrictedMode('true');
    const originalTz = process.env.TZ;
    // In UTC+14, 2026-03-05T23:30Z is already 06 Mar 2026 locally.
    process.env.TZ = 'Pacific/Kiritimati';
    try {
      render(<CachedAnalysisNote repo={repoWith('2026-03-05T23:30:00Z')} />);

      expect(screen.getByText('05 Mar 2026')).toBeInTheDocument();
    } finally {
      if (originalTz === undefined) delete process.env.TZ;
      else process.env.TZ = originalTz;
    }
  });

  it('falls back to the raw string when the timestamp is not a date', () => {
    setRestrictedMode('true');
    render(<CachedAnalysisNote repo={repoWith('not-a-date')} />);

    expect(screen.getByText('not-a-date')).toBeInTheDocument();
    expect(screen.queryByText('Invalid Date')).not.toBeInTheDocument();
  });
});
