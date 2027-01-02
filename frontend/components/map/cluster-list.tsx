'use client';

import { ChevronRight, TriangleAlert } from 'lucide-react';
import type { ClusterSummary } from '@/types/ditto';
import { cn } from '@/lib/utils';
import { clusterLanguages } from '@/lib/cluster-languages';
import { verdictFor } from '@/lib/cluster-verdict';
import { useClusterUrlSync } from '@/hooks/use-cluster-url-sync';
import { Badge } from '@/components/ui/badge';
import { ClusterDrawer } from '@/components/cluster/cluster-drawer';
import { sortByRisk } from '@/lib/mocks/derive';
import { useMemo, useRef, useState } from 'react';
import { ClusterToolbar, SortOption } from './cluster-toolbar';

function ClusterRow({
  cluster,
  openCluster,
  index,
  tabIndex,
  onKeyDown,
  onFocus,
  buttonRef,
  threshold,
}: {
  cluster: ClusterSummary;
  openCluster: (id: string) => void;
  index: number;
  tabIndex: number;
  onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => void;
  onFocus: () => void;
  buttonRef: (el: HTMLButtonElement | null) => void;
  threshold?: number;
}) {
  const verdict = verdictFor(cluster, threshold);
  const soft = !verdict.isHardClaim;
  const languages = clusterLanguages(cluster);

  return (
    <button
      ref={buttonRef}
      id={`cluster-row-${cluster.id}`}
      tabIndex={tabIndex}
      onKeyDown={(e) => onKeyDown(e, index)}
      onFocus={onFocus}
      type="button"
      onClick={() => openCluster(cluster.id)}
      style={{ animationDelay: `${Math.min(index * 28, 340)}ms` }}
      className={cn(
        'animate-rise group flex w-full items-center gap-3 px-4 py-2.5 text-left focus-visible:outline-offset-[-2px]',
        'transition-colors duration-150 hover:bg-inset',
        'not-last:border-b not-last:border-line/70',
        // A finding we are not confident about looks like a lead, not a claim.
        soft && 'bg-[repeating-linear-gradient(135deg,transparent,transparent_6px,var(--inset)_6px,var(--inset)_7px)]',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'size-1.5 shrink-0 rounded-full',
          verdict.tone === 'danger' && 'bg-danger',
          verdict.tone === 'warn' && 'bg-warn',
          verdict.tone === 'success' && 'bg-success',
          verdict.tone === 'ai' && 'bg-ai',
          verdict.tone === 'neutral' && 'bg-ink-subtle',
        )}
      />

      <span className="w-40 shrink-0 truncate font-mono text-[13px] font-medium text-ink">
        {cluster.domain}
      </span>

      <span className="min-w-0 flex-1 truncate text-[12px] text-ink-muted">
        {cluster.behaviorSummary}
      </span>

      <span className="tnum w-16 shrink-0 text-right font-mono text-[11px] text-ink-subtle">
        {cluster.memberCount} impls
      </span>

      <span className="tnum w-11 shrink-0 text-right font-mono text-[11px] text-ink-subtle">
        {cluster.confidence.toFixed(2)}
      </span>

      <span className="flex w-[260px] shrink-0 items-center justify-end gap-1.5">
        {languages.map((lang) => (
            <Badge key={lang} tone="neutral">
              {lang === 'python' ? 'py' : 'ts'}
            </Badge>
        ))}
        {/*
          No count here on purpose. PRD §4.2 asks for an "N disagree" badge, but
          ClusterSummary carries no field for how many members disagree — only
          memberCount, which would render "4 disagree" for a cluster where three
          agree and one does not. The exact count lives in the drawer, where the
          divergence rows are actually available.
        */}
        {cluster.hasProvenDivergence && (
          <Badge tone="danger" title="Executed on the same inputs — they returned different answers.">
            <TriangleAlert aria-hidden className="size-3" />
            They disagree
          </Badge>
        )}
        <Badge tone={verdict.tone} dashed={verdict.dashed}>
          {verdict.label}
        </Badge>
      </span>

      <ChevronRight
        aria-hidden
        className="size-3.5 shrink-0 text-ink-subtle transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-ink-muted"
      />
    </button>
  );
}

export function ClusterList({
  clusters,
  threshold,
}: {
  clusters: ClusterSummary[];
  threshold?: number;
}) {
  const { clusterId, openCluster, closeCluster } = useClusterUrlSync();
  const [search, setSearch] = useState('');
  const [selectedVerdict, setSelectedVerdict] = useState<string>('all');
  const [provenOnly, setProvenOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>('risk');
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [crossLanguageOnly, setCrossLanguageOnly] = useState(false);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const visibleClusters = useMemo(() => {
    const query = search.trim().toLowerCase();

    const filtered = clusters.filter((cluster) => {
      if (provenOnly && !cluster.hasProvenDivergence) {
        return false;
      }

      if (selectedVerdict !== 'all') {
        const verdict = verdictFor(cluster, threshold);
        if (verdict.label !== selectedVerdict) return false;
      }
      
      if (crossLanguageOnly) {
        const isCrossLang = (cluster.languages ?? []).length > 1;
        if (!isCrossLang) return false;
      }

      if (query.length > 0) {
        const matchDomain = cluster.domain.toLowerCase().includes(query);
        const matchSummary = cluster.behaviorSummary.toLowerCase().includes(query);
        if (!matchDomain && !matchSummary) return false;
      }
      return true;
    });

    if (sortBy === 'confidence') {
      return filtered.sort((a, b) => b.confidence - a.confidence);
    }
    if (sortBy === 'members') {
      return filtered.sort((a, b) => b.memberCount - a.memberCount);
    }
    return sortByRisk(filtered);
  }, [clusters, search, selectedVerdict, provenOnly, sortBy, threshold, crossLanguageOnly]);

  const safeFocusedIndex = Math.min(focusedIndex, Math.max(0, visibleClusters.length - 1));

  const handleRowKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      nextIndex = Math.min(index + 1, visibleClusters.length - 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      nextIndex = Math.max(index - 1, 0);
    } else if (e.key === 'Home') {
      e.preventDefault();
      nextIndex = 0;
    } else if (e.key === 'End') {
      e.preventDefault();
      nextIndex = visibleClusters.length - 1;
    }

    if (nextIndex !== null && nextIndex !== index) {
      setFocusedIndex(nextIndex);
      rowRefs.current[nextIndex]?.focus();
    }
  };

  if (clusters.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-line-strong bg-panel px-4 py-10 text-center">
        <p className="text-[13px] text-ink">No semantic duplicate clusters found.</p>
        <p className="mt-1 text-[12px] text-ink-muted">
          Every function Ditto fingerprinted in this repo looks like it does its own job. That is a
          good result — there is nothing to consolidate.
        </p>
      </div>
    );
  }

  return (
    <>
      <ClusterToolbar
         search={search}
         onSearchChange={setSearch}
         selectedVerdict={selectedVerdict}
         onVerdictChange={setSelectedVerdict}
         provenOnly={provenOnly}
         onProvenOnlyToggle={() => setProvenOnly((prev) => !prev)}
         sortBy={sortBy}
         onSortByChange={setSortBy}
         totalCount={clusters.length}
         filteredCount={visibleClusters.length}
         crossLanguageOnly={crossLanguageOnly}
         onCrossLanguageOnlyToggle={() => setCrossLanguageOnly((prev) => !prev)}
      />

      <div className="overflow-hidden rounded-lg border border-line bg-panel">
        <header className="flex items-center gap-3 border-b border-line bg-inset/60 px-4 py-1.5">
          <span aria-hidden className="size-1.5 shrink-0" />
          <span className="w-40 shrink-0 font-mono text-[10px] tracking-wider text-ink-subtle uppercase">
            Domain
          </span>
          <span className="min-w-0 flex-1 font-mono text-[10px] tracking-wider text-ink-subtle uppercase">
            Behaviour
          </span>
          <span className="w-16 shrink-0 text-right font-mono text-[10px] tracking-wider text-ink-subtle uppercase">
            Members
          </span>
          <span className="w-11 shrink-0 text-right font-mono text-[10px] tracking-wider text-ink-subtle uppercase">
            Conf
          </span>
          <span className="w-[236px] shrink-0 text-right font-mono text-[10px] tracking-wider text-ink-subtle uppercase">
            Verdict
          </span>
          <span aria-hidden className="size-3.5 shrink-0" />
        </header>

        {visibleClusters.length > 0 ? (
          visibleClusters.map((cluster, index) => (
            <ClusterRow
              key={cluster.id}
              cluster={cluster}
              openCluster={openCluster}
              index={index}
              tabIndex={safeFocusedIndex === index ? 0 : -1}
              onKeyDown={handleRowKeyDown}
              onFocus={() => setFocusedIndex(index)}
              buttonRef={(el) => {
                rowRefs.current[index] = el;
              }}
              threshold={threshold}
            />
          ))
        ) : (
          <div className="px-4 py-10 text-center">
            <p className="text-[13px] text-ink">No duplicate clusters match your filters.</p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setSelectedVerdict('all');
                setProvenOnly(false);
              }}
              className="mt-2 text-[12px] text-accent hover:underline"
            >
              Reset all filters
            </button>
          </div>
        )}
      </div>

      <ClusterDrawer clusterId={clusterId} onClose={closeCluster} threshold={threshold} />
    </>
  );
}
