import { describe, it, expect } from 'vitest';
import { findCandidateClusters as optimised } from '../src/Services/cluster.service.js';
import type { ClusterableFunction } from '../src/Services/cluster.service.js';

const rng = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

const corpus = (n: number, seed = 3): ClusterableFunction[] => {
  const rnd = rng(seed);
  const palette = Array.from({ length: 4 }, () =>
    Array.from({ length: 6 }, () => rnd() * 0.5 + 0.5)
  );
  return Array.from({ length: n }, (_v, i) => ({
    id: `fn-${i}`,
    embedding: [...palette[i % palette.length]],
    arity: i % 3,
    isPure: i % 4 !== 0,
    inputs: i % 2 === 0 ? ['string'] : ['unknown'],
    outputs: i % 5 === 0 ? ['number'] : ['string'],
    file: `src/m${i % 3}/f${i}.ts`,
    language: (i % 7 === 0 ? 'python' : 'ts') as 'ts' | 'python',
  }));
};

describe('clustering is reproducible with stable tie-breaking', () => {
  it('n=122 uses the lowest-index winner for tied merges', () => {
    const functions = corpus(122);
    const expectedTieCluster = [
      'fn-1',
      'fn-13',
      'fn-37',
      'fn-49',
      'fn-61',
      'fn-73',
      'fn-97',
      'fn-109',
    ];
    const clusters = optimised(functions, {});

    expect(optimised(functions, {})).toEqual(clusters);
    expect(
      clusters.some(
        ({ memberIds }) =>
          memberIds.length === expectedTieCluster.length &&
          expectedTieCluster.every((id) => memberIds.includes(id))
      )
    ).toBe(true);
  });

  it('every size from 4 to 260 produces identical results across repeated runs', () => {
    const unstable: number[] = [];
    for (let n = 4; n <= 260; n += 1) {
      const functions = corpus(n);
      if (JSON.stringify(optimised(functions, {})) !== JSON.stringify(optimised(functions, {}))) {
        unstable.push(n);
      }
    }
    expect(unstable).toEqual([]);
  });
});
