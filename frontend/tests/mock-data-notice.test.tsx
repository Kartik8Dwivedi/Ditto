import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * `isUsingMockData` is a module-level constant read when `mock-data-notice`
 * imports `@/services/ditto.api`, so each test resets the module registry,
 * mocks the flag, and imports the component fresh.
 */
async function renderNotice(isUsingMockData: boolean) {
  vi.resetModules();
  vi.doMock('@/services/ditto.api', () => ({ isUsingMockData }));
  const { MockDataNotice } = await import('@/components/ui/mock-data-notice');
  return render(<MockDataNotice />);
}

afterEach(() => {
  vi.doUnmock('@/services/ditto.api');
  vi.resetModules();
});

describe('MockDataNotice', () => {
  it('shows the Fixtures badge and says the screen is rendering fixtures', async () => {
    await renderNotice(true);

    expect(screen.getByText('Fixtures')).toBeInTheDocument();

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent(/demo fixtures/i);
    expect(tooltip).toHaveTextContent(/not a live analysis/i);
    expect(tooltip).toHaveTextContent(/real repository/i);
  });

  it('renders nothing at all when the live API is the source', async () => {
    const { container } = await renderNotice(false);

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText('Fixtures')).not.toBeInTheDocument();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('gives the badge the warn tone instead of a neutral one', async () => {
    await renderNotice(true);

    const badge = screen.getByText('Fixtures');
    expect(badge.className).toContain('bg-warn-bg text-warn border-warn-line');
    expect(badge.className).toContain('border-dashed');
  });
});
