import { useEffect, useMemo, useRef, useState } from 'react';
import type { TrafficRecord } from '@proxybro/core';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  GlobeIcon,
  LaptopIcon,
  Maximize2Icon,
  RotateCcwIcon,
  ZoomInIcon,
  ZoomOutIcon
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface TimelineOverviewProps {
  readonly records: readonly TrafficRecord[];
  readonly timeRange?: readonly [number, number];
  readonly visibleTimeSpan?: readonly [number, number];
  readonly selectedId?: string;
  readonly activeHosts?: readonly string[];
  readonly activeClients?: readonly string[];
  readonly showHostTracks?: boolean;
  readonly showClientTracks?: boolean;
  readonly onToggleHostTracks?: () => void;
  readonly onToggleClientTracks?: () => void;
  readonly onToggleHostFilter?: (host: string) => void;
  readonly onToggleClientFilter?: (clientId: string) => void;
  readonly onSelectRecord?: (recordId: string) => void;
  readonly onChangeRange: (range?: readonly [number, number]) => void;
  readonly title: string;
  readonly clearLabel: string;
  readonly dragHint?: string;
  readonly visibleFrameLabel?: string;
  readonly zoomInLabel?: string;
  readonly zoomOutLabel?: string;
  readonly zoomResetLabel?: string;
  readonly zoomToSelectionLabel?: string;
  readonly hostTracksLabel?: string;
  readonly clientTracksLabel?: string;
}

interface WaterfallItem {
  readonly id: string;
  readonly label: string;
  readonly lane: number;
  readonly startTs: number;
  readonly endTs: number;
  readonly waitPct: number;
  readonly tone: 'err' | 'warn' | 'mutation' | 'stream' | 'ok';
}

interface DimensionTrack {
  readonly key: string;
  readonly label: string;
  readonly count: number;
  readonly items: readonly WaterfallItem[];
  readonly laneCount: number;
}

const MAX_LANES = 10;
const MAX_TRACK_LANES = 3;
const MAX_TRACKS_PER_GROUP = 24;
const MAX_ZOOM = 64;
const MIN_WINDOW_MS = 20;

function packWaterfallItems(
  sortedRecords: readonly TrafficRecord[],
  maxLanes: number,
  maxSamples: number
): { readonly items: readonly WaterfallItem[]; readonly laneCount: number } {
  const laneEnds = new Array<number>(maxLanes).fill(-Infinity);
  const packed: WaterfallItem[] = [];
  let highestLane = 0;

  const step = sortedRecords.length > maxSamples ? Math.ceil(sortedRecords.length / maxSamples) : 1;
  for (let i = 0; i < sortedRecords.length; i += step) {
    const r = sortedRecords[i]!;
    const startTs = r.timing.startedAt;
    const dur = Math.max(1, r.timing.totalMs);
    const endTs = startTs + dur;

    let chosenLane = laneEnds.findIndex((end) => end <= startTs);
    if (chosenLane === -1) {
      chosenLane = packed.length % maxLanes;
    }
    laneEnds[chosenLane] = endTs;
    if (chosenLane > highestLane) highestLane = chosenLane;

    const waitPct =
      dur > 0 ? Math.min(100, Math.max(12, Math.round((r.timing.waitingMs / dur) * 100))) : 50;

    packed.push({
      id: r.id,
      label: `${r.seq !== undefined ? `#${r.seq} ` : ''}${r.method} ${r.path} · ${r.error ? 'ERR' : (r.status ?? '…')} · ${r.timing.totalMs}ms`,
      lane: chosenLane,
      startTs,
      endTs,
      waitPct,
      tone: classifyTone(r)
    });
  }

  return {
    items: packed,
    laneCount: Math.max(1, highestLane + 1)
  };
}

function formatOffset(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}

function classifyTone(record: TrafficRecord): WaterfallItem['tone'] {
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
  activeHosts = [],
  activeClients = [],
  showHostTracks: controlledShowHostTracks,
  showClientTracks: controlledShowClientTracks,
  onToggleHostTracks,
  onToggleClientTracks,
  onToggleHostFilter,
  onToggleClientFilter,
  onSelectRecord,
  onChangeRange,
  title,
  clearLabel,
  dragHint = 'Drag to filter time range',
  visibleFrameLabel = 'Visible viewport',
  zoomInLabel = 'Zoom in timeline',
  zoomOutLabel = 'Zoom out timeline',
  zoomResetLabel = 'Reset zoom (1×)',
  zoomToSelectionLabel = 'Zoom to range',
  hostTracksLabel = 'Host Tracks',
  clientTracksLabel = 'Client Tracks'
}: TimelineOverviewProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const dragElRef = useRef<HTMLElement | null>(null);
  const [dragPct, setDragPct] = useState<{ start: number; current: number } | null>(null);
  const [zoomWindow, setZoomWindow] = useState<readonly [number, number] | null>(null);
  const [internalShowHostTracks, setInternalShowHostTracks] = useState(false);
  const [internalShowClientTracks, setInternalShowClientTracks] = useState(false);
  const [hostsGroupOpen, setHostsGroupOpen] = useState(true);
  const [clientsGroupOpen, setClientsGroupOpen] = useState(true);

  const showHostTracks = controlledShowHostTracks ?? internalShowHostTracks;
  const showClientTracks = controlledShowClientTracks ?? internalShowClientTracks;
  const toggleHostTracks = () => {
    if (onToggleHostTracks) onToggleHostTracks();
    else setInternalShowHostTracks((v) => !v);
  };
  const toggleClientTracks = () => {
    if (onToggleClientTracks) onToggleClientTracks();
    else setInternalShowClientTracks((v) => !v);
  };
  const hasExtraTracks = showHostTracks || showClientTracks;

  const { minTs, maxTs, spanMs, items, laneCount, sortedRecords } = useMemo(() => {
    if (records.length === 0) {
      return {
        minTs: 0,
        maxTs: 0,
        spanMs: 0,
        items: [] as readonly WaterfallItem[],
        laneCount: 1,
        sortedRecords: [] as readonly TrafficRecord[]
      };
    }
    const sorted = [...records].sort((a, b) => a.timing.startedAt - b.timing.startedAt);
    let min = Infinity;
    let max = -Infinity;
    for (const r of sorted) {
      const s = r.timing.startedAt;
      let e = s + Math.max(1, r.timing.totalMs);
      if (r.frames) {
        for (const f of r.frames) {
          if (f.timestamp > e) e = f.timestamp;
        }
      }
      if (s < min) min = s;
      if (e > max) max = e;
    }
    const span = Math.max(500, max - min);
    const packed = packWaterfallItems(sorted, MAX_LANES, 400);

    return {
      minTs: min,
      maxTs: min + span,
      spanMs: span,
      items: packed.items,
      laneCount: Math.max(3, packed.laneCount),
      sortedRecords: sorted
    };
  }, [records]);

  const hostTracks = useMemo<readonly DimensionTrack[]>(() => {
    if (!showHostTracks || sortedRecords.length === 0) return [];
    const byHost = new Map<string, TrafficRecord[]>();
    for (const r of sortedRecords) {
      const key = r.host || '(unknown)';
      const bucket = byHost.get(key);
      if (bucket) bucket.push(r);
      else byHost.set(key, [r]);
    }
    return [...byHost.entries()]
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
      .slice(0, MAX_TRACKS_PER_GROUP)
      .map(([host, recs]) => {
        const packed = packWaterfallItems(recs, MAX_TRACK_LANES, 150);
        return {
          key: host,
          label: host,
          count: recs.length,
          items: packed.items,
          laneCount: packed.laneCount
        };
      });
  }, [showHostTracks, sortedRecords]);

  const clientTracks = useMemo<readonly DimensionTrack[]>(() => {
    if (!showClientTracks || sortedRecords.length === 0) return [];
    const byClient = new Map<string, { label: string; recs: TrafficRecord[] }>();
    for (const r of sortedRecords) {
      const key = r.client.id || 'unknown';
      const existing = byClient.get(key);
      if (existing) existing.recs.push(r);
      else byClient.set(key, { label: r.client.label || key, recs: [r] });
    }
    return [...byClient.entries()]
      .sort((a, b) => b[1].recs.length - a[1].recs.length || a[1].label.localeCompare(b[1].label))
      .slice(0, MAX_TRACKS_PER_GROUP)
      .map(([id, entry]) => {
        const packed = packWaterfallItems(entry.recs, MAX_TRACK_LANES, 150);
        return {
          key: id,
          label: entry.label,
          count: entry.recs.length,
          items: packed.items,
          laneCount: packed.laneCount
        };
      });
  }, [showClientTracks, sortedRecords]);

  // Reset zoom if records cleared or span collapsed
  useEffect(() => {
    if (records.length === 0) {
      setZoomWindow(null);
      return;
    }
    setZoomWindow((prev) => {
      if (!prev) return null;
      const clampedStart = Math.max(minTs, Math.min(maxTs - MIN_WINDOW_MS, prev[0]));
      const clampedEnd = Math.min(maxTs, Math.max(clampedStart + MIN_WINDOW_MS, prev[1]));
      if (clampedEnd - clampedStart >= spanMs * 0.99) return null;
      return [clampedStart, clampedEnd];
    });
  }, [records.length, minTs, maxTs, spanMs]);

  const viewStart = zoomWindow ? zoomWindow[0] : minTs;
  const viewEnd = zoomWindow ? zoomWindow[1] : maxTs;
  const viewSpanMs = Math.max(1, viewEnd - viewStart);
  const zoomFactor = spanMs > 0 ? Math.max(1, spanMs / viewSpanMs) : 1;
  const isZoomed = zoomWindow !== null && zoomFactor > 1.02;

  const pctToTs = (pct: number): number =>
    Math.round(viewStart + (Math.max(0, Math.min(100, pct)) / 100) * viewSpanMs);

  const tsToPct = (ts: number): number =>
    viewSpanMs > 0 ? ((ts - viewStart) / viewSpanMs) * 100 : 0;

  const clampZoomWindow = (nextStart: number, nextEnd: number): readonly [number, number] | null => {
    if (!Number.isFinite(nextStart) || !Number.isFinite(nextEnd) || spanMs <= 0) return null;
    const minWindow = Math.max(MIN_WINDOW_MS, spanMs / MAX_ZOOM);
    let desiredSpan = nextEnd - nextStart;
    if (desiredSpan >= spanMs * 0.98) return null;
    if (desiredSpan < minWindow) desiredSpan = minWindow;

    let start = nextStart;
    let end = start + desiredSpan;
    if (start < minTs) {
      start = minTs;
      end = Math.min(maxTs, start + desiredSpan);
    }
    if (end > maxTs) {
      end = maxTs;
      start = Math.max(minTs, end - desiredSpan);
    }
    return [Math.round(start), Math.round(end)];
  };

  const applyZoomFactor = (multiplier: number, anchorRatio = 0.5) => {
    if (spanMs <= 0) return;
    const clampedAnchor = Math.max(0, Math.min(1, anchorRatio));
    const anchorTs = viewStart + clampedAnchor * viewSpanMs;
    const nextSpan = viewSpanMs / multiplier;
    const nextStart = anchorTs - clampedAnchor * nextSpan;
    const nextEnd = nextStart + nextSpan;
    setZoomWindow(clampZoomWindow(nextStart, nextEnd));
  };

  const panByRatio = (deltaRatio: number) => {
    if (!isZoomed || spanMs <= 0) return;
    const deltaMs = deltaRatio * viewSpanMs;
    setZoomWindow(clampZoomWindow(viewStart + deltaMs, viewEnd + deltaMs));
  };

  const clientXToPct = (clientX: number, targetEl?: HTMLElement | null): number => {
    const el = targetEl ?? dragElRef.current ?? trackRef.current;
    if (!el || !Number.isFinite(clientX)) return 50;
    const rect = el.getBoundingClientRect();
    const left = Number.isFinite(rect.left) ? rect.left : 0;
    const width = Number.isFinite(rect.width) && rect.width > 0 ? rect.width : 400;
    return Math.max(0, Math.min(100, ((clientX - left) / width) * 100));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (records.length === 0 || e.button !== 0) return;
    dragElRef.current = e.currentTarget;
    const pct = clientXToPct(e.clientX, e.currentTarget);
    setDragPct({ start: pct, current: pct });
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragPct) return;
    const pct = clientXToPct(e.clientX, dragElRef.current ?? e.currentTarget);
    setDragPct((prev) => (prev ? { ...prev, current: pct } : null));
  };

  const finalizeDrag = (endClientX?: number) => {
    if (!dragPct) return;
    const current =
      endClientX !== undefined ? clientXToPct(endClientX, dragElRef.current) : dragPct.current;
    const loPct = Math.min(dragPct.start, current);
    const hiPct = Math.max(dragPct.start, current);
    setDragPct(null);
    dragElRef.current = null;

    if (hiPct - loPct < 1.0) {
      const half = 4;
      const start = pctToTs(Math.max(0, loPct - half));
      const end = pctToTs(Math.min(100, hiPct + half));
      onChangeRange([start, end]);
    } else {
      onChangeRange([pctToTs(loPct), pctToTs(hiPct)]);
    }
  };

  const wheelHandlerRef = useRef<(e: WheelEvent) => void>(() => {});
  wheelHandlerRef.current = (e: WheelEvent) => {
    if (records.length === 0 || spanMs <= 0) return;
    // Always prevent browser page zoom (trackpad pinch sets ctrlKey=true) & page scroll inside timeline
    e.preventDefault();
    e.stopPropagation();

    // Horizontal scroll or Shift+wheel pans when zoomed (never pan when ctrlKey pinch-zoom is active)
    if (!e.ctrlKey && !e.metaKey && (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) && isZoomed) {
      const rawDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      panByRatio((rawDelta / 300) * 0.5);
      return;
    }
    if (e.deltaY === 0) return;
    const anchorRatio = clientXToPct(e.clientX) / 100;
    const step = e.ctrlKey || e.metaKey ? Math.min(2.0, Math.max(1.06, 1 + Math.abs(e.deltaY) * 0.02)) : 1.35;
    const factor = e.deltaY < 0 ? step : 1 / step;
    applyZoomFactor(factor, anchorRatio);
  };

  // Attach native non-passive wheel & Safari gesture listeners on the ENTIRE timeline
  // section so pinch/wheel zooming anywhere over the waterfall NEVER zooms the browser page!
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const onWheelNative = (e: WheelEvent) => wheelHandlerRef.current(e);
    const onGestureNative = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    el.addEventListener('wheel', onWheelNative, { passive: false });
    el.addEventListener('gesturestart', onGestureNative, { passive: false } as AddEventListenerOptions);
    el.addEventListener('gesturechange', onGestureNative, { passive: false } as AddEventListenerOptions);
    el.addEventListener('gestureend', onGestureNative, { passive: false } as AddEventListenerOptions);
    return () => {
      el.removeEventListener('wheel', onWheelNative);
      el.removeEventListener('gesturestart', onGestureNative);
      el.removeEventListener('gesturechange', onGestureNative);
      el.removeEventListener('gestureend', onGestureNative);
    };
  }, []);

  const visibleBars = useMemo(() => {
    if (viewSpanMs <= 0) return [];
    const list: {
      readonly item: WaterfallItem;
      readonly leftPct: number;
      readonly widthPct: number;
    }[] = [];
    for (const item of items) {
      if (item.endTs < viewStart || item.startTs > viewEnd) continue;
      const rawLeft = tsToPct(item.startTs);
      const rawRight = tsToPct(item.endTs);
      const leftPct = Math.max(0, Math.min(99.2, rawLeft));
      const rightPct = Math.max(leftPct + 1.2, Math.min(100, rawRight));
      list.push({
        item,
        leftPct,
        widthPct: Math.max(1.2, rightPct - leftPct)
      });
    }
    return list;
  }, [items, viewStart, viewEnd, viewSpanMs]);

  const activeRangePct = useMemo(() => {
    if (dragPct) {
      return [Math.min(dragPct.start, dragPct.current), Math.max(dragPct.start, dragPct.current)] as const;
    }
    if (timeRange && viewSpanMs > 0) {
      const left = Math.max(0, Math.min(100, tsToPct(timeRange[0])));
      const right = Math.max(0, Math.min(100, tsToPct(timeRange[1])));
      if (right <= 0 || left >= 100) return null;
      return [left, right] as const;
    }
    return null;
  }, [dragPct, timeRange, viewSpanMs, viewStart]);

  const visibleFramePct = useMemo(() => {
    if (!visibleTimeSpan || viewSpanMs <= 0) return null;
    const left = Math.max(0, Math.min(100, tsToPct(visibleTimeSpan[0])));
    const right = Math.max(0, Math.min(100, tsToPct(visibleTimeSpan[1])));
    if (right <= 0 || left >= 100) return null;
    return {
      left,
      width: Math.max(2, right - left)
    };
  }, [visibleTimeSpan, viewSpanMs, viewStart]);

  const ticks = useMemo(() => [0, 0.25, 0.5, 0.75, 1], []);

  return (
    <section
      ref={sectionRef}
      aria-label={title}
      data-testid="timeline-waterfall"
      className="flex touch-none overscroll-contain flex-col gap-1 border-b bg-card px-3 py-2 select-none"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium text-foreground">{title}</span>
          {/* Perfetto-style Dimensional Track Toggles (Hosts / Clients) */}
          <div className="inline-flex items-center gap-1" role="group" aria-label="Timeline tracks">
            <button
              type="button"
              data-testid="timeline-toggle-hosts-tracks"
              aria-pressed={showHostTracks}
              onClick={toggleHostTracks}
              className={cn(
                'inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] font-medium transition-colors',
                showHostTracks
                  ? 'border-primary/60 bg-primary/15 text-primary'
                  : 'border-input bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              <GlobeIcon className="size-2.5" />
              <span>{hostTracksLabel}</span>
            </button>
            <button
              type="button"
              data-testid="timeline-toggle-clients-tracks"
              aria-pressed={showClientTracks}
              onClick={toggleClientTracks}
              className={cn(
                'inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] font-medium transition-colors',
                showClientTracks
                  ? 'border-primary/60 bg-primary/15 text-primary'
                  : 'border-input bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              <LaptopIcon className="size-2.5" />
              <span>{clientTracksLabel}</span>
            </button>
          </div>
          <span className="text-[11px] text-muted-foreground max-lg:hidden">{dragHint}</span>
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

        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          {/* Chrome DevTools-style Timeline Scale Zoom Controls */}
          {spanMs > 0 && (
            <div className="inline-flex items-center gap-0.5 rounded-md border bg-background px-1 py-0.5">
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={zoomOutLabel}
                title={zoomOutLabel}
                data-testid="timeline-zoom-out-btn"
                disabled={!isZoomed}
                onClick={() => applyZoomFactor(0.5)}
              >
                <ZoomOutIcon className="size-3" />
              </Button>
              <span
                data-testid="timeline-zoom-level"
                className="min-w-9 text-center font-mono text-[10px] font-medium text-foreground"
              >
                {zoomFactor >= 10 ? `${Math.round(zoomFactor)}×` : `${zoomFactor.toFixed(1)}×`}
              </span>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={zoomInLabel}
                title={zoomInLabel}
                data-testid="timeline-zoom-in-btn"
                disabled={zoomFactor >= MAX_ZOOM - 0.1}
                onClick={() => applyZoomFactor(2)}
              >
                <ZoomInIcon className="size-3" />
              </Button>
              {isZoomed && (
                <Button
                  variant="ghost"
                  size="xs"
                  aria-label={zoomResetLabel}
                  title={zoomResetLabel}
                  data-testid="timeline-zoom-reset-btn"
                  className="h-5 px-1.5 font-mono text-[10px]"
                  onClick={() => setZoomWindow(null)}
                >
                  1×
                </Button>
              )}
            </div>
          )}

          {minTs > 0 && (
            <span data-testid="timeline-range-readout" className="text-[11px]">
              {new Date(timeRange ? timeRange[0] : viewStart).toLocaleTimeString()} –{' '}
              {new Date(timeRange ? timeRange[1] : viewEnd).toLocaleTimeString()}
              {timeRange ? ` (${formatOffset(Math.max(0, timeRange[1] - timeRange[0]))})` : ''}
            </span>
          )}
          {timeRange && (
            <>
              <Button
                variant="ghost"
                size="xs"
                data-testid="timeline-zoom-selection-btn"
                title={zoomToSelectionLabel}
                onClick={() => setZoomWindow(clampZoomWindow(timeRange[0], timeRange[1]))}
              >
                <Maximize2Icon data-icon="inline-start" />
                {zoomToSelectionLabel}
              </Button>
              <Button
                variant="ghost"
                size="xs"
                data-testid="timeline-reset-btn"
                onClick={() => {
                  setDragPct(null);
                  setZoomWindow(null);
                  onChangeRange(undefined);
                }}
              >
                <RotateCcwIcon data-icon="inline-start" />
                {clearLabel}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Dynamic Time Ruler (re-scales live as user zooms; aligns with Perfetto left label rail when tracks are open) */}
      {spanMs > 0 && (
        <div className="flex items-center">
          {hasExtraTracks && (
            <div className="w-36 shrink-0 pr-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Tracks
            </div>
          )}
          <div
            data-testid="timeline-ruler"
            className="relative flex h-3.5 flex-1 items-center justify-between px-0.5 font-mono text-[10px] text-muted-foreground tabular-nums"
          >
            {ticks.map((t) => (
              <span key={t}>{formatOffset(viewStart - minTs + viewSpanMs * t)}</span>
            ))}
          </div>
        </div>
      )}

      {/* Chrome DevTools-Style Zoomable Overview Waterfall Canvas */}
      <div className="flex items-stretch">
        {hasExtraTracks && (
          <div className="flex w-36 shrink-0 items-center justify-between rounded-l-md border border-r-0 bg-sidebar/60 px-2 text-[11px] font-medium text-foreground">
            <span className="truncate">{title}</span>
            <span className="font-mono text-[10px] text-muted-foreground tabular-nums">{records.length}</span>
          </div>
        )}
        <div
          ref={trackRef}
          role="slider"
          tabIndex={0}
          aria-label={title}
          aria-valuemin={minTs}
          aria-valuemax={maxTs}
          aria-valuenow={timeRange ? timeRange[0] : viewStart}
          data-testid="timeline-waterfall-track"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => finalizeDrag(e.clientX)}
          onDoubleClick={() => {
            setDragPct(null);
            setZoomWindow(null);
            onChangeRange(undefined);
          }}
          onKeyDown={(e) => {
            if (e.key === '+' || e.key === '=') {
              e.preventDefault();
              applyZoomFactor(2);
            } else if (e.key === '-' || e.key === '_') {
              e.preventDefault();
              applyZoomFactor(0.5);
            } else if (e.key === '0') {
              e.preventDefault();
              setZoomWindow(null);
            } else if (e.key === 'ArrowLeft' && isZoomed) {
              e.preventDefault();
              panByRatio(-0.2);
            } else if (e.key === 'ArrowRight' && isZoomed) {
              e.preventDefault();
              panByRatio(0.2);
            } else if (e.key === 'Escape' && timeRange) {
              e.preventDefault();
              onChangeRange(undefined);
            }
          }}
          className={cn(
            'relative h-16 flex-1 cursor-crosshair touch-none overscroll-contain overflow-hidden border bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring',
            hasExtraTracks ? 'rounded-r-md' : 'w-full rounded-md'
          )}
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

        {visibleBars.length === 0 ? (
          <div className="flex size-full items-center justify-center text-xs text-muted-foreground">—</div>
        ) : (
          visibleBars.map(({ item: bar, leftPct, widthPct }) => {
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
                  left: `${leftPct}%`,
                  width: `${widthPct}%`,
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
      </div>

      {/* Perfetto-Style Synchronized Dimension Tracks (Hosts & Clients) */}
      {hasExtraTracks && (
        <div
          data-testid="timeline-perfetto-tracks"
          className="flex max-h-48 flex-col overflow-y-auto rounded-md border bg-background"
        >
          {[
            ...(showHostTracks
              ? [
                  {
                    group: 'hosts' as const,
                    label: hostTracksLabel,
                    open: hostsGroupOpen,
                    toggleOpen: () => setHostsGroupOpen((o) => !o),
                    tracks: hostTracks,
                    activeKeys: activeHosts,
                    onToggleKey: onToggleHostFilter
                  }
                ]
              : []),
            ...(showClientTracks
              ? [
                  {
                    group: 'clients' as const,
                    label: clientTracksLabel,
                    open: clientsGroupOpen,
                    toggleOpen: () => setClientsGroupOpen((o) => !o),
                    tracks: clientTracks,
                    activeKeys: activeClients,
                    onToggleKey: onToggleClientFilter
                  }
                ]
              : [])
          ].map((section, sectionIdx) => (
            <div key={section.group} className={cn(sectionIdx > 0 && 'border-t')}>
              <button
                type="button"
                data-testid={`timeline-track-group-header-${section.group}`}
                onClick={section.toggleOpen}
                className="flex w-full items-center gap-1.5 bg-muted/50 px-2 py-1 text-left text-[10px] font-semibold uppercase tracking-wide text-muted-foreground hover:bg-muted"
              >
                {section.open ? (
                  <ChevronDownIcon className="size-3 shrink-0" />
                ) : (
                  <ChevronRightIcon className="size-3 shrink-0" />
                )}
                <span>{section.label}</span>
                <span className="font-mono tabular-nums opacity-80">({section.tracks.length})</span>
              </button>

              {section.open &&
                section.tracks.map((track) => {
                  const isActive = section.activeKeys.includes(track.key);
                  const trackVisibleBars: {
                    readonly item: WaterfallItem;
                    readonly leftPct: number;
                    readonly widthPct: number;
                  }[] = [];
                  if (viewSpanMs > 0) {
                    for (const item of track.items) {
                      if (item.endTs < viewStart || item.startTs > viewEnd) continue;
                      const rawLeft = tsToPct(item.startTs);
                      const rawRight = tsToPct(item.endTs);
                      const leftPct = Math.max(0, Math.min(99.2, rawLeft));
                      const rightPct = Math.max(leftPct + 1.2, Math.min(100, rawRight));
                      trackVisibleBars.push({
                        item,
                        leftPct,
                        widthPct: Math.max(1.2, rightPct - leftPct)
                      });
                    }
                  }
                  const laneHeight = Math.max(4, Math.min(8, Math.floor(20 / track.laneCount)));

                  return (
                    <div
                      key={`${section.group}:${track.key}`}
                      data-testid="timeline-track-row"
                      data-track-group={section.group}
                      data-track-key={track.key}
                      className="flex h-7 items-stretch border-t border-border/60"
                    >
                      <button
                        type="button"
                        data-testid="timeline-track-label-btn"
                        aria-pressed={isActive}
                        title={`${track.label} (${track.count})`}
                        onClick={() => section.onToggleKey?.(track.key)}
                        className={cn(
                          'flex w-36 shrink-0 items-center justify-between gap-1 border-r px-2 text-left text-[11px] transition-colors',
                          isActive
                            ? 'bg-primary text-primary-foreground font-medium'
                            : 'bg-sidebar/40 text-foreground hover:bg-accent'
                        )}
                      >
                        <span className="truncate font-mono text-[10.5px]">{track.label}</span>
                        <span className="shrink-0 font-mono text-[10px] opacity-75 tabular-nums">
                          {track.count}
                        </span>
                      </button>

                      <div
                        data-testid="timeline-track-swimlane"
                        onPointerDown={handlePointerDown}
                        onPointerMove={handlePointerMove}
                        onPointerUp={(e) => finalizeDrag(e.clientX)}
                        onDoubleClick={() => {
                          setDragPct(null);
                          setZoomWindow(null);
                          onChangeRange(undefined);
                        }}
                        className="relative flex-1 cursor-crosshair overflow-hidden bg-muted/20"
                      >
                        {ticks.slice(1, -1).map((t) => (
                          <div
                            key={t}
                            aria-hidden="true"
                            style={{ left: `${t * 100}%` }}
                            className="pointer-events-none absolute inset-y-0 w-px bg-border/45"
                          />
                        ))}

                        {trackVisibleBars.map(({ item: bar, leftPct, widthPct }) => {
                          const topPct = (bar.lane / track.laneCount) * 76 + 12;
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
                            <button
                              key={bar.id}
                              type="button"
                              data-testid="timeline-track-bar"
                              data-record-id={bar.id}
                              title={bar.label}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectRecord?.(bar.id);
                              }}
                              style={{
                                left: `${leftPct}%`,
                                width: `${widthPct}%`,
                                top: `${topPct}%`,
                                height: `${laneHeight}px`
                              }}
                              className={cn(
                                'absolute flex cursor-pointer overflow-hidden rounded-[2px] p-0',
                                isSelected && 'z-10 ring-1 ring-foreground'
                              )}
                            >
                              <span style={{ width: `${bar.waitPct}%` }} className={cn('h-full shrink-0', toneWait)} />
                              <span className={cn('h-full flex-1', toneBar)} />
                            </button>
                          );
                        })}

                        {visibleFramePct && (
                          <div
                            aria-hidden="true"
                            style={{
                              left: `${visibleFramePct.left}%`,
                              width: `${Math.min(100 - visibleFramePct.left, visibleFramePct.width)}%`
                            }}
                            className="pointer-events-none absolute inset-y-0 z-10 border-x border-dashed border-primary/70 bg-primary/5"
                          />
                        )}

                        {activeRangePct && (
                          <>
                            <div
                              aria-hidden="true"
                              style={{ left: 0, width: `${activeRangePct[0]}%` }}
                              className="pointer-events-none absolute inset-y-0 z-20 bg-background/60"
                            />
                            <div
                              aria-hidden="true"
                              style={{ left: `${activeRangePct[1]}%`, right: 0 }}
                              className="pointer-events-none absolute inset-y-0 z-20 bg-background/60"
                            />
                            <div
                              aria-hidden="true"
                              style={{
                                left: `${activeRangePct[0]}%`,
                                width: `${Math.max(0.5, activeRangePct[1] - activeRangePct[0])}%`
                              }}
                              className="pointer-events-none absolute inset-y-0 z-30 border-x border-primary/80 bg-primary/6"
                            />
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
