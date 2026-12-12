import { describe, it, expect } from 'vitest';

import { findCandidateClusters } from '../src/Services/cluster.service.js';

/** A unit vector at `angle` radians, padded out so it looks like an embedding. */
const vectorAt = (angle: number): number[] => [Math.cos(angle), Math.sin(angle), 0];

/** Create a clusterable function with given overrides. */
const makeFn = (overrides: Partial<{
  embedding: number[];
  id: string;
}>) => ({
  embedding: overrides.embedding ?? vectorAt(0),
  arity: 1,
  isPure: true,
  inputs: ['string'],
  outputs: ['string'],
  language: 'ts' as const,
  id: overrides.id ?? 'default',
});

describe('cluster equivalence - input order independence', () => {
  it('shuffled input order produces the same clusters when ties are present', () => {
    const functions = [
      makeFn({ id: 'f1', embedding: vectorAt(0) }),
      makeFn({ id: 'f2', embedding: vectorAt(0.05) }),
      makeFn({ id: 'f3', embedding: vectorAt(0.1) }),
      makeFn({ id: 'f4', embedding: vectorAt(0.15) }),
      makeFn({ id: 'f5', embedding: vectorAt(0.2) }),
    ];

    const clusters1 = findCandidateClusters(functions);

    // Deterministic reorder: reverse the array
    const reversed = [...functions].reverse();
    const clusters2 = findCandidateClusters(reversed);

    // Each cluster from the first run should have a matching cluster in the second
    for (const cluster of clusters1) {
      const reversedCluster = clusters2.find((c) =>
        c.memberIds.sort().join() === cluster.memberIds.sort().join()
      );
      expect(reversedCluster).toBeDefined();
      expect(reversedCluster?.cohesion).toBe(cluster.cohesion);
    }
    expect(clusters1).toHaveLength(clusters2.length);
  });

  it('same set of functions with different order produces identical cluster member IDs', () => {
    const functions = [
      makeFn({ id: 'a', embedding: vectorAt(0) }),
      makeFn({ id: 'b', embedding: vectorAt(0.05) }),
      makeFn({ id: 'c', embedding: vectorAt(0.1) }),
      makeFn({ id: 'd', embedding: vectorAt(0.15) }),
    ];

    const clusters1 = findCandidateClusters(functions);

    // Deterministic reorder: reverse the array
    const reversed = [...functions].reverse();

    const clusters2 = findCandidateClusters(reversed);

    expect(clusters1).toHaveLength(clusters2.length);
    for (const cluster1 of clusters1) {
      const match = clusters2.find((cluster2) =>
        cluster2.memberIds.sort().join() === cluster1.memberIds.sort().join()
      );
      expect(match).toBeDefined();
      expect(match?.cohesion).toBeCloseTo(cluster1.cohesion);
    }
  });
});
