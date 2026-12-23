import { useMemo, useRef, useState } from 'react';
import type { TrafficRecord } from '@proxybro/core';
import { RotateCcwIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface TimelineOverviewProps {
  readonly records: readonly TrafficRecord[];
  readonly timeRange?: readonly [number, number];
  readonly visibleTimeSpan?: readonly [number, number];
  readonly selectedId?: string;
  readonly onChangeRange: (range?: readonly [number, number]) => void;
  readonly title: string;
  readonly clearLabel: string;
  readonly dragHint?: string;
  readonly visibleFrameLabel?: string;
}

interface WaterfallBar {
  readonly id: string;
  readonly label: string;
  readonly lane: number;
  readonly leftPct: number;
  readonly widthPct: number;
  readonly waitPct: number;
  readonly startTs: number;
  readonly endTs: number;
  readonly tone: 'err' | 'warn' | 'mutation' | 'stream' | 'ok';
}

const MAX_LANES = 10;

function formatOffset(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}

function classifyTone(record: TrafficRecord): WaterfallBar['tone'] {
  if (record.error || (record.status !== undefined && record.status >= 500)) return 'err';
  if (record.status !== undefined && record.status >= 400) return 'warn';
  if (record.mutations.length > 0) return 'mutation';
  if (record.kind === 'ws' || record.kind === 'sse') return 'stream';
  return 'ok';
}

export function TimelineOverview({
  records,
  timeRange,
  visibleTimeSpan,
  selectedId,
  onChangeRange,
  title,
  clearLabel,
  dragHint = 'Drag to filter time range',
  visibleFrameLabel = 'Visible viewport'
}: TimelineOverviewProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragPct, setDragPct] = useState<{ start: number; current: number } | null>(null);

  const { minTs, maxTs, spanMs, bars, laneCount } = useMemo(() => {
    if (records.length === 0) {
      return { minTs: 0, maxTs: 0, spanMs: 0, bars: [] as WaterfallBar[], laneCount: 1 };
    }
    const sorted = [...records].sort((a, b) => a.timing.startedAt - b.timing.startedAt);
    let min = Infinity;
    let max = -Infinity;
    for (const r of sorted) {
      const s = r.timing.startedAt;
      const e = s + Math.max(1, r.timing.totalMs);
      if (s < min) min = s;
      if (e > max) max = e;
    }
    const span = Math.max(500, max - min);

    // Pack bars into Chrome DevTools-style horizontal waterfall lanes
    const laneEnds = new Array<number>(MAX_LANES).fill(-Infinity);
    const items: WaterfallBar[] = [];
    let highestLane = 0;

    // Cap rendered overview bars at 400 sampled evenly if records > 400 for 60fps
    const step = sorted.length > 400 ? Math.ceil(sorted.length / 400) : 1;
    for (let i = 0; i < sorted.length; i += step) {
      const r = sorted[i]!;
      const startTs = r.timing.startedAt;
      const dur = Math.max(1, r.timing.totalMs);
      const endTs = startTs + dur;

      let chosenLane = laneEnds.findIndex((end) => end <= startTs);
      if (chosenLane === -1) {
        chosenLane = items.length % MAX_LANES;
      }
      laneEnds[chosenLane] = endTs;
      if (chosenLane > highestLane) highestLane = chosenLane;

      const leftPct = Math.max(0, Math.min(99.2, ((startTs - min) / span) * 100));
      const rawWidth = (dur / span) * 100;
      const widthPct = Math.max(1.2, Math.min(100 - leftPct, rawWidth));
      const waitPct = dur > 0 ? Math.min(100, Math.max(12, Math.round((r.timing.waitingMs / dur) * 100))) : 50;

      items.push({
        id: r.id,
        label: `${r.seq !== undefined ? `#${r.seq} ` : ''}${r.method} ${r.path} · ${r.error ? 'ERR' : (r.status ?? '…')} · ${r.timing.totalMs}ms`,
        lane: chosenLane,
        leftPct,
        widthPct,
        waitPct,
        startTs,
        endTs,
        tone: classifyTone(r)
      });
    }

    return {
      minTs: min,
      maxTs: min + span,
      spanMs: span,
      bars: items,
      laneCount: Math.max(3, highestLane + 1)
    };
  }, [records]);

  const pctToTs = (pct: number): number => Math.round(minTs + (Math.max(0, Math.min(100, pct)) / 100) * spanMs);
  const tsToPct = (ts: number): number =>
    spanMs > 0 ? Math.max(0, Math.min(100, ((ts - minTs) / spanMs) * 100)) : 0;

  const clientXToPct = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const width = rect.width || 400;
    return Math.max(0, Math.min(100, ((clientX - rect.left) / width) * 100));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (records.length === 0 || e.button !== 0) return;
    const pct = clientXToPct(e.clientX);
    setDragPct({ start: pct, current: pct });
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragPct) return;
    const pct = clientXToPct(e.clientX);
    setDragPct((prev) => (prev ? { ...prev, current: pct } : null));
  };

  const finalizeDrag = (endClientX?: number) => {
    if (!dragPct) return;
    const current = endClientX !== undefined ? clientXToPct(endClientX) : dragPct.current;
    const loPct = Math.min(dragPct.start, current);
    const hiPct = Math.max(dragPct.start, current);
    setDragPct(null);

    if (hiPct - loPct < 1.0) {
      // Narrow click selects a small slice around the clicked timestamp
      const half = 4;
      const start = pctToTs(Math.max(0, loPct - half));
      const end = pctToTs(Math.min(100, hiPct + half));
      onChangeRange([start, end]);
    } else {
      onChangeRange([pctToTs(loPct), pctToTs(hiPct)]);
    }
  };

  const activeRangePct = useMemo(() => {
    if (dragPct) {
      return [Math.min(dragPct.start, dragPct.current), Math.max(dragPct.start, dragPct.current)] as const;
    }
    if (timeRange && spanMs > 0) {
      return [tsToPct(timeRange[0]), tsToPct(timeRange[1])] as const;
    }
    return null;
  }, [dragPct, timeRange, spanMs, minTs]);

  const visibleFramePct = useMemo(() => {
    if (!visibleTimeSpan || spanMs <= 0) return null;
    const left = tsToPct(visibleTimeSpan[0]);
    const right = tsToPct(visibleTimeSpan[1]);
    return {
      left,
      width: Math.max(2, right - left)
    };
  }, [visibleTimeSpan, spanMs, minTs]);

  const ticks = useMemo(() => [0, 0.25, 0.5, 0.75, 1], []);

  return (
    <section
      aria-label={title}
      data-testid="timeline-waterfall"
      className="flex flex-col gap-1 border-b bg-card px-3 py-2 select-none"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <span className="font-medium text-foreground">{title}</span>
          <span className="text-[11px] text-muted-foreground max-sm:hidden">{dragHint}</span>
          {visibleFramePct && (
            <span
              data-testid="timeline-viewport-legend"
              className="inline-flex items-center gap-1 rounded border border-primary/50 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary"
            >
              <span className="inline-block size-1.5 rounded-xs border border-primary bg-primary/30" />
              {visibleFrameLabel}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 tabular-nums">
          {minTs > 0 && (
            <span data-testid="timeline-range-readout">
              {new Date(timeRange ? timeRange[0] : minTs).toLocaleTimeString()} –{' '}
              {new Date(timeRange ? timeRange[1] : maxTs).toLocaleTimeString()}
              {timeRange ? ` (${formatOffset(Math.max(0, timeRange[1] - timeRange[0]))})` : ''}
            </span>
          )}
          {timeRange && (
            <Button
              variant="ghost"
              size="xs"
              data-testid="timeline-reset-btn"
              onClick={() => {
                setDragPct(null);
                onChangeRange(undefined);
              }}
            >
              <RotateCcwIcon data-icon="inline-start" />
              {clearLabel}
            </Button>
          )}
        </div>
      </div>

      {/* Time Ruler */}
      {spanMs > 0 && (
        <div className="relative flex h-3.5 items-center justify-between px-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
          {ticks.map((t) => (
            <span key={t}>{formatOffset(spanMs * t)}</span>
          ))}
        </div>
      )}

      {/* Chrome DevTools-Style Waterfall Canvas */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={title}
        aria-valuemin={minTs}
        aria-valuemax={maxTs}
        aria-valuenow={timeRange ? timeRange[0] : minTs}
        data-testid="timeline-waterfall-track"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finalizeDrag(e.clientX)}
        onDoubleClick={() => {
          setDragPct(null);
          onChangeRange(undefined);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && timeRange) {
            e.preventDefault();
            onChangeRange(undefined);
          }
        }}
        className="relative h-16 w-full cursor-crosshair overflow-hidden rounded-md border bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring"
      >
        {/* Vertical ruler grid lines */}
        {ticks.slice(1, -1).map((t) => (
          <div
            key={t}
            aria-hidden="true"
            style={{ left: `${t * 100}%` }}
            className="pointer-events-none absolute inset-y-0 w-px bg-border/60"
          />
        ))}

        {bars.length === 0 ? (
          <div className="flex size-full items-center justify-center text-xs text-muted-foreground">—</div>
        ) : (
          bars.map((bar) => {
            const topPct = (bar.lane / laneCount) * 86 + 6;
            const heightPx = Math.max(4, Math.min(7, Math.floor(48 / laneCount)));
            const isSelected = bar.id === selectedId;
            const toneBar =
              bar.tone === 'err'
                ? 'bg-status-err'
                : bar.tone === 'warn'
                  ? 'bg-status-warn'
                  : bar.tone === 'mutation'
                    ? 'bg-mutation'
                    : bar.tone === 'stream'
                      ? 'bg-primary'
                      : 'bg-status-ok';
            const toneWait =
              bar.tone === 'err'
                ? 'bg-status-err/45'
                : bar.tone === 'warn'
                  ? 'bg-status-warn/45'
                  : bar.tone === 'mutation'
                    ? 'bg-mutation/45'
                    : bar.tone === 'stream'
                      ? 'bg-primary/45'
                      : 'bg-status-ok/45';

            return (
              <div
                key={bar.id}
                data-testid="waterfall-bar"
                data-record-id={bar.id}
                title={bar.label}
                style={{
                  left: `${bar.leftPct}%`,
                  width: `${bar.widthPct}%`,
                  top: `${topPct}%`,
                  height: `${heightPx}px`
                }}
                className={cn(
                  'pointer-events-none absolute flex overflow-hidden rounded-[2px]',
                  isSelected && 'ring-1 ring-foreground'
                )}
              >
                <span style={{ width: `${bar.waitPct}%` }} className={cn('h-full shrink-0', toneWait)} />
                <span className={cn('h-full flex-1', toneBar)} />
              </div>
            );
          })
        )}

        {/* Current Visible Viewport Frame (tracks rows currently visible in TrafficTable) */}
        {visibleFramePct && (
          <div
            data-testid="timeline-viewport-frame"
            aria-label={visibleFrameLabel}
            style={{
              left: `${visibleFramePct.left}%`,
              width: `${Math.min(100 - visibleFramePct.left, visibleFramePct.width)}%`
            }}
            className="pointer-events-none absolute inset-y-0.5 z-10 rounded-xs border-2 border-dashed border-primary/85 bg-primary/10"
          />
        )}

        {/* Active Selected Time-Range Filter Curtains & Handles */}
        {activeRangePct && (
          <>
            <div
              aria-hidden="true"
              style={{ left: 0, width: `${activeRangePct[0]}%` }}
              className="pointer-events-none absolute inset-y-0 z-20 bg-background/65"
            />
            <div
              aria-hidden="true"
              style={{ left: `${activeRangePct[1]}%`, right: 0 }}
              className="pointer-events-none absolute inset-y-0 z-20 bg-background/65"
            />
            <div
              data-testid="timeline-selection-window"
              style={{
                left: `${activeRangePct[0]}%`,
                width: `${Math.max(0.5, activeRangePct[1] - activeRangePct[0])}%`
              }}
              className="pointer-events-none absolute inset-y-0 z-30 border-x-2 border-primary bg-primary/8"
            />
          </>
        )}
      </div>
    </section>
  );
}
