import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeToggle } from '@/components/ui/theme-toggle';

const root = document.documentElement;

// Node's own `localStorage` global can shadow jsdom's, so use an explicit fake.
function stubStorage(setItem: (key: string, value: string) => void) {
  vi.stubGlobal('localStorage', { setItem, getItem: vi.fn(), removeItem: vi.fn() });
}

beforeEach(() => {
  root.dataset.theme = 'light';
});

afterEach(() => {
  vi.restoreAllMocks();
  delete root.dataset.theme;
});

describe('ThemeToggle', () => {
  it('toggles data-theme between light and dark', async () => {
    stubStorage(vi.fn());
    render(<ThemeToggle />);
    const button = screen.getByRole('button');

    await act(async () => {
      fireEvent.click(button);
    });
    expect(root.dataset.theme).toBe('dark');

    await act(async () => {
      fireEvent.click(button);
    });
    expect(root.dataset.theme).toBe('light');
  });

  it('persists the choice when storage works', async () => {
    const setItem = vi.fn();
    stubStorage(setItem);
    render(<ThemeToggle />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button'));
    });
    expect(setItem).toHaveBeenCalledWith('ditto-theme', 'dark');
  });

  it('still toggles the theme when localStorage.setItem throws', async () => {
    stubStorage(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    // React reports handler errors through window 'error' events rather than throwing.
    const onError = vi.fn((event: ErrorEvent) => event.preventDefault());
    window.addEventListener('error', onError);
    render(<ThemeToggle />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button'));
    });
    window.removeEventListener('error', onError);

    expect(onError).not.toHaveBeenCalled();
    expect(root.dataset.theme).toBe('dark');
  });

  it('labels the button with the destination theme', async () => {
    render(<ThemeToggle />);
    const button = screen.getByRole('button');
    expect(button).toHaveAccessibleName('Switch to dark theme');

    await act(async () => {
      root.dataset.theme = 'dark';
    });
    expect(button).toHaveAccessibleName('Switch to light theme');
  });
});
