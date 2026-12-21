import { describe, expect, it } from 'vitest';

import { isPartialAnalysis } from '@/components/map/truncation-notice';
import { type RepoStats } from '@/types/ditto';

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
  functionsTotal: 2654,
  functionsAnalyzed: 2654,
  ...overrides,
});

describe('isPartialAnalysis', () => {
  it('returns true when the live pipeline analyzed fewer functions than the index found', () => {
    expect(isPartialAnalysis(stats({ functionsAnalyzed: 100 }))).toBe(true);
  });

  it('returns false when the full repository was analyzed', () => {
    expect(
      isPartialAnalysis(stats({ functionsAnalyzed: 2654, functionsTotal: 2654 })),
    ).toBe(false);
  });

  it('returns false for legacy repositories reporting 0 of 0 functions', () => {
    expect(
      isPartialAnalysis(stats({ functionsAnalyzed: 0, functionsTotal: 0 })),
    ).toBe(false);
  });

  it('does not claim partial analysis when no functions were analyzed', () => {
    expect(
      isPartialAnalysis(stats({ functionsAnalyzed: 0, functionsTotal: 2654 })),
    ).toBe(false);
  });

  it('returns false when the total is zero but the analyzed count is positive', () => {
    expect(
      isPartialAnalysis(stats({ functionsAnalyzed: 1, functionsTotal: 0 })),
    ).toBe(false);
  });

  it('returns false for a negative analyzed count', () => {
    expect(
      isPartialAnalysis(stats({ functionsAnalyzed: -1, functionsTotal: 2654 })),
    ).toBe(false);
  });

  it('returns false for a negative total', () => {
    expect(
      isPartialAnalysis(stats({ functionsAnalyzed: 10, functionsTotal: -1 })),
    ).toBe(false);
  });

  it('returns false when the analyzed count exceeds the total', () => {
    expect(
      isPartialAnalysis(stats({ functionsAnalyzed: 2655, functionsTotal: 2654 })),
    ).toBe(false);
  });
});
