import { describe, it, expect } from 'vitest';

import { byInterestingness, rankRepos, toRanked, type RankedRepo } from '@/lib/repo-ranking';
import type { ClusterSummary, RepoDetail, RepoStats, RepoSummary } from '@/types/ditto';

const repo: RepoSummary = {
  id: 'acme-widgets',
  owner: 'acme',
  name: 'widgets',
  commit: 'abc1234',
  indexedAt: '2026-07-17T09:24:11.000Z',
};

const stats = (overrides: Partial<RepoStats> = {}): RepoStats => ({
  functions: 1200,
  files: 300,
  modules: 40,
  semanticDuplicateClusters: 3,
  behavioralConflicts: 4,
  nearDuplicates: 6,
  reusableUtilities: 12,
  suspectedReinvented: 2,
  linesRemovable: 1500,
  callSitesUnifiable: 9,
  healthScore: 71,
  functionsTotal: 1200,
  functionsAnalyzed: 1200,
  ...overrides,
});

const cluster = (overrides: Partial<ClusterSummary> = {}): ClusterSummary => ({
  id: 'c1',
  domain: 'slugify',
  behaviorSummary: 'Turn a title into a URL slug',
  memberCount: 2,
  confidence: 0.9,
  disagreementRisk: 'none',
  hasProvenDivergence: false,
  linesRemovable: 10,
  ...overrides,
});

const detail = (overrides: Partial<RepoDetail> = {}): RepoDetail => ({
  repo,
  stats: stats(),
  clusters: [cluster()],
  ...overrides,
});

const ranked = (overrides: Partial<RankedRepo> = {}): RankedRepo => ({
  repo,
  stats: stats(),
  provenDivergences: 0,
  ...overrides,
});

describe('byInterestingness', () => {
  it('ranks more proven divergences first', () => {
    const more = ranked({ provenDivergences: 2 });
    const fewer = ranked({ provenDivergences: 0 });
    expect(byInterestingness(more, fewer)).toBeLessThan(0);
    expect(byInterestingness(fewer, more)).toBeGreaterThan(0);
  });

  it('ranks more clusters first when proven divergences tie', () => {
    const more = ranked({ stats: stats({ semanticDuplicateClusters: 5 }) });
    const fewer = ranked({ stats: stats({ semanticDuplicateClusters: 1 }) });
    expect(byInterestingness(more, fewer)).toBeLessThan(0);
    expect(byInterestingness(fewer, more)).toBeGreaterThan(0);
  });

  it('ranks more functions first when proven divergences and clusters tie', () => {
    const more = ranked({ stats: stats({ functions: 2000 }) });
    const fewer = ranked({ stats: stats({ functions: 100 }) });
    expect(byInterestingness(more, fewer)).toBeLessThan(0);
    expect(byInterestingness(fewer, more)).toBeGreaterThan(0);
  });

  it('lets proven divergences beat a higher cluster count', () => {
    const proven = ranked({
      provenDivergences: 1,
      stats: stats({ semanticDuplicateClusters: 0 }),
    });
    const clustered = ranked({
      provenDivergences: 0,
      stats: stats({ semanticDuplicateClusters: 99 }),
    });
    expect(byInterestingness(proven, clustered)).toBeLessThan(0);
  });

  it('lets a higher cluster count beat more functions', () => {
    const clustered = ranked({
      stats: stats({ semanticDuplicateClusters: 1, functions: 0 }),
    });
    const bigger = ranked({
      stats: stats({ semanticDuplicateClusters: 0, functions: 9999 }),
    });
    expect(byInterestingness(clustered, bigger)).toBeLessThan(0);
  });

  it('sinks null-stats repos even when they have more proven divergences', () => {
    const failed = ranked({ stats: null, provenDivergences: 5 });
    const loaded = ranked({ stats: stats(), provenDivergences: 0 });
    expect(byInterestingness(failed, loaded)).toBeGreaterThan(0);
    expect(byInterestingness(loaded, failed)).toBeLessThan(0);
  });

  it('still compares proven divergences when both repos have null stats', () => {
    const more = ranked({ stats: null, provenDivergences: 2 });
    const fewer = ranked({ stats: null, provenDivergences: 0 });
    expect(byInterestingness(more, fewer)).toBeLessThan(0);
    expect(byInterestingness(fewer, more)).toBeGreaterThan(0);
  });

  it('breaks a full tie alphabetically by owner/name so the order never flickers', () => {
    const alpha = ranked({ repo: { ...repo, name: 'alpha' } });
    const widgets = ranked({ repo: { ...repo, name: 'widgets' } });
    expect(byInterestingness(alpha, widgets)).toBeLessThan(0);
    expect(byInterestingness(widgets, alpha)).toBeGreaterThan(0);
  });

  it('returns 0 for identical repos', () => {
    expect(byInterestingness(ranked(), ranked())).toBe(0);
  });
});

describe('rankRepos', () => {
  it('sorts most interesting first across all five levels', () => {
    const entries = [
      ranked({
        repo: { ...repo, name: 'low' },
        stats: stats({ semanticDuplicateClusters: 0, functions: 10 }),
      }),
      ranked({ repo: { ...repo, name: 'top' }, provenDivergences: 3 }),
      ranked({
        repo: { ...repo, name: 'mid' },
        stats: stats({ semanticDuplicateClusters: 9, functions: 5 }),
      }),
      ranked({ repo: { ...repo, name: 'failed' }, stats: null, provenDivergences: 9 }),
    ];
    expect(rankRepos(entries).map((entry) => entry.repo.name)).toEqual([
      'top',
      'mid',
      'low',
      'failed',
    ]);
  });

  it('does not mutate the input array', () => {
    const second = ranked({ repo: { ...repo, name: 'b' }, provenDivergences: 0 });
    const first = ranked({ repo: { ...repo, name: 'a' }, provenDivergences: 1 });
    const entries = [second, first];
    const sorted = rankRepos(entries);
    expect(entries).toEqual([second, first]);
    expect(sorted).not.toBe(entries);
    expect(sorted).toEqual([first, second]);
  });

  it('returns an empty array for an empty input', () => {
    expect(rankRepos([])).toEqual([]);
  });
});

describe('toRanked', () => {
  it('derives proven divergences from clusters', () => {
    const result = toRanked(
      detail({
        clusters: [
          cluster({ id: 'c1', hasProvenDivergence: true }),
          cluster({ id: 'c2', hasProvenDivergence: true }),
          cluster({ id: 'c3', hasProvenDivergence: false }),
        ],
      }),
    );
    expect(result.provenDivergences).toBe(2);
  });

  it('does not read proven divergences from stats.behavioralConflicts', () => {
    const result = toRanked(
      detail({
        stats: stats({ behavioralConflicts: 7 }),
        clusters: [cluster({ hasProvenDivergence: false })],
      }),
    );
    expect(result.provenDivergences).toBe(0);
  });

  it('passes repo and stats through unchanged', () => {
    const input = detail();
    const result = toRanked(input);
    expect(result.repo).toBe(input.repo);
    expect(result.stats).toBe(input.stats);
  });
});
