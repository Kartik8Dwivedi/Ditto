import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TruthBadge } from '@/components/cluster/truth-badge';

const SUCCESS_TONE = ['bg-success-bg', 'text-success', 'border-success-line'];
const WARN_TONE = ['bg-warn-bg', 'text-warn', 'border-warn-line'];

function badgeLabel() {
  return screen.getByRole('tooltip').previousElementSibling?.textContent;
}

function classesIn(container: HTMLElement): Set<string> {
  const classes = new Set<string>();
  for (const el of [container, ...container.querySelectorAll('*')]) {
    el.classList.forEach((c) => classes.add(c));
  }
  return classes;
}

describe('TruthBadge', () => {
  it('labels executed output and says the functions were run', () => {
    render(<TruthBadge executed />);

    expect(screen.getByText('Executed')).toBeInTheDocument();
    expect(screen.getByRole('tooltip')).toHaveTextContent(/actually run/i);
  });

  it('labels predicted output and says it is not proof', () => {
    render(<TruthBadge executed={false} />);

    expect(screen.getByText(/predicted/i, { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByRole('tooltip')).toHaveTextContent(/not proof/i);
    expect(screen.getByRole('tooltip')).not.toHaveTextContent(/actually run/i);
  });

  it('never gives predicted output the success tone', () => {
    const { container } = render(<TruthBadge executed={false} />);
    const classes = classesIn(container);

    for (const cls of SUCCESS_TONE) expect(classes.has(cls)).toBe(false);
    for (const cls of WARN_TONE) expect(classes.has(cls)).toBe(true);
  });

  it('gives executed output the success tone and not the warn tone', () => {
    const { container } = render(<TruthBadge executed />);
    const classes = classesIn(container);

    for (const cls of SUCCESS_TONE) expect(classes.has(cls)).toBe(true);
    expect(classes.has('bg-warn-bg')).toBe(false);
  });

  it('does not share a label between the two states', () => {
    const executed = render(<TruthBadge executed />);
    const executedLabel = badgeLabel();
    executed.unmount();

    render(<TruthBadge executed={false} />);
    const predictedLabel = badgeLabel();

    expect(executedLabel).toBeTruthy();
    expect(predictedLabel).toBeTruthy();
    expect(executedLabel).not.toBe(predictedLabel);
  });
});
