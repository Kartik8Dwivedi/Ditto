import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClusterDrawer } from '@/components/cluster/cluster-drawer';
import { fetchCluster } from '@/services/ditto.api';

vi.mock('@/services/ditto.api', () => ({ fetchCluster: vi.fn() }));

/** The page behind the drawer: the control that opens it, and one it must keep focus away from. */
function Page() {
  const [clusterId, setClusterId] = useState<string | null>(null);
  return (
    <>
      <button type="button" onClick={() => setClusterId('c1')}>
        Open cluster
      </button>
      <button type="button">Behind the drawer</button>
      <ClusterDrawer clusterId={clusterId} onClose={() => setClusterId(null)} />
    </>
  );
}

const opener = () => screen.getByRole('button', { name: 'Open cluster' });
const behind = () => screen.getByRole('button', { name: 'Behind the drawer' });
const dialog = () => screen.getByRole('dialog');
// Exact names, because the backdrop is a button called "Close cluster detail".
const firstControl = () => screen.getByRole('button', { name: 'Close' });
const lastControl = () => screen.getByRole('button', { name: 'Try again' });

/**
 * Opens the drawer from a focused control and lets the failed fetch settle. The
 * error state is the smallest one with two controls, so "first" and "last" differ.
 */
async function openDrawer() {
  render(<Page />);
  opener().focus();
  await act(async () => {
    fireEvent.click(opener());
  });
}

/** Presses Tab on whatever has focus. Returns true if the drawer took the key over. */
function pressTab({ shiftKey = false } = {}): boolean {
  return !fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab', shiftKey });
}

describe('ClusterDrawer', () => {
  beforeEach(() => {
    vi.mocked(fetchCluster).mockRejectedValue(new Error('Could not load.'));

    // The drawer moves focus inside on the next frame. Run it straight away.
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 0;
    });

    // jsdom does no layout: every element reports no boxes, so the focus trap
    // would treat all of them as hidden. Report one box each, as if visible.
    vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([
      new DOMRect(0, 0, 10, 10),
    ] as unknown as DOMRectList);
  });

  afterEach(() => {
    document.body.style.overflow = '';
    vi.restoreAllMocks();
  });

  it('renders nothing until a cluster is opened', () => {
    render(<Page />);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe('');
  });

  it('exposes a named modal dialog', async () => {
    await openDrawer();

    expect(dialog()).toHaveAttribute('aria-modal', 'true');
    expect(dialog()).toHaveAccessibleName('Cluster detail');
  });

  it('closes on Escape', async () => {
    await openDrawer();

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('wraps Tab from the last control to the first', async () => {
    await openDrawer();
    lastControl().focus();

    expect(pressTab()).toBe(true);
    expect(firstControl()).toHaveFocus();
  });

  it('wraps Shift+Tab from the first control to the last', async () => {
    await openDrawer();
    firstControl().focus();

    expect(pressTab({ shiftKey: true })).toBe(true);
    expect(lastControl()).toHaveFocus();
  });

  it('leaves Tab to the browser between controls inside the drawer', async () => {
    await openDrawer();

    firstControl().focus();
    expect(pressTab()).toBe(false);

    lastControl().focus();
    expect(pressTab({ shiftKey: true })).toBe(false);
  });

  it('pulls focus back in when it has escaped the drawer', async () => {
    await openDrawer();

    behind().focus();
    expect(pressTab()).toBe(true);
    expect(firstControl()).toHaveFocus();

    behind().focus();
    expect(pressTab({ shiftKey: true })).toBe(true);
    expect(lastControl()).toHaveFocus();
  });

  it('locks page scroll while open and restores the previous value on close', async () => {
    // Not empty, so that resetting to '' instead of the saved value fails here.
    document.body.style.overflow = 'scroll';
    await openDrawer();

    expect(document.body.style.overflow).toBe('hidden');

    fireEvent.click(firstControl());

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe('scroll');
  });

  it('moves focus into the drawer on open and back to the opener on close', () => {
    // Stay in the loading state, so nothing but the drawer itself moves focus.
    vi.mocked(fetchCluster).mockReturnValue(new Promise(() => {}));
    render(<Page />);
    opener().focus();

    fireEvent.click(opener());
    expect(firstControl()).toHaveFocus();

    fireEvent.click(firstControl());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener()).toHaveFocus();
  });
});
