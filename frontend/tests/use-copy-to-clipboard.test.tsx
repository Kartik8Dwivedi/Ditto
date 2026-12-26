import { act, renderHook } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard';

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

function defineClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
}

async function copyWith(
  result: { current: ReturnType<typeof useCopyToClipboard> },
  text: string,
) {
  let outcome: boolean | undefined;
  await act(async () => {
    outcome = await result.current.copy(text);
  });
  return outcome;
}

describe('useCopyToClipboard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(toast.error).mockClear();
    defineClipboard(vi.fn().mockResolvedValue(undefined));
  });

  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('reports a blocked clipboard with an error toast and does not mark copied', async () => {
    defineClipboard(vi.fn().mockRejectedValue(new Error('NotAllowedError')));
    const { result } = renderHook(() => useCopyToClipboard());

    expect(await copyWith(result, 'hello')).toBe(false);

    expect(result.current.copied).toBe(false);
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it('writes the text, resolves true and marks copied on success', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    defineClipboard(writeText);
    const { result } = renderHook(() => useCopyToClipboard());

    expect(await copyWith(result, 'hello')).toBe(true);

    expect(writeText).toHaveBeenCalledWith('hello');
    expect(result.current.copied).toBe(true);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('resets copied after resetMs', async () => {
    const { result } = renderHook(() => useCopyToClipboard(500));
    await copyWith(result, 'hello');

    act(() => vi.advanceTimersByTime(499));
    expect(result.current.copied).toBe(true);

    act(() => vi.advanceTimersByTime(1));
    expect(result.current.copied).toBe(false);
  });

  it('does not let an earlier timer clear a newer copied state', async () => {
    const { result } = renderHook(() => useCopyToClipboard(1000));
    await copyWith(result, 'first');

    act(() => vi.advanceTimersByTime(600));
    await copyWith(result, 'second');

    // The first timer would have fired here had it not been cleared.
    act(() => vi.advanceTimersByTime(500));
    expect(result.current.copied).toBe(true);

    act(() => vi.advanceTimersByTime(500));
    expect(result.current.copied).toBe(false);
  });

  it('clears the pending reset timer on unmount', async () => {
    const clearSpy = vi.spyOn(globalThis, 'clearTimeout');
    const { result, unmount } = renderHook(() => useCopyToClipboard());
    await copyWith(result, 'hello');
    expect(vi.getTimerCount()).toBe(1);
    clearSpy.mockClear();

    unmount();

    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
