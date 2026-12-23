import { useEffect, useRef, useState } from 'react';
import { getStatusClass, type TrafficRecord } from '@proxybro/core';
import { ArchiveIcon, RadioIcon, SparklesIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { AppMessages } from '@/i18n/messages';
import { cn } from '@/lib/utils';

interface TrafficTableProps {
  readonly records: readonly TrafficRecord[];
  readonly selectedId?: string;
  readonly onSelect: (record: TrafficRecord) => void;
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

export function TrafficTable({ records, selectedId, onSelect, messages }: TrafficTableProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(540);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setViewportHeight(el.clientHeight || 540);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const totalHeight = records.length * ROW_HEIGHT;
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2;
  const endIndex = Math.min(records.length, startIndex + visibleCount);
  const visibleSlice = records.slice(startIndex, endIndex);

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
        className="grid grid-cols-[64px_62px_minmax(0,1fr)_128px_86px_68px] items-center gap-2 border-b bg-muted/50 px-3 py-1.5 text-xs font-medium text-muted-foreground max-md:grid-cols-[54px_54px_minmax(0,1fr)_58px]"
      >
        <span>{messages.colStatus}</span>
        <span>{messages.colMethod}</span>
        <span>{messages.colUrl}</span>
        <span className="max-md:hidden">{messages.colClient}</span>
        <span className="max-md:hidden">{messages.colChanges}</span>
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
            {visibleSlice.map((record) => {
              const selected = record.id === selectedId;
              const isStream = record.kind === 'ws' || record.kind === 'sse';
              return (
                <button
                  key={record.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => onSelect(record)}
                  style={{ height: `${ROW_HEIGHT}px` }}
                  className={cn(
                    'grid w-full grid-cols-[64px_62px_minmax(0,1fr)_128px_86px_68px] items-center gap-2 border-b border-border/60 px-3 text-left text-xs transition-colors max-md:grid-cols-[54px_54px_minmax(0,1fr)_58px]',
                    selected
                      ? 'bg-accent text-accent-foreground'
                      : 'hover:bg-muted/60 text-foreground',
                    record.archived && 'opacity-55'
                  )}
                >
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
