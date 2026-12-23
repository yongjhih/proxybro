import { useEffect, useMemo, useRef, useState } from 'react';
import { getStatusClass, type TrafficRecord } from '@proxybro/core';
import { ArchiveIcon, RadioIcon, SparklesIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { AppMessages } from '@/i18n/messages';
import { cn } from '@/lib/utils';

interface TrafficTableProps {
  readonly records: readonly TrafficRecord[];
  readonly selectedId?: string;
  readonly onSelect: (record: TrafficRecord) => void;
  readonly onVisibleTimeSpanChange?: (span?: readonly [number, number]) => void;
  readonly messages: AppMessages;
}

const ROW_HEIGHT = 38;
const OVERSCAN = 12;

function statusColorClass(record: TrafficRecord): string {
  const cls = getStatusClass(record);
  if (cls === '2xx') return 'text-status-ok';
  if (cls === '3xx') return 'text-status-redirect';
  if (cls === '4xx') return 'text-status-warn';
  return 'text-status-err';
}

function barColorClass(record: TrafficRecord): string {
  const cls = getStatusClass(record);
  if (cls === 'err' || cls === '5xx') return 'bg-status-err';
  if (cls === '4xx') return 'bg-status-warn';
  if (record.mutations.length > 0) return 'bg-mutation';
  if (record.kind === 'ws' || record.kind === 'sse') return 'bg-primary';
  return 'bg-status-ok';
}

export function TrafficTable({
  records,
  selectedId,
  onSelect,
  onVisibleTimeSpanChange,
  messages
}: TrafficTableProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(540);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setViewportHeight(el.clientHeight || 540);
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    return undefined;
  }, []);

  const totalHeight = records.length * ROW_HEIGHT;
  const firstVisibleIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT));
  const visibleRowCount = Math.max(1, Math.ceil(viewportHeight / ROW_HEIGHT));
  const lastVisibleIdx = Math.min(records.length, firstVisibleIdx + visibleRowCount);

  const startIndex = Math.max(0, firstVisibleIdx - OVERSCAN);
  const endIndex = Math.min(records.length, lastVisibleIdx + OVERSCAN);
  const visibleSlice = records.slice(startIndex, endIndex);

  const { tableMinTs, tableSpanMs } = useMemo(() => {
    if (records.length === 0) return { tableMinTs: 0, tableSpanMs: 1 };
    let min = Infinity;
    let max = -Infinity;
    for (const r of records) {
      const s = r.timing.startedAt;
      const e = s + Math.max(1, r.timing.totalMs);
      if (s < min) min = s;
      if (e > max) max = e;
    }
    return { tableMinTs: min, tableSpanMs: Math.max(1, max - min) };
  }, [records]);

  // Report the exact time span of rows currently visible in the viewport to TimelineOverview
  useEffect(() => {
    if (!onVisibleTimeSpanChange) return;
    const inView = records.slice(firstVisibleIdx, lastVisibleIdx);
    if (inView.length === 0) {
      onVisibleTimeSpanChange(undefined);
      return;
    }
    let min = Infinity;
    let max = -Infinity;
    for (const r of inView) {
      const s = r.timing.startedAt;
      const e = s + Math.max(1, r.timing.totalMs);
      if (s < min) min = s;
      if (e > max) max = e;
    }
    onVisibleTimeSpanChange([min, max]);
  }, [records, firstVisibleIdx, lastVisibleIdx, onVisibleTimeSpanChange]);

  if (records.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
        <p className="text-sm font-medium text-foreground">{messages.emptyTrafficTitle}</p>
        <p className="max-w-md text-xs text-muted-foreground">{messages.emptyTrafficHint}</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        role="row"
        className="grid grid-cols-[44px_56px_56px_minmax(0,1fr)_108px_82px_88px_60px] items-center gap-2 border-b bg-muted/50 px-3 py-1.5 text-xs font-medium text-muted-foreground max-lg:grid-cols-[44px_56px_56px_minmax(0,1fr)_108px_82px_60px] max-md:grid-cols-[36px_50px_50px_minmax(0,1fr)_54px]"
      >
        <span>#</span>
        <span>{messages.colStatus}</span>
        <span>{messages.colMethod}</span>
        <span>{messages.colUrl}</span>
        <span className="max-md:hidden">{messages.colClient}</span>
        <span className="max-md:hidden">{messages.colChanges}</span>
        <span className="max-lg:hidden">{messages.colWaterfall}</span>
        <span className="text-right">{messages.colTime}</span>
      </div>

      <div
        ref={containerRef}
        role="listbox"
        aria-label={messages.paneTraffic}
        tabIndex={0}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="min-h-0 flex-1 overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <div style={{ height: `${totalHeight}px`, position: 'relative' }}>
          <div style={{ transform: `translateY(${startIndex * ROW_HEIGHT}px)` }}>
            {visibleSlice.map((record, sliceIdx) => {
              const selected = record.id === selectedId;
              const isStream = record.kind === 'ws' || record.kind === 'sse';
              const displayNum = record.seq ?? records.length - (startIndex + sliceIdx);
              const leftPct = Math.max(0, Math.min(92, ((record.timing.startedAt - tableMinTs) / tableSpanMs) * 100));
              const widthPct = Math.max(
                4,
                Math.min(100 - leftPct, (Math.max(1, record.timing.totalMs) / tableSpanMs) * 100)
              );
              const waitPct =
                record.timing.totalMs > 0
                  ? Math.min(100, Math.max(15, Math.round((record.timing.waitingMs / record.timing.totalMs) * 100)))
                  : 50;

              return (
                <button
                  key={record.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => onSelect(record)}
                  style={{ height: `${ROW_HEIGHT}px` }}
                  className={cn(
                    'grid w-full grid-cols-[44px_56px_56px_minmax(0,1fr)_108px_82px_88px_60px] items-center gap-2 border-b border-border/60 px-3 text-left text-xs transition-colors max-lg:grid-cols-[44px_56px_56px_minmax(0,1fr)_108px_82px_60px] max-md:grid-cols-[36px_50px_50px_minmax(0,1fr)_54px]',
                    selected
                      ? 'bg-accent text-accent-foreground'
                      : 'hover:bg-muted/60 text-foreground',
                    record.archived && 'opacity-55'
                  )}
                >
                  <span
                    data-testid="traffic-row-seq"
                    className="font-mono text-[11px] text-muted-foreground tabular-nums"
                  >
                    #{displayNum}
                  </span>

                  <span className={cn('font-mono font-semibold tabular-nums', statusColorClass(record))}>
                    {record.error ? 'ERR' : (record.status ?? '…')}
                  </span>

                  <span className="flex items-center gap-1 font-mono font-medium">
                    {isStream && <RadioIcon className="size-3 shrink-0 text-primary" />}
                    <span className="truncate">{record.method}</span>
                  </span>

                  <span className="flex min-w-0 items-center gap-1.5">
                    {record.archived && <ArchiveIcon className="size-3 shrink-0 text-muted-foreground" />}
                    <span className="truncate font-mono text-foreground">
                      <span className="text-muted-foreground">{record.host}</span>
                      {record.path}
                      {record.query ? `?${record.query}` : ''}
                    </span>
                  </span>

                  <span className="truncate text-muted-foreground max-md:hidden" title={record.client.label}>
                    {record.client.label}
                  </span>

                  <span className="flex items-center gap-1 max-md:hidden">
                    {record.mutations.length > 0 ? (
                      <Badge variant="secondary" className="h-5 gap-1 px-1.5 text-[11px] text-mutation">
                        <SparklesIcon className="size-2.5" />
                        {record.mutations[0]?.kind}
                        {record.mutations.length > 1 ? ` +${record.mutations.length - 1}` : ''}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground/50">—</span>
                    )}
                  </span>

                  {/* Per-Row Chrome DevTools Mini Waterfall */}
                  <span className="relative flex h-3 w-full items-center rounded-xs bg-muted/60 max-lg:hidden">
                    <span
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      className="absolute flex h-2 overflow-hidden rounded-[2px]"
                    >
                      <span
                        style={{ width: `${waitPct}%` }}
                        className={cn('h-full opacity-45', barColorClass(record))}
                      />
                      <span className={cn('h-full flex-1', barColorClass(record))} />
                    </span>
                  </span>

                  <span className="text-right font-mono text-muted-foreground tabular-nums">
                    {record.timing.totalMs}ms
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
