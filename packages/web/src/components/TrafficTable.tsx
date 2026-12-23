import { useEffect, useMemo, useRef, useState } from 'react';
import {
  getStatusClass,
  type StreamFrame,
  type TrafficDisplayRow,
  type TrafficListEntry,
  type TrafficRecord
} from '@proxybro/core';
import {
  ArchiveIcon,
  ArrowDownIcon,
  ArrowDownLeftIcon,
  ArrowUpIcon,
  ArrowUpRightIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  Columns3Icon,
  RadioIcon,
  RotateCcwIcon,
  SparklesIcon
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { AppMessages } from '@/i18n/messages';
import { loadUiPreferences, saveUiPreferences } from '@/lib/ui-prefs';
import { cn } from '@/lib/utils';

interface TrafficTableProps {
  readonly rows: readonly TrafficDisplayRow[];
  readonly selectedRecordId?: string;
  readonly selectedFrameId?: string;
  readonly scrollToSelectedToken?: number;
  readonly sortBy?: TrafficColumnId | null;
  readonly sortDir?: 'asc' | 'desc';
  readonly onToggleSort?: (colId: TrafficColumnId) => void;
  readonly checkedRecordIds?: ReadonlySet<string>;
  readonly onChangeCheckedRecordIds?: (next: ReadonlySet<string>) => void;
  readonly onSelectRecord: (record: TrafficRecord) => void;
  readonly onSelectFrame: (record: TrafficRecord, frame: StreamFrame) => void;
  readonly onToggleGroup: (groupKey: string) => void;
  readonly onVisibleTimeSpanChange?: (span?: readonly [number, number]) => void;
  readonly messages: AppMessages;
}

export type TrafficColumnId =
  | 'seq'
  | 'status'
  | 'method'
  | 'path'
  | 'host'
  | 'client'
  | 'changes'
  | 'waterfall'
  | 'time';

interface ColumnConfig {
  readonly id: TrafficColumnId;
  readonly visible: boolean;
  readonly width: number;
  readonly defaultWidth: number;
  readonly minWidth: number;
  readonly flexible?: boolean;
  readonly customWidth?: boolean;
  readonly alignRight?: boolean;
}

const DEFAULT_COLUMNS: readonly ColumnConfig[] = [
  { id: 'seq', visible: true, width: 56, defaultWidth: 56, minWidth: 44 },
  { id: 'status', visible: true, width: 58, defaultWidth: 58, minWidth: 44 },
  { id: 'method', visible: true, width: 60, defaultWidth: 60, minWidth: 46 },
  { id: 'path', visible: true, width: 220, defaultWidth: 220, minWidth: 110, flexible: true },
  { id: 'host', visible: true, width: 132, defaultWidth: 132, minWidth: 72 },
  { id: 'client', visible: true, width: 104, defaultWidth: 104, minWidth: 64 },
  { id: 'changes', visible: true, width: 80, defaultWidth: 80, minWidth: 54 },
  { id: 'waterfall', visible: true, width: 88, defaultWidth: 88, minWidth: 60 },
  { id: 'time', visible: true, width: 62, defaultWidth: 62, minWidth: 48, alignRight: true }
];

const ROW_HEIGHT = 38;
const OVERSCAN = 12;

function getColumnLabel(id: TrafficColumnId, messages: AppMessages): string {
  switch (id) {
    case 'seq':
      return messages.colSeq;
    case 'status':
      return messages.colStatus;
    case 'method':
      return messages.colMethod;
    case 'path':
      return messages.colPath;
    case 'host':
      return messages.colHost;
    case 'client':
      return messages.colClient;
    case 'changes':
      return messages.colChanges;
    case 'waterfall':
      return messages.colWaterfall;
    case 'time':
      return messages.colTime;
  }
}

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

function formatFrameOffset(frameTs: number, streamStartTs: number): string {
  const delta = Math.max(0, frameTs - streamStartTs);
  if (delta < 1000) return `+${Math.round(delta)}ms`;
  return `+${(delta / 1000).toFixed(delta < 10_000 ? 1 : 0)}s`;
}

function rowTimeBounds(row: TrafficDisplayRow): readonly [number, number] {
  if (row.rowType === 'group') {
    const start = row.oldest.timestamp;
    const latestEnd =
      row.latest.entryType === 'record'
        ? row.latest.timestamp + Math.max(1, row.latest.record.timing.totalMs)
        : row.latest.timestamp + 1;
    return [start, Math.max(start + 1, latestEnd)];
  }
  const s = row.entry.timestamp;
  const e =
    row.entry.entryType === 'record' ? s + Math.max(1, row.entry.record.timing.totalMs) : s + 1;
  return [s, e];
}

function entryLabelSeq(entry: TrafficListEntry, fallbackNum: number): string {
  if (entry.entryType === 'stream_frame') {
    return `#${entry.record.seq ?? '?'}.${entry.frameIndex}`;
  }
  return `#${entry.record.seq ?? fallbackNum}`;
}

function loadInitialColumns(): readonly ColumnConfig[] {
  const saved = loadUiPreferences().trafficColumns;
  if (!saved || saved.length === 0) return DEFAULT_COLUMNS;
  const byId = new Map<TrafficColumnId, ColumnConfig>(DEFAULT_COLUMNS.map((c) => [c.id, c]));
  const result: ColumnConfig[] = [];
  const seen = new Set<TrafficColumnId>();
  for (const item of saved) {
    const base = byId.get(item.id as TrafficColumnId);
    if (!base || seen.has(base.id)) continue;
    seen.add(base.id);
    result.push({
      ...base,
      visible: item.visible,
      width: Math.max(base.minWidth, Math.min(680, item.width)),
      ...(item.customWidth ? { customWidth: true } : {})
    });
  }
  for (const base of DEFAULT_COLUMNS) {
    if (!seen.has(base.id)) result.push(base);
  }
  if (!result.some((c) => c.visible)) {
    return DEFAULT_COLUMNS;
  }
  return result;
}

export function TrafficTable({
  rows,
  selectedRecordId,
  selectedFrameId,
  scrollToSelectedToken = 0,
  sortBy = null,
  sortDir = 'desc',
  onToggleSort,
  checkedRecordIds,
  onChangeCheckedRecordIds,
  onSelectRecord,
  onSelectFrame,
  onToggleGroup,
  onVisibleTimeSpanChange,
  messages
}: TrafficTableProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const anchorRowIdxRef = useRef<number | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(540);
  const [columns, setColumns] = useState<readonly ColumnConfig[]>(loadInitialColumns);
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);
  const [draggingColId, setDraggingColId] = useState<TrafficColumnId | null>(null);
  const [dragOverColId, setDragOverColId] = useState<TrafficColumnId | null>(null);
  const [flashRowKey, setFlashRowKey] = useState<string | null>(null);

  const isFirstColumnsRender = useRef(true);
  useEffect(() => {
    if (isFirstColumnsRender.current) {
      isFirstColumnsRender.current = false;
      return;
    }
    saveUiPreferences({
      trafficColumns: columns.map((c) => ({
        id: c.id,
        visible: c.visible,
        width: c.width,
        ...(c.customWidth ? { customWidth: true } : {})
      }))
    });
  }, [columns]);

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

  // Close column editor popover on outside click or Escape
  useEffect(() => {
    if (!columnsMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setColumnsMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setColumnsMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [columnsMenuOpen]);

  const visibleColumns = useMemo(() => columns.filter((c) => c.visible), [columns]);

  const gridTemplateColumns = useMemo(() => {
    const tracks = visibleColumns.map((col) =>
      col.flexible && !col.customWidth ? `minmax(${col.minWidth}px, 1fr)` : `${col.width}px`
    );
    return `${tracks.join(' ')} 24px`;
  }, [visibleColumns]);

  const minTableWidth = useMemo(() => {
    const sum = visibleColumns.reduce((acc, col) => acc + (col.flexible && !col.customWidth ? col.minWidth : col.width), 0);
    return sum + Math.max(0, visibleColumns.length) * 8 + 48;
  }, [visibleColumns]);

  const toggleColumnVisible = (id: TrafficColumnId) => {
    setColumns((prev) => {
      const visibleCount = prev.filter((c) => c.visible).length;
      return prev.map((c) => {
        if (c.id !== id) return c;
        if (c.visible && visibleCount <= 1) return c;
        return { ...c, visible: !c.visible };
      });
    });
  };

  const moveColumn = (id: TrafficColumnId, delta: -1 | 1) => {
    setColumns((prev) => {
      const idx = prev.findIndex((c) => c.id === id);
      const nextIdx = idx + delta;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item!);
      return copy;
    });
  };

  const reorderColumn = (sourceId: TrafficColumnId, targetId: TrafficColumnId) => {
    if (sourceId === targetId) return;
    setColumns((prev) => {
      const fromIdx = prev.findIndex((c) => c.id === sourceId);
      const toIdx = prev.findIndex((c) => c.id === targetId);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved!);
      return copy;
    });
  };

  const startColumnResize = (col: ColumnConfig, e: React.PointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const headerCell = e.currentTarget.parentElement;
    const measured = headerCell ? Math.round(headerCell.getBoundingClientRect().width) : 0;
    const startWidth = measured > 0 ? measured : col.width;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const nextWidth = Math.max(col.minWidth, Math.min(680, Math.round(startWidth + dx)));
      setColumns((prev) =>
        prev.map((c) => (c.id === col.id ? { ...c, width: nextWidth, customWidth: true } : c))
      );
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const resetColumnWidth = (id: TrafficColumnId) => {
    setColumns((prev) =>
      prev.map((c) => (c.id === id ? { ...c, width: c.defaultWidth, customWidth: false } : c))
    );
  };

  const totalHeight = rows.length * ROW_HEIGHT;
  const firstVisibleIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT));
  const visibleRowCount = Math.max(1, Math.ceil(viewportHeight / ROW_HEIGHT));
  const lastVisibleIdx = Math.min(rows.length, firstVisibleIdx + visibleRowCount);

  const startIndex = Math.max(0, firstVisibleIdx - OVERSCAN);
  const endIndex = Math.min(rows.length, lastVisibleIdx + OVERSCAN);
  const visibleSlice = rows.slice(startIndex, endIndex);

  const { tableMinTs, tableSpanMs } = useMemo(() => {
    if (rows.length === 0) return { tableMinTs: 0, tableSpanMs: 1 };
    let min = Infinity;
    let max = -Infinity;
    for (const row of rows) {
      const [s, e] = rowTimeBounds(row);
      if (s < min) min = s;
      if (e > max) max = e;
    }
    return { tableMinTs: min, tableSpanMs: Math.max(1, max - min) };
  }, [rows]);

  const lastHandledScrollTokenRef = useRef(0);
  const pendingScrollTargetRef = useRef<{
    readonly token: number;
    readonly recordId: string;
    readonly frameId: string | undefined;
  } | null>(null);

  // 1-click scroll & flash back to the currently selected traffic row ONLY when
  // `scrollToSelectedToken` explicitly increments (never on normal row clicks, live traffic, or resize).
  useEffect(() => {
    if (!scrollToSelectedToken || !selectedRecordId) return;
    if (scrollToSelectedToken > lastHandledScrollTokenRef.current) {
      pendingScrollTargetRef.current = {
        token: scrollToSelectedToken,
        recordId: selectedRecordId,
        frameId: selectedFrameId
      };
    }

    const pending = pendingScrollTargetRef.current;
    if (!pending) return;
    if (pending.recordId !== selectedRecordId || pending.frameId !== selectedFrameId) {
      // User clicked a different traffic item before any pending jump resolved — cancel pending jump!
      lastHandledScrollTokenRef.current = pending.token;
      pendingScrollTargetRef.current = null;
      return;
    }

    const targetIdx = rows.findIndex((row) => {
      if (row.rowType === 'group') {
        return row.entries.some((e) =>
          selectedFrameId
            ? e.entryType === 'stream_frame' && e.record.id === selectedRecordId && e.frame.id === selectedFrameId
            : e.entryType === 'record' && e.record.id === selectedRecordId
        );
      }
      const e = row.entry;
      return selectedFrameId
        ? e.entryType === 'stream_frame' && e.record.id === selectedRecordId && e.frame.id === selectedFrameId
        : e.entryType === 'record' && e.record.id === selectedRecordId;
    });
    if (targetIdx < 0) return;

    lastHandledScrollTokenRef.current = pending.token;
    pendingScrollTargetRef.current = null;

    const targetTop = Math.max(
      0,
      targetIdx * ROW_HEIGHT - Math.floor(viewportHeight / 2) + Math.floor(ROW_HEIGHT / 2)
    );
    if (containerRef.current) {
      containerRef.current.scrollTop = targetTop;
    }
    setScrollTop(targetTop);
    const key = rows[targetIdx]!.key;
    setFlashRowKey(key);
    const timer = window.setTimeout(() => {
      setFlashRowKey((prev) => (prev === key ? null : prev));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [scrollToSelectedToken, rows, selectedRecordId, selectedFrameId, viewportHeight]);

  // Report the exact time span of rows currently visible in the viewport to TimelineOverview
  useEffect(() => {
    if (!onVisibleTimeSpanChange) return;
    const inView = rows.slice(firstVisibleIdx, lastVisibleIdx);
    if (inView.length === 0) {
      onVisibleTimeSpanChange(undefined);
      return;
    }
    let min = Infinity;
    let max = -Infinity;
    for (const row of inView) {
      const [s, e] = rowTimeBounds(row);
      if (s < min) min = s;
      if (e > max) max = e;
    }
    onVisibleTimeSpanChange([min, max]);
  }, [rows, firstVisibleIdx, lastVisibleIdx, onVisibleTimeSpanChange]);

  if (rows.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
        <p className="text-sm font-medium text-foreground">{messages.emptyTrafficTitle}</p>
        <p className="max-w-md text-xs text-muted-foreground">{messages.emptyTrafficHint}</p>
      </div>
    );
  }

  const selectEntry = (entry: TrafficListEntry) => {
    if (entry.entryType === 'stream_frame') {
      onSelectFrame(entry.record, entry.frame);
    } else {
      onSelectRecord(entry.record);
    }
  };

  const isEntrySelected = (entry: TrafficListEntry): boolean =>
    entry.entryType === 'stream_frame'
      ? entry.record.id === selectedRecordId && entry.frame.id === selectedFrameId
      : entry.record.id === selectedRecordId && !selectedFrameId;

  const getRowRecordIds = (row: TrafficDisplayRow): readonly string[] => {
    if (row.rowType === 'group') {
      return [...new Set(row.entries.map((e) => e.record.id))];
    }
    return [row.entry.record.id];
  };

  const isRowChecked = (row: TrafficDisplayRow): boolean => {
    if (!checkedRecordIds || checkedRecordIds.size === 0) return false;
    return getRowRecordIds(row).every((id) => checkedRecordIds.has(id));
  };

  const handleToggleRowChecked = (rowIdx: number, shiftKey: boolean) => {
    if (!onChangeCheckedRecordIds) return;
    const next = new Set(checkedRecordIds ?? []);
    if (shiftKey && anchorRowIdxRef.current !== null) {
      const lo = Math.min(anchorRowIdxRef.current, rowIdx);
      const hi = Math.max(anchorRowIdxRef.current, rowIdx);
      for (let idx = lo; idx <= hi; idx += 1) {
        const r = rows[idx];
        if (!r) continue;
        for (const id of getRowRecordIds(r)) next.add(id);
      }
    } else {
      const r = rows[rowIdx];
      if (!r) return;
      const ids = getRowRecordIds(r);
      const allChecked = ids.every((id) => next.has(id));
      for (const id of ids) {
        if (allChecked) next.delete(id);
        else next.add(id);
      }
      anchorRowIdxRef.current = rowIdx;
    }
    onChangeCheckedRecordIds(next);
  };

  const handleRowPointerClick = (
    rowIdx: number,
    entry: TrafficListEntry,
    e: React.MouseEvent
  ) => {
    if (onChangeCheckedRecordIds && (e.shiftKey || e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      handleToggleRowChecked(rowIdx, e.shiftKey);
      return;
    }
    if (onChangeCheckedRecordIds && checkedRecordIds && checkedRecordIds.size > 0) {
      onChangeCheckedRecordIds(new Set());
    }
    anchorRowIdxRef.current = rowIdx;
    selectEntry(entry);
  };

  const renderGroupCell = (
    colId: TrafficColumnId,
    row: Extract<TrafficDisplayRow, { readonly rowType: 'group' }>,
    fallbackNum: number
  ) => {
    const { latest, oldest, count, expanded } = row;
    const isStreamFrameGroup = latest.entryType === 'stream_frame';
    const record = latest.record;
    const previewText = isStreamFrameGroup
      ? latest.frame.data.replace(/\s+/g, ' ').trim() || `[${latest.frame.opcode}]`
      : `${record.path}${record.query ? `?${record.query}` : ''}`;
    const [gStart, gEnd] = rowTimeBounds(row);
    const leftPct = Math.max(0, Math.min(92, ((gStart - tableMinTs) / tableSpanMs) * 100));
    const widthPct = Math.max(4, Math.min(100 - leftPct, (Math.max(1, gEnd - gStart) / tableSpanMs) * 100));

    switch (colId) {
      case 'seq':
        return (
          <span key={colId} className="flex min-w-0 items-center gap-1">
            <button
              type="button"
              data-testid="group-toggle-btn"
              aria-label={expanded ? messages.groupCollapseLabel : messages.groupExpandLabel}
              onClick={(e) => {
                e.stopPropagation();
                onToggleGroup(row.key);
              }}
              className="inline-flex size-4 shrink-0 items-center justify-center rounded hover:bg-muted-foreground/20"
            >
              {expanded ? <ChevronDownIcon className="size-3" /> : <ChevronRightIcon className="size-3" />}
            </button>
            <span
              data-testid="traffic-row-seq"
              className="truncate font-mono text-[11px] text-muted-foreground tabular-nums"
            >
              {entryLabelSeq(latest, fallbackNum)}
            </span>
          </span>
        );
      case 'status':
        return isStreamFrameGroup ? (
          <span
            key={colId}
            className={cn(
              'inline-flex items-center gap-0.5 truncate font-mono text-[11px] font-semibold',
              latest.frame.opcode === 'close'
                ? 'text-status-warn'
                : latest.frame.direction === 'in'
                  ? 'text-primary'
                  : 'text-status-ok'
            )}
          >
            {latest.frame.direction === 'in' ? (
              <ArrowDownLeftIcon className="size-3 shrink-0" />
            ) : (
              <ArrowUpRightIcon className="size-3 shrink-0" />
            )}
            <span>{latest.frame.opcode === 'close' ? 'CLS' : latest.frame.direction === 'in' ? 'IN' : 'OUT'}</span>
          </span>
        ) : (
          <span key={colId} className={cn('truncate font-mono font-semibold tabular-nums', statusColorClass(record))}>
            {record.error ? 'ERR' : (record.status ?? '…')}
          </span>
        );
      case 'method':
        return (
          <span
            key={colId}
            className={cn('flex min-w-0 items-center gap-1 font-mono font-medium', isStreamFrameGroup && 'text-[11px] text-primary')}
          >
            {(isStreamFrameGroup || record.kind === 'ws' || record.kind === 'sse') && (
              <RadioIcon className="size-3 shrink-0 text-primary" />
            )}
            <span className="truncate">
              {isStreamFrameGroup ? (record.kind === 'sse' ? 'SSE' : 'WS') : record.method}
            </span>
          </span>
        );
      case 'path':
        return (
          <span key={colId} className="flex min-w-0 items-center gap-1.5" title={previewText}>
            <Badge
              variant="secondary"
              data-testid="group-count-badge"
              className="h-4 shrink-0 px-1.5 font-mono text-[10px] font-semibold text-primary tabular-nums"
            >
              ×{count}
            </Badge>
            {isStreamFrameGroup && (
              <span className="shrink-0 rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground max-sm:hidden">
                {latest.frame.event ? `${record.path} · ${latest.frame.event}` : record.path}
              </span>
            )}
            <span className="truncate font-mono text-foreground">{previewText}</span>
          </span>
        );
      case 'host':
        return (
          <span key={colId} className="truncate font-mono text-muted-foreground" title={record.host}>
            {record.host}
          </span>
        );
      case 'client':
        return (
          <span key={colId} className="truncate text-muted-foreground" title={record.client.label}>
            {record.client.label}
          </span>
        );
      case 'changes':
        return (
          <span key={colId} className="truncate font-mono text-[10px] text-muted-foreground">
            {entryLabelSeq(oldest, 1)}–{entryLabelSeq(latest, count)}
          </span>
        );
      case 'waterfall':
        return (
          <span key={colId} className="relative flex h-3 w-full items-center rounded-xs bg-muted/60">
            <span
              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
              className={cn('absolute h-2 rounded-[2px] opacity-80', isStreamFrameGroup ? 'bg-primary' : barColorClass(record))}
            />
          </span>
        );
      case 'time':
        return (
          <span key={colId} className="truncate text-right font-mono text-muted-foreground tabular-nums">
            {isStreamFrameGroup
              ? formatFrameOffset(latest.frame.timestamp, record.timing.startedAt)
              : `${record.timing.totalMs}ms`}
          </span>
        );
    }
  };

  const renderStreamFrameCell = (
    colId: TrafficColumnId,
    entry: Extract<TrafficListEntry, { readonly entryType: 'stream_frame' }>
  ) => {
    const { record, frame, frameIndex } = entry;
    const parentNum = record.seq ?? '?';
    const leftPct = Math.max(0, Math.min(96, ((frame.timestamp - tableMinTs) / tableSpanMs) * 100));
    const isClose = frame.opcode === 'close';
    const isIn = frame.direction === 'in';
    const previewText = frame.data.replace(/\s+/g, ' ').trim() || `[${frame.opcode}]`;
    const mutations = frame.mutations ?? [];

    switch (colId) {
      case 'seq':
        return (
          <span
            key={colId}
            data-testid="traffic-row-seq"
            className="truncate font-mono text-[11px] text-primary/80 tabular-nums"
          >
            #{parentNum}.{frameIndex}
          </span>
        );
      case 'status':
        return (
          <span
            key={colId}
            className={cn(
              'inline-flex items-center gap-0.5 truncate font-mono text-[11px] font-semibold',
              isClose ? 'text-status-warn' : isIn ? 'text-primary' : 'text-status-ok'
            )}
          >
            {isIn ? (
              <ArrowDownLeftIcon className="size-3 shrink-0" />
            ) : (
              <ArrowUpRightIcon className="size-3 shrink-0" />
            )}
            <span>{isClose ? 'CLS' : isIn ? 'IN' : 'OUT'}</span>
          </span>
        );
      case 'method':
        return (
          <span key={colId} className="flex min-w-0 items-center gap-1 font-mono text-[11px] font-medium text-primary">
            <RadioIcon className="size-3 shrink-0" />
            <span className="truncate">{record.kind === 'sse' ? 'SSE' : 'WS'}</span>
          </span>
        );
      case 'path':
        return (
          <span key={colId} className="flex min-w-0 items-center gap-1.5" title={`${record.path} · ${previewText}`}>
            <span className="shrink-0 rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground max-sm:hidden">
              {frame.event ? `${record.path} · ${frame.event}` : record.path}
            </span>
            <span className="truncate font-mono text-foreground">{previewText}</span>
          </span>
        );
      case 'host':
        return (
          <span key={colId} className="truncate font-mono text-muted-foreground" title={record.host}>
            {record.host}
          </span>
        );
      case 'client':
        return (
          <span key={colId} className="truncate text-muted-foreground" title={record.client.label}>
            {record.client.label}
          </span>
        );
      case 'changes':
        return (
          <span key={colId} className="flex min-w-0 items-center gap-1">
            {mutations.length > 0 ? (
              <Badge variant="secondary" className="h-5 gap-1 px-1.5 text-[11px] text-mutation">
                <SparklesIcon className="size-2.5" />
                {mutations[0]?.kind}
              </Badge>
            ) : (
              <span className="text-muted-foreground/50">—</span>
            )}
          </span>
        );
      case 'waterfall':
        return (
          <span key={colId} className="relative flex h-3 w-full items-center rounded-xs bg-muted/60">
            <span
              style={{ left: `${leftPct}%` }}
              className={cn(
                'absolute h-2 w-1.5 rounded-full',
                isClose ? 'bg-status-warn' : isIn ? 'bg-primary' : 'bg-status-ok'
              )}
            />
          </span>
        );
      case 'time':
        return (
          <span key={colId} className="truncate text-right font-mono text-muted-foreground tabular-nums">
            {formatFrameOffset(frame.timestamp, record.timing.startedAt)}
          </span>
        );
    }
  };

  const renderRecordCell = (
    colId: TrafficColumnId,
    record: TrafficRecord,
    fallbackNum: number
  ) => {
    const isStream = record.kind === 'ws' || record.kind === 'sse';
    const displayNum = record.seq ?? fallbackNum;
    const leftPct = Math.max(0, Math.min(92, ((record.timing.startedAt - tableMinTs) / tableSpanMs) * 100));
    const widthPct = Math.max(
      4,
      Math.min(100 - leftPct, (Math.max(1, record.timing.totalMs) / tableSpanMs) * 100)
    );
    const waitPct =
      record.timing.totalMs > 0
        ? Math.min(100, Math.max(15, Math.round((record.timing.waitingMs / record.timing.totalMs) * 100)))
        : 50;

    switch (colId) {
      case 'seq':
        return (
          <span
            key={colId}
            data-testid="traffic-row-seq"
            className="truncate font-mono text-[11px] text-muted-foreground tabular-nums"
          >
            #{displayNum}
          </span>
        );
      case 'status':
        return (
          <span key={colId} className={cn('truncate font-mono font-semibold tabular-nums', statusColorClass(record))}>
            {record.error ? 'ERR' : (record.status ?? '…')}
          </span>
        );
      case 'method':
        return (
          <span key={colId} className="flex min-w-0 items-center gap-1 font-mono font-medium">
            {isStream && <RadioIcon className="size-3 shrink-0 text-primary" />}
            <span className="truncate">{record.method}</span>
          </span>
        );
      case 'path':
        return (
          <span
            key={colId}
            className="flex min-w-0 items-center gap-1.5"
            title={`${record.path}${record.query ? `?${record.query}` : ''}`}
          >
            {record.archived && <ArchiveIcon className="size-3 shrink-0 text-muted-foreground" />}
            <span data-testid="traffic-row-path" className="truncate font-mono text-foreground">
              {record.path}
              {record.query ? `?${record.query}` : ''}
            </span>
          </span>
        );
      case 'host':
        return (
          <span
            key={colId}
            data-testid="traffic-row-host"
            className="truncate font-mono text-muted-foreground"
            title={record.host}
          >
            {record.host}
          </span>
        );
      case 'client':
        return (
          <span key={colId} className="truncate text-muted-foreground" title={record.client.label}>
            {record.client.label}
          </span>
        );
      case 'changes':
        return (
          <span key={colId} className="flex min-w-0 items-center gap-1">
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
        );
      case 'waterfall':
        return (
          <span key={colId} className="relative flex h-3 w-full items-center rounded-xs bg-muted/60">
            <span
              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
              className="absolute flex h-2 overflow-hidden rounded-[2px]"
            >
              <span style={{ width: `${waitPct}%` }} className={cn('h-full opacity-45', barColorClass(record))} />
              <span className={cn('h-full flex-1', barColorClass(record))} />
            </span>
          </span>
        );
      case 'time':
        return (
          <span key={colId} className="truncate text-right font-mono text-muted-foreground tabular-nums">
            {record.timing.totalMs}ms
          </span>
        );
    }
  };

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-x-auto">
      <div className="flex min-h-0 flex-1 flex-col" style={{ minWidth: `${minTableWidth}px` }}>
        {/* Editable & Drag-Resizable Column Header */}
        <div
          role="row"
          data-testid="traffic-table-header"
          style={{ gridTemplateColumns }}
          className="relative grid items-center gap-2 border-b bg-muted/50 px-3 py-1.5 text-xs font-medium text-muted-foreground select-none"
        >
          {visibleColumns.map((col) => {
            const isSorted = sortBy === col.id;
            return (
              <div
                key={col.id}
                draggable={true}
                data-testid={`col-header-${col.id}`}
                data-col-id={col.id}
                aria-sort={isSorted ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                onClick={() => onToggleSort?.(col.id)}
                onDragStart={(e) => {
                  setDraggingColId(col.id);
                  e.dataTransfer?.setData('text/plain', col.id);
                  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                  if (dragOverColId !== col.id) setDragOverColId(col.id);
                }}
                onDragLeave={() => {
                  if (dragOverColId === col.id) setDragOverColId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const sourceId = (draggingColId ?? e.dataTransfer?.getData('text/plain')) as TrafficColumnId | '';
                  if (sourceId) reorderColumn(sourceId, col.id);
                  setDraggingColId(null);
                  setDragOverColId(null);
                }}
                onDragEnd={() => {
                  setDraggingColId(null);
                  setDragOverColId(null);
                }}
                className={cn(
                  'relative flex min-w-0 cursor-pointer items-center gap-1 pr-1.5 hover:text-foreground',
                  col.alignRight && 'justify-end',
                  isSorted && 'text-primary font-semibold',
                  draggingColId === col.id && 'opacity-45',
                  dragOverColId === col.id && draggingColId !== col.id && 'border-l-2 border-l-primary pl-1'
                )}
              >
                <span className="truncate">{getColumnLabel(col.id, messages)}</span>
                {isSorted &&
                  (sortDir === 'asc' ? (
                    <ArrowUpIcon data-testid={`col-sort-asc-${col.id}`} className="size-3 shrink-0 text-primary" />
                  ) : (
                    <ArrowDownIcon data-testid={`col-sort-desc-${col.id}`} className="size-3 shrink-0 text-primary" />
                  ))}
                <span
                  role="separator"
                  draggable={false}
                  aria-orientation="vertical"
                  aria-label={`${messages.columnsResizeHint}: ${getColumnLabel(col.id, messages)}`}
                  title={messages.columnsResizeHint}
                  data-testid={`col-resize-${col.id}`}
                  onClick={(e) => e.stopPropagation()}
                  onDragStart={(e) => e.preventDefault()}
                  onPointerDown={(e) => startColumnResize(col, e)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    resetColumnWidth(col.id);
                  }}
                  className="absolute top-0 -right-1 bottom-0 z-10 w-2 cursor-col-resize rounded hover:bg-primary/40"
                />
              </div>
            );
          })}

          {/* Column Visibility & Reorder Popover Button */}
          <div ref={popoverRef} className="relative flex justify-end">
            <Button
              size="icon-xs"
              variant={columnsMenuOpen ? 'secondary' : 'ghost'}
              aria-label={messages.columnsCustomize}
              title={messages.columnsCustomize}
              data-testid="columns-config-btn"
              onClick={() => setColumnsMenuOpen((o) => !o)}
            >
              <Columns3Icon className="size-3.5" />
            </Button>

            {columnsMenuOpen && (
              <div
                data-testid="columns-config-popover"
                className="absolute top-7 right-0 z-40 w-56 rounded-lg border bg-popover p-2 text-xs text-popover-foreground shadow-lg"
              >
                <div className="mb-1.5 flex items-center justify-between border-b pb-1.5">
                  <span className="font-semibold">{messages.columnsCustomize}</span>
                  <Button
                    size="xs"
                    variant="ghost"
                    data-testid="columns-reset-btn"
                    onClick={() => setColumns(DEFAULT_COLUMNS)}
                  >
                    <RotateCcwIcon data-icon="inline-start" />
                    {messages.columnsReset}
                  </Button>
                </div>

                <div className="flex flex-col gap-1">
                  {columns.map((col, idx) => (
                    <div
                      key={col.id}
                      className="flex items-center justify-between gap-1.5 rounded px-1.5 py-1 hover:bg-muted/60"
                    >
                      <label className="flex flex-1 cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          data-testid={`col-toggle-${col.id}`}
                          checked={col.visible}
                          onChange={() => toggleColumnVisible(col.id)}
                          className="accent-primary"
                        />
                        <span className="truncate">{getColumnLabel(col.id, messages)}</span>
                      </label>
                      <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                        {col.width}px
                      </span>
                      <div className="flex items-center gap-0.5">
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          disabled={idx === 0}
                          aria-label={`Move ${col.id} left`}
                          data-testid={`col-move-up-${col.id}`}
                          onClick={() => moveColumn(col.id, -1)}
                        >
                          <ArrowUpIcon className="size-3" />
                        </Button>
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          disabled={idx === columns.length - 1}
                          aria-label={`Move ${col.id} right`}
                          data-testid={`col-move-down-${col.id}`}
                          onClick={() => moveColumn(col.id, 1)}
                        >
                          <ArrowDownIcon className="size-3" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Virtualized Rows */}
        <div
          ref={containerRef}
          role="listbox"
          aria-multiselectable="true"
          aria-label={messages.paneTraffic}
          tabIndex={0}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && onChangeCheckedRecordIds && checkedRecordIds && checkedRecordIds.size > 0) {
              onChangeCheckedRecordIds(new Set());
            }
          }}
          className="min-h-0 flex-1 overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <div style={{ height: `${totalHeight}px`, position: 'relative' }}>
            <div style={{ transform: `translateY(${startIndex * ROW_HEIGHT}px)` }}>
              {visibleSlice.map((row, sliceIdx) => {
                const rowIdx = startIndex + sliceIdx;
                const fallbackNum = rows.length - rowIdx;
                const checked = isRowChecked(row);
                if (row.rowType === 'group') {
                  const { latest, count, expanded } = row;
                  const selected = !expanded && row.entries.some((e) => isEntrySelected(e));
                  const isStreamFrameGroup = latest.entryType === 'stream_frame';
                  const record = latest.record;

                  return (
                    <div
                      key={row.key}
                      role="option"
                      aria-selected={selected || checked}
                      aria-expanded={expanded}
                      data-entry-type="group"
                      data-group-key={row.key}
                      data-group-count={count}
                      data-record-id={record.id}
                      data-multi-selected={checked ? 'true' : undefined}
                      data-jump-highlighted={flashRowKey === row.key ? 'true' : undefined}
                      tabIndex={-1}
                      onClick={(e) => handleRowPointerClick(rowIdx, latest, e)}
                      style={{ height: `${ROW_HEIGHT}px`, gridTemplateColumns }}
                      className={cn(
                        'grid w-full cursor-pointer items-center gap-2 border-b border-border/60 border-l-2 px-3 text-left text-xs select-none transition-colors',
                        isStreamFrameGroup
                          ? 'border-l-primary/70 bg-primary/[0.06]'
                          : 'border-l-muted-foreground/50 bg-muted/30',
                        selected
                          ? 'bg-accent text-accent-foreground border-l-primary'
                          : 'hover:bg-muted/70 text-foreground',
                        checked && 'bg-primary/15 border-l-primary ring-1 ring-inset ring-primary/35',
                        flashRowKey === row.key && 'ring-2 ring-inset ring-primary',
                        record.archived && 'opacity-55'
                      )}
                    >
                      {visibleColumns.map((col) => renderGroupCell(col.id, row, fallbackNum))}
                      <span aria-hidden="true" />
                    </div>
                  );
                }

                const { entry, groupMember } = row;
                if (entry.entryType === 'stream_frame') {
                  const { record, frame } = entry;
                  const selected = isEntrySelected(entry);

                  return (
                    <div
                      key={row.key}
                      role="option"
                      aria-selected={selected || checked}
                      data-entry-type="stream_frame"
                      data-group-member={groupMember ? 'true' : undefined}
                      data-record-id={record.id}
                      data-frame-id={frame.id}
                      data-multi-selected={checked ? 'true' : undefined}
                      data-jump-highlighted={flashRowKey === row.key ? 'true' : undefined}
                      tabIndex={-1}
                      onClick={(e) => handleRowPointerClick(rowIdx, entry, e)}
                      style={{ height: `${ROW_HEIGHT}px`, gridTemplateColumns }}
                      className={cn(
                        'grid w-full cursor-pointer items-center gap-2 border-b border-border/60 border-l-2 border-l-primary/50 px-3 text-left text-xs select-none transition-colors',
                        groupMember && 'border-l-primary/30 pl-5',
                        selected
                          ? 'bg-accent text-accent-foreground border-l-primary'
                          : 'bg-primary/[0.03] text-foreground hover:bg-muted/60',
                        checked && 'bg-primary/15 border-l-primary ring-1 ring-inset ring-primary/35',
                        flashRowKey === row.key && 'ring-2 ring-inset ring-primary',
                        record.archived && 'opacity-55'
                      )}
                    >
                      {visibleColumns.map((col) => renderStreamFrameCell(col.id, entry))}
                      <span aria-hidden="true" />
                    </div>
                  );
                }

                const { record } = entry;
                const selected = isEntrySelected(entry);

                return (
                  <div
                    key={row.key}
                    role="option"
                    aria-selected={selected || checked}
                    data-entry-type="record"
                    data-group-member={groupMember ? 'true' : undefined}
                    data-record-id={record.id}
                    data-multi-selected={checked ? 'true' : undefined}
                    data-jump-highlighted={flashRowKey === row.key ? 'true' : undefined}
                    tabIndex={-1}
                    onClick={(e) => handleRowPointerClick(rowIdx, entry, e)}
                    style={{ height: `${ROW_HEIGHT}px`, gridTemplateColumns }}
                    className={cn(
                      'grid w-full cursor-pointer items-center gap-2 border-b border-border/60 px-3 text-left text-xs select-none transition-colors',
                      groupMember && 'border-l-2 border-l-muted-foreground/30 pl-5',
                      selected
                        ? 'bg-accent text-accent-foreground border-l-2 border-l-primary'
                        : 'hover:bg-muted/60 text-foreground',
                      checked && 'bg-primary/15 border-l-2 border-l-primary ring-1 ring-inset ring-primary/35',
                      flashRowKey === row.key && 'ring-2 ring-inset ring-primary',
                      record.archived && 'opacity-55'
                    )}
                  >
                    {visibleColumns.map((col) => renderRecordCell(col.id, record, fallbackNum))}
                    <span aria-hidden="true" />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
