// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TrafficRecord } from '@proxybro/core';
import { TimelineOverview } from '../src/components/TimelineOverview';

afterEach(() => {
  cleanup();
});

function makeRecord(id: string, startedAt: number, waitingMs: number, downloadingMs: number, status = 200): TrafficRecord {
  return {
    id,
    kind: 'https',
    method: 'GET',
    url: `https://api.example.com/${id}`,
    scheme: 'https',
    host: 'api.example.com',
    path: `/${id}`,
    query: '',
    status,
    contentType: 'application/json',
    requestHeaders: {},
    responseHeaders: {},
    client: { id: 'local:Chrome', kind: 'local', label: 'local:Chrome' },
    timing: {
      startedAt,
      waitingMs,
      downloadingMs,
      totalMs: waitingMs + downloadingMs
    },
    archived: false,
    mutations: []
  };
}

describe('TimelineOverview Chrome DevTools waterfall UX', () => {
  const base = 1_700_000_000_000;
  const records: TrafficRecord[] = [
    makeRecord('r1', base, 80, 40, 200),
    makeRecord('r2', base + 200, 120, 60, 503),
    makeRecord('r3', base + 500, 50, 150, 200),
    makeRecord('r4', base + 900, 40, 60, 404)
  ];

  it('renders horizontal waterfall bars with waiting/downloading phases and visible viewport frame', () => {
    render(
      <TimelineOverview
        records={records}
        visibleTimeSpan={[base + 200, base + 700]}
        selectedId="r2"
        onChangeRange={() => {}}
        title="Timeline Waterfall"
        clearLabel="Reset range"
        visibleFrameLabel="Visible viewport"
      />
    );

    const bars = screen.getAllByTestId('waterfall-bar');
    expect(bars).toHaveLength(4);
    expect(bars[0]?.getAttribute('data-record-id')).toBe('r1');
    expect(bars[1]?.getAttribute('data-record-id')).toBe('r2');

    // Visible viewport frame & legend are rendered with accurate left/width percentages
    const viewportFrame = screen.getByTestId('timeline-viewport-frame');
    expect(viewportFrame).toBeTruthy();
    expect(viewportFrame.style.left).not.toBe('');
    expect(viewportFrame.style.width).not.toBe('');
    expect(screen.getByTestId('timeline-viewport-legend').textContent).toContain('Visible viewport');
  });

  it('supports drag-selecting a time range to filter, and clearing via Reset button or double-click', () => {
    const onChangeRange = vi.fn();
    const { rerender } = render(
      <TimelineOverview
        records={records}
        onChangeRange={onChangeRange}
        title="Timeline Waterfall"
        clearLabel="Reset range"
      />
    );

    const track = screen.getByTestId('timeline-waterfall-track');
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 1000,
      bottom: 64,
      width: 1000,
      height: 64,
      x: 0,
      y: 0,
      toJSON: () => ({})
    });

    fireEvent.pointerDown(track, { button: 0, clientX: 200, pointerId: 1 });
    fireEvent.pointerMove(track, { clientX: 700, pointerId: 1 });
    fireEvent.pointerUp(track, { clientX: 700, pointerId: 1 });

    expect(onChangeRange).toHaveBeenCalledTimes(1);
    const [start, end] = onChangeRange.mock.calls[0]![0] as [number, number];
    expect(start).toBeGreaterThanOrEqual(base + 180);
    expect(end).toBeLessThanOrEqual(base + 750);
    expect(end).toBeGreaterThan(start);

    // Rerender with active timeRange -> selection overlay & Reset button appear
    rerender(
      <TimelineOverview
        records={records}
        timeRange={[start, end]}
        onChangeRange={onChangeRange}
        title="Timeline Waterfall"
        clearLabel="Reset range"
      />
    );
    expect(screen.getByTestId('timeline-selection-window')).toBeTruthy();
    fireEvent.click(screen.getByTestId('timeline-reset-btn'));
    expect(onChangeRange).toHaveBeenLastCalledWith(undefined);

    // Double-click also clears active range
    fireEvent.doubleClick(track);
    expect(onChangeRange).toHaveBeenLastCalledWith(undefined);
  });

  it('supports Chrome DevTools-style timeline scale zoom (buttons, wheel, zoom-to-range, and 1x reset)', () => {
    render(
      <TimelineOverview
        records={records}
        timeRange={[base + 150, base + 550]}
        onChangeRange={() => {}}
        title="Timeline Waterfall"
        clearLabel="Reset range"
        zoomInLabel="Zoom in timeline"
        zoomOutLabel="Zoom out timeline"
        zoomResetLabel="Reset zoom (1×)"
        zoomToSelectionLabel="Zoom to range"
      />
    );

    const zoomReadout = screen.getByTestId('timeline-zoom-level');
    expect(zoomReadout.textContent).toBe('1.0×');
    const rulerBefore = screen.getByTestId('timeline-ruler').textContent;

    // Click Zoom In (+) -> scales to 2.0× and rescales ruler ticks
    fireEvent.click(screen.getByTestId('timeline-zoom-in-btn'));
    expect(zoomReadout.textContent).toBe('2.0×');
    expect(screen.getByTestId('timeline-ruler').textContent).not.toBe(rulerBefore);

    // Native ctrl+wheel (trackpad pinch-zoom) calls preventDefault() so browser page NEVER zooms, while timeline zooms in
    const track = screen.getByTestId('timeline-waterfall-track');
    const pinchEvent = new WheelEvent('wheel', {
      deltaY: -40,
      ctrlKey: true,
      clientX: 500,
      cancelable: true,
      bubbles: true
    });
    act(() => {
      track.dispatchEvent(pinchEvent);
    });
    expect(pinchEvent.defaultPrevented).toBe(true);
    expect(Number.parseFloat(zoomReadout.textContent ?? '1')).toBeGreaterThan(2.0);

    // Click Zoom Out (-) reduces zoom level
    const zoomedLevel = Number.parseFloat(zoomReadout.textContent ?? '1');
    fireEvent.click(screen.getByTestId('timeline-zoom-out-btn'));
    expect(Number.parseFloat(zoomReadout.textContent ?? '1')).toBeLessThan(zoomedLevel);

    // Click Zoom to range zooms to the selected timeRange
    fireEvent.click(screen.getByTestId('timeline-zoom-selection-btn'));
    expect(Number.parseFloat(zoomReadout.textContent ?? '1')).toBeGreaterThan(2.0);

    // Click 1× reset returns scale to 1.0×
    fireEvent.click(screen.getByTestId('timeline-zoom-reset-btn'));
    expect(zoomReadout.textContent).toBe('1.0×');
  });
});
