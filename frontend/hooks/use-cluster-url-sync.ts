'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback } from 'react';

export function useClusterUrlSync() {
  const router = useRouter();
  const clusterId = useSearchParams().get('cluster');

  function openCluster(id: string) {
    const url = new URL(window.location.href);
    url.searchParams.set('cluster', id);
    // Keep the list in history so Back closes the drawer and Forward reopens it.
    router.push(url.pathname + url.search + url.hash, { scroll: false });
  }

  const closeCluster = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.delete('cluster');
    // A shared link may be the first entry in this tab.
    router.replace(url.pathname + url.search + url.hash, { scroll: false });
  }, [router]);

  return { clusterId, openCluster, closeCluster };
}
