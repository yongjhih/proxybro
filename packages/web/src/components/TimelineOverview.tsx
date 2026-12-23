import { useMemo, useState } from 'react';
import type { TrafficRecord } from '@proxybro/core';
import { RotateCcwIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface TimelineOverviewProps {
  readonly records: readonly TrafficRecord[];
  readonly timeRange?: readonly [number, number];
  readonly onChangeRange: (range?: readonly [number, number]) => void;
  readonly title: string;
  readonly clearLabel: string;
}

const BUCKET_COUNT = 48;

export function TimelineOverview({
  records,
  timeRange,
  onChangeRange,
  title,
  clearLabel
}: TimelineOverviewProps) {
  const [anchorIdx, setAnchorIdx] = useState<number | null>(null);

  const { minTs, maxTs, buckets, maxBucket } = useMemo(() => {
    if (records.length === 0) {
      return { minTs: 0, maxTs: 0, buckets: [], maxBucket: 1 };
    }
    let min = Infinity;
    let max = -Infinity;
    for (const r of records) {
      if (r.timing.startedAt < min) min = r.timing.startedAt;
      if (r.timing.startedAt > max) max = r.timing.startedAt;
    }
    const span = Math.max(1000, max - min);
    const list = Array.from({ length: BUCKET_COUNT }, (_, i) => ({
      index: i,
      start: min + (span * i) / BUCKET_COUNT,
      end: min + (span * (i + 1)) / BUCKET_COUNT,
      total: 0,
      errors: 0,
      mutated: 0
    }));

    let peak = 1;
    for (const r of records) {
      const idx = Math.min(BUCKET_COUNT - 1, Math.floor(((r.timing.startedAt - min) / span) * BUCKET_COUNT));
      const b = list[idx]!;
      b.total += 1;
      if (r.error || (r.status !== undefined && r.status >= 400)) b.errors += 1;
      if (r.mutations.length > 0) b.mutated += 1;
      if (b.total > peak) peak = b.total;
    }

    return { minTs: min, maxTs: min + span, buckets: list, maxBucket: peak };
  }, [records]);

  const handleBucketClick = (idx: number) => {
    const b = buckets[idx];
    if (!b) return;
    if (anchorIdx === null) {
      setAnchorIdx(idx);
      onChangeRange([Math.floor(b.start), Math.ceil(b.end)]);
    } else {
      const lo = Math.min(anchorIdx, idx);
      const hi = Math.max(anchorIdx, idx);
      const start = buckets[lo]?.start ?? minTs;
      const end = buckets[hi]?.end ?? maxTs;
      setAnchorIdx(null);
      onChangeRange([Math.floor(start), Math.ceil(end)]);
    }
  };

  return (
    <section
      aria-label={title}
      className="flex flex-col gap-1.5 border-b bg-card px-3 py-2"
    >
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{title}</span>
        <div className="flex items-center gap-2 tabular-nums">
          {minTs > 0 && (
            <span>
              {new Date(timeRange ? timeRange[0] : minTs).toLocaleTimeString()} –{' '}
              {new Date(timeRange ? timeRange[1] : maxTs).toLocaleTimeString()}
            </span>
          )}
          {timeRange && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                setAnchorIdx(null);
                onChangeRange(undefined);
              }}
            >
              <RotateCcwIcon data-icon="inline-start" />
              {clearLabel}
            </Button>
          )}
        </div>
      </div>

      <div className="flex h-9 items-end gap-0.5 rounded-md bg-muted/60 px-1.5 py-1">
        {buckets.length === 0 ? (
          <div className="flex size-full items-center justify-center text-xs text-muted-foreground">
            —
          </div>
        ) : (
          buckets.map((b) => {
            const heightPct = b.total === 0 ? 8 : Math.max(18, Math.round((b.total / maxBucket) * 100));
            const inRange = !timeRange || (b.end >= timeRange[0] && b.start <= timeRange[1]);
            const tone =
              b.errors > 0
                ? 'bg-status-err'
                : b.mutated > 0
                  ? 'bg-mutation'
                  : b.total > 0
                    ? 'bg-primary'
                    : 'bg-border';
            return (
              <button
                key={b.index}
                type="button"
                title={`${b.total} req (${b.errors} err, ${b.mutated} mod)`}
                onClick={() => handleBucketClick(b.index)}
                className={cn(
                  'flex h-full flex-1 items-end rounded-xs transition-opacity focus-visible:outline-2 focus-visible:outline-ring',
                  inRange ? 'opacity-100' : 'opacity-25'
                )}
              >
                <span
                  style={{ height: `${heightPct}%` }}
                  className={cn('block w-full rounded-xs transition-all duration-150', tone)}
                />
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}
