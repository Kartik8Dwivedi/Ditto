import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClusterList } from '@/components/map/cluster-list';
import { CLINE_CLUSTERS } from '@/lib/mocks/clusters.cline';
import { toSummary } from '@/lib/mocks/derive';
import { fetchCluster } from '@/services/ditto.api';

vi.mock('@/services/ditto.api', () => ({ fetchCluster: vi.fn(() => new Promise(() => {})) }));

const router = {
  push: vi.fn((url: string) => history.pushState(null, '', url)),
  replace: vi.fn((url: string) => history.replaceState(null, '', url)),
};

vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(location.search),
}));

const cluster = toSummary(CLINE_CLUSTERS[0]);
const list = () => <ClusterList clusters={[cluster]} />;
const path = '/repo/cline-cline';

async function navigate(direction: 'back' | 'forward') {
  const navigated = new Promise((resolve) =>
    window.addEventListener('popstate', resolve, { once: true }),
  );
  history[direction]();
  await navigated;
}

describe('Cluster drawer URL', () => {
  afterEach(() => {
    history.replaceState(null, '', '/');
    vi.clearAllMocks();
  });

  it('opens a shared link and removes only the cluster parameter on Escape', () => {
    history.replaceState(null, '', path + '?view=map&cluster=a%2Bb#results');
    render(list());

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(fetchCluster).toHaveBeenCalledWith('a+b');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(router.replace).toHaveBeenCalledWith(path + '?view=map#results', { scroll: false });
  });

  it('opens from the list, closes on Back and reopens on Forward', async () => {
    history.replaceState(null, '', path + '?view=map#results');
    const { rerender } = render(list());
    fireEvent.click(screen.getByText(cluster.domain));
    expect(router.push).toHaveBeenCalledWith(
      path + '?view=map&cluster=' + cluster.id + '#results',
      {
        scroll: false,
      },
    );

    // Simulate Next rendering with the new search params after each navigation.
    rerender(list());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await navigate('back');
    rerender(list());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await navigate('forward');
    rerender(list());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(fetchCluster).toHaveBeenLastCalledWith(cluster.id);
  });
});
