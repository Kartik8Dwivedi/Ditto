import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DittoScore, scoreBand } from '@/components/map/ditto-score';

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
});

const GLOW_CLASS: Record<string, string> = {
  Healthy: 'bg-success',
  'Needs Consolidation': 'bg-warn',
  'High Duplication Risk': 'bg-danger',
};

const PILL_CLASS: Record<string, string> = {
  Healthy: 'text-success',
  'Needs Consolidation': 'text-warn',
  'High Duplication Risk': 'text-danger',
};

const PILL_CLASSES: Record<string, string> = {
  Healthy: 'bg-success-bg/25 border-success-line text-success',
  'Needs Consolidation': 'bg-warn-bg/25 border-warn-line text-warn',
  'High Duplication Risk': 'bg-danger-bg/25 border-danger-line text-danger',
};

function glowOf(container: HTMLElement): HTMLElement {
  const glow = Array.from(container.querySelectorAll('div')).find((element) =>
    element.className.includes('opacity-[0.06]'),
  );
  if (!glow) throw new Error('expected the glowing background element');
  return glow;
}

function bandFromTokens(element: HTMLElement, tokens: Record<string, string>): string | undefined {
  const classes = element.className.split(/\s+/);
  return Object.entries(tokens).find(([, token]) => classes.includes(token))?.[0];
}

describe('scoreBand', () => {
  it('treats 80 as Healthy and 79 as not', () => {
    expect(scoreBand(80).note).toBe('Healthy');
    expect(scoreBand(79).note).toBe('Needs Consolidation');
  });

  it('treats 50 as Needs Consolidation and 49 as not', () => {
    expect(scoreBand(50).note).toBe('Needs Consolidation');
    expect(scoreBand(49).note).toBe('High Duplication Risk');
  });

  it.each([
    [100, 'Healthy'],
    [80, 'Healthy'],
    [79, 'Needs Consolidation'],
    [50, 'Needs Consolidation'],
    [49, 'High Duplication Risk'],
    [0, 'High Duplication Risk'],
  ])('returns the full pill class set for score %i', (score, note) => {
    expect(scoreBand(score).note).toBe(note);
    expect(scoreBand(score).pill).toBe(PILL_CLASSES[note]);
  });
});

describe('DittoScore', () => {
  it.each([
    [100, 'Healthy'],
    [80, 'Healthy'],
    [79, 'Needs Consolidation'],
    [50, 'Needs Consolidation'],
    [49, 'High Duplication Risk'],
    [0, 'High Duplication Risk'],
  ])('shows the band for score %i with matching pill and progressbar values', (score, note) => {
    const { container } = render(<DittoScore score={score} />);

    expect(screen.getByText(note)).toBeInTheDocument();

    const progressbar = screen.getByRole('progressbar');
    expect(progressbar).toHaveAttribute('aria-valuenow', String(score));
    expect(progressbar).toHaveAttribute('aria-valuemin', '0');
    expect(progressbar).toHaveAttribute('aria-valuemax', '100');
    expect(glowOf(container)).toBeInTheDocument();
  });

  it.each([85, 80, 65, 50, 30, 0])(
    'keeps the glow and the pill in the same band as scoreBand for score %i',
    (score) => {
      const { container } = render(<DittoScore score={score} />);
      const note = scoreBand(score).note;
      const pill = screen.getByText(note);

      expect(bandFromTokens(glowOf(container), GLOW_CLASS)).toBe(note);
      expect(bandFromTokens(pill, PILL_CLASS)).toBe(note);
      expect(pill.className).toContain(PILL_CLASSES[note]);
    },
  );
});
