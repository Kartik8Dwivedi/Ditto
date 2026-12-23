import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CountUp } from '@/components/map/count-up';

interface FrameController {
  request: ReturnType<typeof vi.fn>;
  cancel: ReturnType<typeof vi.fn>;
  pending: () => number;
  step: (now: number) => void;
}

function controlAnimationFrames(): FrameController {
  let nextId = 1;
  const callbacks = new Map<number, FrameRequestCallback>();

  const request = vi.fn((callback: FrameRequestCallback) => {
    const id = nextId++;
    callbacks.set(id, callback);
    return id;
  });
  const cancel = vi.fn((id: number) => {
    callbacks.delete(id);
  });

  vi.stubGlobal('requestAnimationFrame', request);
  vi.stubGlobal('cancelAnimationFrame', cancel);

  return {
    request,
    cancel,
    pending: () => callbacks.size,
    step(now: number) {
      const frame = [...callbacks.entries()];
      callbacks.clear();
      for (const [, callback] of frame) callback(now);
    },
  };
}

function stubReducedMotion(reduced: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query === '(prefers-reduced-motion: reduce)',
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

describe('CountUp', () => {
  it('animates to the final value and formats it', () => {
    const frames = controlAnimationFrames();
    stubReducedMotion(false);

    render(<CountUp value={1234} />);

    expect(screen.getByText('0')).toBeInTheDocument();
    expect(frames.pending()).toBe(1);

    act(() => frames.step(1000));
    expect(screen.getByText('0')).toBeInTheDocument();

    act(() => frames.step(1300));
    expect(screen.getByText('1,080')).toBeInTheDocument();

    act(() => frames.step(1600));
    expect(screen.getByText('1,234')).toBeInTheDocument();
    expect(frames.pending()).toBe(0);
  });

  it('shows the final value on the first frame when reduced motion is preferred', () => {
    const frames = controlAnimationFrames();
    stubReducedMotion(true);

    render(<CountUp value={1234} />);

    expect(screen.getByText('0')).toBeInTheDocument();

    act(() => frames.step(1000));
    expect(screen.getByText('1,234')).toBeInTheDocument();
    expect(frames.pending()).toBe(0);
  });

  it('waits for delayMs before starting the count', () => {
    const frames = controlAnimationFrames();
    stubReducedMotion(false);

    render(<CountUp value={100} delayMs={200} />);

    act(() => frames.step(1000));
    expect(screen.getByText('0')).toBeInTheDocument();

    act(() => frames.step(1100));
    expect(screen.getByText('0')).toBeInTheDocument();

    act(() => frames.step(1200));
    expect(screen.getByText('0')).toBeInTheDocument();

    act(() => frames.step(1500));
    expect(screen.getByText('88')).toBeInTheDocument();

    act(() => frames.step(1800));
    expect(screen.getByText('100')).toBeInTheDocument();
    expect(frames.pending()).toBe(0);
  });

  it('cancels the pending frame on unmount', () => {
    const frames = controlAnimationFrames();
    stubReducedMotion(false);

    const { unmount } = render(<CountUp value={100} />);

    expect(frames.request).toHaveBeenCalledTimes(1);
    const scheduledId = frames.request.mock.results[0]?.value as number;
    expect(frames.pending()).toBe(1);

    unmount();

    expect(frames.cancel).toHaveBeenCalledWith(scheduledId);
    expect(frames.pending()).toBe(0);
  });
});
