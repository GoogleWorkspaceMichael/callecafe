import React from 'react';

export interface SkeletonBlockProps {
  className?: string;
}

/** Warm-roast shimmer placeholder block respecting prefers-reduced-motion. */
export const SkeletonBlock: React.FC<SkeletonBlockProps> = ({ className = 'h-4 w-full rounded-lg' }) => (
  <div aria-hidden="true" className={`skeleton-shimmer ${className}`} />
);

export const KpiGridSkeleton: React.FC<{ count?: 3 | 4 }> = ({ count = 4 }) => {
  const cols = count === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2 xl:grid-cols-4';
  return (
    <div className={`grid gap-4 ${cols}`}>
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="coffee-card p-5 flex flex-col justify-between min-h-[112px]"
          aria-hidden="true"
        >
          <div className="flex items-center justify-between gap-3">
            <SkeletonBlock className="h-3 w-24 rounded-md" />
            <SkeletonBlock className="h-8 w-8 rounded-xl shrink-0" />
          </div>
          <div className="mt-3 space-y-2">
            <SkeletonBlock className="h-7 w-28 rounded-lg" />
            <SkeletonBlock className="h-3 w-36 rounded-md" />
          </div>
        </div>
      ))}
    </div>
  );
};

export const TableSkeleton: React.FC<{
  rows?: number;
  columns?: number;
  withFilterBar?: boolean;
}> = ({ rows = 6, columns = 5, withFilterBar = true }) => (
  <div className="coffee-card overflow-hidden" aria-hidden="true">
    {withFilterBar && (
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200/80 px-5 py-4">
        <div className="space-y-1.5">
          <SkeletonBlock className="h-5 w-44 rounded-lg" />
          <SkeletonBlock className="h-3 w-64 rounded-md" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SkeletonBlock className="h-10 w-40 rounded-2xl" />
          <SkeletonBlock className="h-10 w-28 rounded-2xl" />
        </div>
      </div>
    )}

    <div className="divide-y divide-stone-100 px-5">
      {/* Header row */}
      <div
        className="grid gap-4 py-3"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: columns }).map((_, c) => (
          <SkeletonBlock key={c} className="h-3 w-20 rounded-md" />
        ))}
      </div>

      {/* Body rows */}
      {Array.from({ length: rows }).map((_, r) => (
        <div
          key={r}
          className="grid items-center gap-4 py-3.5 min-h-[48px]"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: columns }).map((_, c) => (
            <SkeletonBlock
              key={c}
              className={
                c === 0
                  ? 'h-4 w-4/5 rounded-md'
                  : c === columns - 1
                  ? 'h-4 w-20 rounded-md ml-auto'
                  : 'h-3.5 w-3/4 rounded-md'
              }
            />
          ))}
        </div>
      ))}
    </div>
  </div>
);

export const CardListSkeleton: React.FC<{
  count?: number;
  columns?: 1 | 2 | 3;
}> = ({ count = 4, columns = 2 }) => {
  const gridClass =
    columns === 1
      ? 'grid-cols-1'
      : columns === 3
      ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
      : 'grid-cols-1 md:grid-cols-2';

  return (
    <div className={`grid gap-4 ${gridClass}`} aria-hidden="true">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="coffee-card p-5 space-y-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <SkeletonBlock className="h-11 w-11 rounded-2xl shrink-0" />
              <div className="space-y-1.5 flex-1">
                <SkeletonBlock className="h-4 w-36 rounded-md" />
                <SkeletonBlock className="h-3 w-24 rounded-md" />
              </div>
            </div>
            <SkeletonBlock className="h-6 w-20 rounded-lg shrink-0" />
          </div>
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <SkeletonBlock className="h-10 w-full rounded-xl" />
            <SkeletonBlock className="h-10 w-full rounded-xl" />
          </div>
          <div className="flex items-center justify-between pt-1">
            <SkeletonBlock className="h-3 w-32 rounded-md" />
            <SkeletonBlock className="h-9 w-24 rounded-xl" />
          </div>
        </div>
      ))}
    </div>
  );
};

export const FloorBoardSkeleton: React.FC = () => (
  <div role="status" aria-live="polite" aria-busy="true" className="space-y-6">
    <span className="sr-only">Loading floor status and operations data...</span>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1.5">
        <SkeletonBlock className="h-7 w-56 rounded-xl" />
        <SkeletonBlock className="h-3.5 w-72 rounded-md" />
      </div>
      <div className="flex items-center gap-2">
        <SkeletonBlock className="h-11 w-36 rounded-2xl" />
        <SkeletonBlock className="h-11 w-28 rounded-2xl" />
      </div>
    </div>
    <KpiGridSkeleton count={4} />
    <CardListSkeleton count={6} columns={3} />
  </div>
);

export const PortalHeroSkeleton: React.FC = () => (
  <div role="status" aria-live="polite" aria-busy="true" className="space-y-6">
    <span className="sr-only">Loading your staff portal...</span>
    <div className="coffee-card p-6 sm:p-7 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <SkeletonBlock className="h-3 w-32 rounded-md" />
          <SkeletonBlock className="h-8 w-56 rounded-xl" />
          <SkeletonBlock className="h-3.5 w-44 rounded-md" />
        </div>
        <div className="flex items-center gap-2.5">
          <SkeletonBlock className="h-11 w-36 rounded-2xl" />
          <SkeletonBlock className="h-11 w-32 rounded-2xl" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-3 pt-2 border-t border-stone-100">
        <SkeletonBlock className="h-24 w-full rounded-2xl" />
        <SkeletonBlock className="h-24 w-full rounded-2xl" />
        <SkeletonBlock className="h-24 w-full rounded-2xl" />
      </div>
    </div>
    <KpiGridSkeleton count={3} />
    <TableSkeleton rows={4} columns={4} />
  </div>
);

export const WorkspaceSkeleton: React.FC<{
  label?: string;
  kpiCount?: 3 | 4;
  tableRows?: number;
  tableCols?: number;
}> = ({
  label = 'Loading workspace data...',
  kpiCount = 4,
  tableRows = 6,
  tableCols = 5
}) => (
  <div role="status" aria-live="polite" aria-busy="true" className="space-y-6">
    <span className="sr-only">{label}</span>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1.5">
        <SkeletonBlock className="h-7 w-52 rounded-xl" />
        <SkeletonBlock className="h-3.5 w-72 rounded-md" />
      </div>
      <div className="flex items-center gap-2">
        <SkeletonBlock className="h-11 w-32 rounded-2xl" />
        <SkeletonBlock className="h-11 w-36 rounded-2xl" />
      </div>
    </div>
    <KpiGridSkeleton count={kpiCount} />
    <TableSkeleton rows={tableRows} columns={tableCols} />
  </div>
);
