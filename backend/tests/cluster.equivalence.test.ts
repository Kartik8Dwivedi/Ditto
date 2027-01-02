import { describe, it, expect } from 'vitest';
import { findCandidateClusters as optimised } from '../src/Services/cluster.service.js';
import { findCandidateClusters as baseline } from './reference/baseline.cluster.js';
import type { ClusterableFunction } from '../src/Services/cluster.service.js';

// The #164 stress test uses four vectors for every size from 4 through 260.
const sizes = Array.from({ length: 257 }, (_, i) => i + 4);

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

const shuffled = <T>(values: T[], seed: number): T[] => {
  const input = [...values];
  const rnd = rng(seed);
  for (let i = input.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [input[i], input[j]] = [input[j], input[i]];
  }
  return input;
};

const member = (id: string, embedding: number[]): ClusterableFunction => ({
  id,
  embedding,
  arity: 1,
  isPure: true,
  inputs: ['string'],
  outputs: ['string'],
  language: 'ts',
});

describe('clustering tie-breaks', () => {
  it('selects the same pair in all six permutations of an exact tie', () => {
    // AB = BC = 0.8, AC = 0.28. The remaining mean is 0.54, so only one pair survives.
    const a = { ...member('z', [4, 3]), file: 'a.ts' };
    const b = { ...member('y', [5, 0]), file: 'b.ts' };
    const c = { ...member('x', [4, -3]), file: 'c.ts' };
    for (const order of [
      [a, b, c],
      [c, b, a],
      [a, c, b],
      [b, a, c],
      [b, c, a],
      [c, a, b],
    ]) {
      const before = [...order];
      expect(optimised(order).map((group) => group.memberIds)).toEqual([['y', 'x']]);
      expect(order).toEqual(before);
    }
  });

  it('keeps the same eight copies after reindexing assigns new ids', () => {
    const copies = Array.from({ length: 9 }, (_, i) => ({
      ...member(String(i), [1, 0]),
      source: { file: 'same.ts', startLine: i + 1, bodyHash: 'same-body', name: 'copy' },
    }));
    const reindexed = copies.toReversed().map((fn, i) => ({ ...fn, id: `new-${i}` }));
    for (const input of [copies, reindexed]) {
      const lines = new Map(input.map((fn) => [fn.id, fn.source.startLine]));
      expect(optimised(input).map((group) => group.memberIds.map((id) => lines.get(id)))).toEqual([
        [2, 3, 4, 5, 6, 7, 8, 9],
      ]);
    }
  });

  it('resolves source collisions by hash, then name, then id', () => {
    const sameLine = (id: string, bodyHash: string, name: string) => ({
      ...member(id, [1, 0]),
      source: { file: 'a.ts', startLine: 1, bodyHash, name },
    });
    const functions = [
      sameLine('c', 'bb', 'f'),
      sameLine('a', 'bb', 'g'),
      sameLine('b', 'bb', 'f'),
      sameLine('d', 'aa', 'g'),
    ];
    expect(optimised(functions)[0].memberIds).toEqual(['d', 'b', 'c', 'a']);
  });

  it('keeps the same candidate at the cap when priority and cohesion tie', () => {
    const functions = [
      member('a', [1, 0]),
      member('b', [1, 0]),
      member('c', [0, 1]),
      member('d', [0, 1]),
    ];
    for (const input of [functions, functions.toReversed()]) {
      expect(optimised(input, { maxClusters: 1 }).map((group) => group.memberIds)).toEqual([
        ['a', 'b'],
      ]);
    }
  });

  it.each([0, 1e-12, 1e-9, 1e-6, 1e-3, 1e-1])(
    'keeps near-duplicate families stable at jitter %s',
    (jitter) => {
      const rnd = rng(42);
      const functions = Array.from({ length: 24 }, (_, i) => {
        const angle = ((i % 2) * Math.PI) / 2 + (rnd() - 0.5) * jitter;
        return member(`fn-${i}`, [Math.cos(angle), Math.sin(angle)]);
      });
      const expected = optimised(functions);
      expect(expected.length).toBeGreaterThan(0);
      expect(optimised(shuffled(functions, 12345))).toEqual(expected);
    }
  );
});

describe('equivalence with the frozen algorithm in canonical order', () => {
  it.each(sizes)('matches the reference after shuffling n=%i', (n) => {
    const input = corpus(n);
    const result = optimised(input);
    expect(optimised(shuffled(input, 12345 + n))).toEqual(result);

    // Each fixture file is unique. Give only the historical algorithm the intended
    // source order, independently of the production comparator.
    const ordered = input.toSorted((a, b) => a.file!.localeCompare(b.file!, 'en-US'));
    expect(result).toEqual(baseline(ordered));
  });
});
