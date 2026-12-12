import { describe, expect, it } from 'vitest';

import {
  PROVEN_HELP,
  PROVEN_LABEL,
  SUSPECTED_HELP,
  SUSPECTED_LABEL,
  countProvenDivergences,
  countSuspectedConflicts,
} from '@/lib/repo-metrics';
import { type ClusterSummary, type RepoStats } from '@/types/ditto';

const stats = (overrides: Partial<RepoStats> = {}): RepoStats => ({
  functions: 100,
  files: 20,
  modules: 5,
  semanticDuplicateClusters: 3,
  behavioralConflicts: 4,
  nearDuplicates: 2,
  reusableUtilities: 6,
  suspectedReinvented: 7,
  linesRemovable: 120,
  callSitesUnifiable: 8,
  healthScore: 80,
  functionsTotal: 100,
  functionsAnalyzed: 100,
  ...overrides,
});

const cluster = (overrides: Partial<ClusterSummary> = {}): ClusterSummary => ({
  id: 'cluster-1',
  domain: 'slugify',
  behaviorSummary: 'Normalizes a title into a slug',
  memberCount: 2,
  confidence: 0.9,
  disagreementRisk: 'none',
  hasProvenDivergence: false,
  linesRemovable: 12,
  ...overrides,
});

describe('countSuspectedConflicts', () => {
  it('returns behavioralConflicts and nothing else', () => {
    expect(countSuspectedConflicts(stats({ behavioralConflicts: 4 }))).toBe(4);
  });

  it('does not fall back to the adjacent plausible-sounding fields', () => {
    expect(
      countSuspectedConflicts(
        stats({
          behavioralConflicts: 4,
          semanticDuplicateClusters: 99,
          suspectedReinvented: 88,
        }),
      ),
    ).toBe(4);
  });
});

describe('countProvenDivergences', () => {
  it('returns zero for an empty cluster list', () => {
    expect(countProvenDivergences([])).toBe(0);
  });

  it('returns zero when no cluster has proven divergence', () => {
    expect(countProvenDivergences([cluster(), cluster({ id: 'cluster-2' })])).toBe(0);
  });

  it('counts every cluster when all have proven divergence', () => {
    expect(
      countProvenDivergences([
        cluster({ hasProvenDivergence: true }),
        cluster({ id: 'cluster-2', hasProvenDivergence: true }),
      ]),
    ).toBe(2);
  });

  it('counts only the proven clusters in a mix', () => {
    expect(
      countProvenDivergences([
        cluster({ hasProvenDivergence: true }),
        cluster({ id: 'cluster-2', hasProvenDivergence: false }),
        cluster({ id: 'cluster-3', hasProvenDivergence: true }),
      ]),
    ).toBe(2);
  });
});

describe('the suspected-vs-proven invariant (cline case)', () => {
  it('never reports the suspected count as proven', () => {
    const repoStats = stats({
      behavioralConflicts: 50,
      semanticDuplicateClusters: 30,
      suspectedReinvented: 20,
    });
    const clusters = Array.from({ length: 11 }, (_, i) =>
      cluster({ id: `cluster-${i}`, hasProvenDivergence: true }),
    ).concat(Array.from({ length: 9 }, (_, i) => cluster({ id: `other-${i}` })));

    const suspected = countSuspectedConflicts(repoStats);
    const proven = countProvenDivergences(clusters);

    expect(suspected).toBe(50);
    expect(proven).toBe(11);
    expect(proven).not.toBe(suspected);
  });
});

describe('labels and help copy keep the two ideas distinct', () => {
  it('uses different labels', () => {
    expect(SUSPECTED_LABEL).not.toBe(PROVEN_LABEL);
  });

  it('says suspected is not proof', () => {
    expect(SUSPECTED_HELP.toLowerCase()).toContain('not proof');
  });

  it('says proven was executed', () => {
    expect(PROVEN_HELP.toLowerCase()).toContain('executed');
  });
});
