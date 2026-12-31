import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CodeBlock } from '@/components/ui/code-block';

function gutterNumbers(container: HTMLElement): string[] {
  return [...container.querySelectorAll('span[aria-hidden="true"]')].map(
    (span) => span.textContent ?? '',
  );
}

function lines(count: number): string {
  return Array.from({ length: count }, (_, index) => `line ${index + 1}`).join('\n');
}

describe('CodeBlock', () => {
  it('numbers the gutter from startLine, not from 1', () => {
    const { container } = render(
      <CodeBlock code={'const total = price * count;\nreturn total;'} startLine={329} />,
    );

    expect(gutterNumbers(container)).toEqual(['329', '330']);
  });

  it('defaults the gutter to 1 when startLine is not given', () => {
    const { container } = render(<CodeBlock code={'first\nsecond'} />);

    expect(gutterNumbers(container)).toEqual(['1', '2']);
  });

  it('does not add a phantom row for a single trailing newline', () => {
    const { container } = render(<CodeBlock code={'first\nsecond\n'} startLine={41} />);

    expect(gutterNumbers(container)).toEqual(['41', '42']);
  });

  it('shows every line and no expand control at 20 lines', () => {
    const { container } = render(<CodeBlock code={lines(20)} />);

    expect(gutterNumbers(container)).toHaveLength(20);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('collapses past 20 lines and expands on request', () => {
    const { container } = render(<CodeBlock code={lines(23)} startLine={100} />);

    expect(gutterNumbers(container)).toHaveLength(20);
    expect(gutterNumbers(container)[19]).toBe('119');

    const toggle = screen.getByRole('button', { name: 'Show full function' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);

    expect(gutterNumbers(container)).toHaveLength(23);
    expect(gutterNumbers(container)[22]).toBe('122');
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Show less' }));
    expect(gutterNumbers(container)).toHaveLength(20);
  });

  it('reserves gutter width for the last line number, not the first', () => {
    const { container } = render(<CodeBlock code={lines(5)} startLine={98} />);

    const gutter = [...container.querySelectorAll<HTMLElement>('span[aria-hidden="true"]')];
    expect(gutter.map((span) => span.textContent)).toEqual(['98', '99', '100', '101', '102']);
    for (const span of gutter) {
      expect(span.style.width).toBe('3ch');
    }
  });
});
