import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import PrPage from '@/app/pr/[id]/page';
import { fetchPrAnalysis } from '@/services/ditto.api';
import type { PrAnalysis, PrFinding } from '@/types/ditto';

vi.mock('@/services/ditto.api', () => ({
  fetchPrAnalysis: vi.fn(),
  DittoApiError: class extends Error {},
}));
vi.mock('@/components/map/repo-header', () => ({ RepoHeader: () => null }));

const novel = (name: string): PrFinding => ({
  newFunction: { name, file: `src/${name}.ts`, startLine: 1, endLine: 5 },
  match: null,
  verdict: 'novel',
  similarity: 0,
  confidence: 0,
  usedBy: [],
  divergence: null,
  proof: 'none',
});

const unevaluated = (name: string): PrFinding => ({
  ...novel(name),
  unevaluated: true,
  unevaluatedReason: 'could not fingerprint this function',
});

const suspected = (name: string): PrFinding => ({
  ...novel(name),
  match: { name: 'existing', file: 'src/existing.ts', startLine: 1, endLine: 5 },
  verdict: 'duplicate',
  proof: 'suspected',
});

/** The page is an async Server Component, so await it and render what it returns. */
async function renderPage(findings: PrFinding[]) {
  const analysis: PrAnalysis = {
    id: 'pa-1',
    owner: 'o',
    name: 'r',
    prNumber: 7,
    headSha: 'a'.repeat(40),
    baseSha: 'b'.repeat(40),
    prUrl: 'https://github.com/o/r/pull/7',
    changedFunctions: findings.length,
    filesTruncated: false,
    unevaluatedFunctions: findings.filter((f) => f.unevaluated).length,
    findings,
    createdAt: '2026-08-06T10:15:00.000Z',
  };
  vi.mocked(fetchPrAnalysis).mockResolvedValue(analysis);
  return render(
    await PrPage({ params: Promise.resolve({ id: 'pa-1' }), searchParams: Promise.resolve({}) }),
  );
}

/** The number shown in front of a chip label, or undefined when there is no such chip. */
const chip = (label: string) => screen.queryByText(label)?.previousElementSibling?.textContent;

describe('PR page', () => {
  beforeEach(() => vi.mocked(fetchPrAnalysis).mockReset());

  it('shows the clean banner when every function was checked and is novel', async () => {
    const { container } = await renderPage([novel('a'), novel('b')]);

    expect(screen.getByText('No reinvented logic found')).toBeInTheDocument();
    expect(container).toHaveTextContent('Every function in this PR is genuinely new.');
    expect(container).toHaveTextContent('2 changed functions analysed for reuse');
    expect(container).not.toHaveTextContent('of 2 changed functions');
    expect(screen.queryByText('Incomplete analysis.')).not.toBeInTheDocument();
    expect(chip('novel')).toBe('2');
    expect(chip('not checked')).toBeUndefined();
  });

  it('does not call the PR clean when a function could not be checked', async () => {
    const { container } = await renderPage([novel('a'), unevaluated('b')]);

    expect(screen.queryByText('No reinvented logic found')).not.toBeInTheDocument();
    expect(container).not.toHaveTextContent('Every function in this PR');
    expect(screen.getByText('Incomplete analysis.')).toBeInTheDocument();
    expect(container).toHaveTextContent('1 of 2 changed functions could not be checked');
    expect(container).toHaveTextContent('1 of 2 changed functions analysed for reuse');
    expect(chip('novel')).toBe('1');
    expect(chip('not checked')).toBe('1');
  });

  it('names an unevaluated function with its reason, without the green card', async () => {
    const { container } = await renderPage([unevaluated('b')]);

    expect(screen.getByRole('heading', { name: 'b' })).toBeInTheDocument();
    expect(screen.getByText('Could not be checked')).toBeInTheDocument();
    expect(container).toHaveTextContent('Ditto could not fingerprint this function, so it was not');
    expect(screen.queryByText('No reinvention found')).not.toBeInTheDocument();
    expect(container).not.toHaveTextContent('Nothing to consolidate');
  });

  it('still flags the unevaluated function next to a duplicate', async () => {
    const { container } = await renderPage([novel('a'), unevaluated('b'), suspected('c')]);

    expect(container).toHaveTextContent('1 of 3 changed functions could not be checked');
    expect([chip('suspected'), chip('not checked'), chip('novel')]).toEqual(['1', '1', '1']);
    const cards = screen.getAllByRole('article').map((card) => card.textContent);
    expect(cards).toHaveLength(3);
    expect(cards[0]).toContain('reinvents existing');
    expect(cards[1]).toContain('Could not be checked');
    expect(cards[2]).toContain('No reinvention found');
  });
});
