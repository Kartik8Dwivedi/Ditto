import { describe, it, expect } from 'vitest';
import { findCandidateClusters as optimised } from '../src/Services/cluster.service.js';
import { findCandidateClusters as baseline } from '../src/Services/__baseline.cluster.js';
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

describe('clustering stays identical after the optimisation', () => {
  it('n=122 produces the same clusters as before', () => {
    expect(optimised(corpus(122), {})).toEqual(baseline(corpus(122), {}));
  });

  it('every size from 4 to 260 produces the same clusters as before', () => {
    const broken: number[] = [];
    for (let n = 4; n <= 260; n += 1) {
      if (JSON.stringify(optimised(corpus(n), {})) !== JSON.stringify(baseline(corpus(n), {}))) {
        broken.push(n);
      }
    }
    expect(broken).toEqual([]);
  });
});
