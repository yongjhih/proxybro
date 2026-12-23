// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import {
  HostPasskeyApprovalDialog,
  RemotePairingDialog,
  WritePasskeyPromptDialog
} from '../src/components/PasskeyDialogs';
import { MESSAGES } from '../src/i18n/messages';

// Mock WebAuthn helpers so Passkey UX flows can be tested deterministically in jsdom
const mockAssertPasskey = vi.fn().mockResolvedValue({
  credentialId: 'host-cred-test',
  publicKeySpki: 'spki-test',
  authenticatorData: 'auth-data',
  clientDataJSON: 'client-data',
  signature: 'sig'
});
const mockRegisterPasskey = vi.fn().mockResolvedValue({
  identity: { credentialId: 'host-cred-test', publicKeySpki: 'spki-test' },
  proof: {
    credentialId: 'host-cred-test',
    publicKeySpki: 'spki-test',
    authenticatorData: 'auth-data',
    clientDataJSON: 'client-data',
    signature: 'sig'
  }
});

vi.mock('@proxybro/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@proxybro/client')>();
  return {
    ...actual,
    isWebAuthnAvailable: () => true,
    assertDiscoverablePasskey: (...args: unknown[]) => mockAssertPasskey(...args),
    assertExistingPasskey: (...args: unknown[]) => mockAssertPasskey(...args),
    registerAndSignPasskey: (...args: unknown[]) => mockRegisterPasskey(...args)
  };
});

beforeEach(() => {
  window.localStorage.clear();
  mockAssertPasskey.mockClear();
  mockRegisterPasskey.mockClear();
  window.history.replaceState({}, '', '/');
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  });
  Object.defineProperty(navigator, 'languages', {
    configurable: true,
    value: ['en-US', 'en']
  });
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) }
  });
  // Default to offline preview mode unless a test overrides fetch
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline preview')));
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe('@proxybro/web full UX interactions', () => {
  const getTrafficRows = () => within(screen.getByRole('listbox')).getAllByRole('option');

  it('expands stream items interleaved by time, groups consecutive identical items, and lets user toggle [stream] and [group]', async () => {
    render(<App />);

    // Both [stream] and [group] chips are selected by default
    const streamChip = screen.getByTestId('toggle-stream-items-chip');
    const groupChip = screen.getByTestId('toggle-group-items-chip');
    expect(streamChip.getAttribute('aria-pressed')).toBe('true');
    expect(groupChip.getAttribute('aria-pressed')).toBe('true');

    // 3 records + 3 WS frames (f-3 & f-2 share same BTC-USD response key -> grouped x2!)
    // Default rows = 5: group(#3.3 x2), #2, #3.1, #3, #1
    expect(getTrafficRows()).toHaveLength(5);

    // Sidebar Active Streams renders the actual stream list items and clicking one selects that stream
    const streamItems = screen.getAllByTestId('sidebar-stream-item');
    expect(streamItems.length).toBeGreaterThanOrEqual(1);
    expect(streamItems[0]!.textContent).toContain('ws');
    fireEvent.click(streamItems[0]!);
    expect(streamItems[0]!.getAttribute('aria-current')).toBe('true');

    // Regression: clicking a traffic row after an explicit jump/locate MUST NOT jump or reset scrollTop!
    const listbox = screen.getByRole('listbox');
    listbox.scrollTop = 180;
    fireEvent.scroll(listbox);
    fireEvent.click(getTrafficRows()[1]!);
    expect(listbox.scrollTop).toBe(180);
    expect(screen.getByTestId('group-count-badge').textContent).toBe('×2');
    expect(screen.getAllByTestId('traffic-row-seq').map((el) => el.textContent)).toEqual([
      '#3.3',
      '#2',
      '#3.1',
      '#3',
      '#1'
    ]);

    // Clicking the group toggle chevron expands the x2 BTC-USD group inline (5 + 2 = 7 rows)
    fireEvent.click(screen.getByTestId('group-toggle-btn'));
    expect(getTrafficRows()).toHaveLength(7);

    // Clicking an expanded stream frame row (#3.3) inspects that frame in unified highlighted BodyViewerEditor
    fireEvent.click(getTrafficRows()[1]!);
    const frameCard = screen.getByTestId('inspector-selected-frame');
    expect(frameCard.textContent).toContain('#3.3');
    expect(frameCard.textContent).toContain('BTC-USD');
    expect(within(frameCard).getByTestId('body-highlighted-code')).toBeTruthy();

    // Unselecting [group] flattens all 6 entries (3 records + 3 stream frames)
    fireEvent.click(groupChip);
    expect(groupChip.getAttribute('aria-pressed')).toBe('false');
    expect(getTrafficRows()).toHaveLength(6);

    // Clicking [stream] unselects it -> collapses expanded stream items back to 3 records
    fireEvent.click(streamChip);
    expect(streamChip.getAttribute('aria-pressed')).toBe('false');
    expect(getTrafficRows()).toHaveLength(3);
    expect(screen.getAllByTestId('traffic-row-seq').map((el) => el.textContent)).toEqual([
      '#2',
      '#3',
      '#1'
    ]);

    // Re-selecting [stream] and [group] restores the 5 grouped interleaved rows
    fireEvent.click(streamChip);
    fireEvent.click(groupChip);
    expect(streamChip.getAttribute('aria-pressed')).toBe('true');
    expect(groupChip.getAttribute('aria-pressed')).toBe('true');
    expect(getTrafficRows()).toHaveLength(7); // group remained expanded
    fireEvent.click(screen.getByTestId('group-toggle-btn'));
    expect(getTrafficRows()).toHaveLength(5);
  });

  it('supports search query, status/method/kind chips, sidebar client/host scoping, archive toggle, and clear filters', async () => {
    render(<App />);

    // Sample preview records load initially (5 grouped interleaved rows)
    expect(getTrafficRows()).toHaveLength(5);

    // Search filter narrows to checkout
    const filterInput = screen.getByPlaceholderText(/Filter:/i);
    fireEvent.change(filterInput, { target: { value: 'checkout' } });
    expect(getTrafficRows()).toHaveLength(1);

    // Clear filters restores all 5 rows
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(getTrafficRows()).toHaveLength(5);

    // Filter by status chip 5xx
    fireEvent.click(screen.getByRole('button', { name: '5xx' }));
    expect(getTrafficRows()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '5xx' }));
    expect(getTrafficRows()).toHaveLength(5);

    // Filter by kind chip ws -> shows WS handshake + OUT frame + grouped IN x2 = 3 rows
    fireEvent.click(screen.getByRole('button', { name: 'ws' }));
    expect(getTrafficRows()).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'ws' }));

    // Filter by sidebar client
    fireEvent.click(screen.getByRole('button', { name: /QA Phone/i }));
    expect(getTrafficRows()).toHaveLength(1);
  });

  it('syncs Chrome DevTools waterfall timeline, visible viewport frame, and drag range filtering', () => {
    render(<App />);

    // Timeline waterfall renders bars + visible viewport frame
    expect(screen.getByTestId('timeline-waterfall')).toBeTruthy();
    expect(screen.getAllByTestId('waterfall-bar').length).toBe(3);
    expect(screen.getByTestId('timeline-viewport-frame')).toBeTruthy();

    // Drag a narrow time range on the left edge of the waterfall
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
    fireEvent.pointerDown(track, { button: 0, clientX: 0, pointerId: 1 });
    fireEvent.pointerMove(track, { clientX: 150, pointerId: 1 });
    fireEvent.pointerUp(track, { clientX: 150, pointerId: 1 });

    expect(screen.getByTestId('timeline-selection-window')).toBeTruthy();
    expect(getTrafficRows().length).toBeLessThan(5);

    // Reset range restores all 5 interleaved rows
    fireEvent.click(screen.getByTestId('timeline-reset-btn'));
    expect(getTrafficRows()).toHaveLength(5);
  });

  it('supports toolbar Slow Network / Throttling selector and custom profile in Settings drawer', async () => {
    render(<App />);

    const throttleSelect = screen.getByTestId('toolbar-throttle-select') as HTMLSelectElement;
    expect(throttleSelect.value).toBe('');

    // Select Slow 3G directly from top toolbar
    fireEvent.change(throttleSelect, { target: { value: 'slow-3g' } });
    expect(throttleSelect.value).toBe('slow-3g');

    // Select Offline mode
    fireEvent.change(throttleSelect, { target: { value: 'offline' } });
    expect(throttleSelect.value).toBe('offline');

    // Open Settings -> Connection tab -> apply custom slow profile
    fireEvent.click(screen.getByTestId('topbar-settings-btn'));
    fireEvent.click(screen.getByRole('tab', { name: 'Connection' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply custom profile' }));

    await waitFor(() => {
      expect(throttleSelect.value).toBe('custom-slow');
    });
  });

  it('inspects records, toggles masked secrets, opens 1-click Mock drawer, archives, deletes, and uses AI Chat', async () => {
    render(<App />);

    // Select record #1 (GET /v2/feed with masked Authorization secret) — verify separate Path & Host columns
    const rows = getTrafficRows();
    const record1Row = rows.find((el) => el.getAttribute('data-record-id') === 'sample-1' && el.getAttribute('data-entry-type') === 'record');
    expect(record1Row).toBeTruthy();
    expect(within(record1Row!).getByTestId('traffic-row-path').textContent).toBe('/v2/feed?cursor=0');
    expect(within(record1Row!).getByTestId('traffic-row-host').textContent).toBe('api.example.test');
    fireEvent.click(record1Row!);
    expect(screen.getByTestId('inspector-record-seq').textContent).toBe('#1');

    // Headers tab: secret is masked until clicked
    fireEvent.click(screen.getByRole('tab', { name: 'Headers' }));
    const revealBtn = screen.getByRole('button', { name: 'Click to reveal secret' });
    expect(revealBtn).toBeTruthy();
    fireEvent.click(revealBtn);
    expect(screen.getByText(/Bearer sample-synthetic-token-001/i)).toBeTruthy();

    // 1-click Mock Response adds mock item DIRECTLY without popping a modal (and no duplicate inline mock button!)
    expect(screen.queryByTestId('inspector-quick-mock-save')).toBeNull();
    const mocksBefore = screen.getAllByTestId('sidebar-mock-item').length;
    fireEvent.click(screen.getByTestId('inspector-direct-mock-btn'));
    await waitFor(() => {
      expect(screen.getAllByTestId('sidebar-mock-item')).toHaveLength(mocksBefore + 1);
    });
    const firstMockToggle = screen.getAllByTestId('sidebar-mock-toggle')[0]!;
    expect(firstMockToggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(firstMockToggle);
    expect(firstMockToggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(firstMockToggle);
    expect(firstMockToggle.getAttribute('aria-checked')).toBe('true');

    // Global Mock List master switch disables/re-enables the entire mock list at once while preserving individual switches!
    const masterMockToggle = screen.getByTestId('sidebar-mocks-master-toggle');
    expect(masterMockToggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(masterMockToggle);
    expect(masterMockToggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByTestId('sidebar-mocks-list').className).toContain('opacity-45');
    expect(firstMockToggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(masterMockToggle);
    expect(masterMockToggle.getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByTestId('pure-mock-dialog')).toBeNull();
    expect(screen.queryByText('Rules & Security Settings')).toBeNull();

    // Clicking Edit Mock (or clicking a sidebar mock item) opens the PURE Mock Dialog (NO Settings tabs!) with BodyViewerEditor
    fireEvent.click(screen.getByTestId('inspector-edit-created-mock-btn'));
    const pureMockDialog = screen.getByTestId('pure-mock-dialog');
    expect(pureMockDialog).toBeTruthy();
    expect(within(pureMockDialog).queryByRole('tab', { name: 'Security & Passkey' })).toBeNull();
    expect(within(pureMockDialog).queryByRole('tab', { name: 'Connection' })).toBeNull();
    // Focused Mock Detail view shows ONLY Update Mock + Delete + Toggle (no confusing + New Mock button!)
    expect(within(pureMockDialog).getByTestId('mock-dialog-save-btn').textContent).toContain('Update Mock');
    expect(within(pureMockDialog).queryByRole('button', { name: /New Mock/i })).toBeNull();
    expect(within(pureMockDialog).getByTestId('mock-dialog-active-toggle')).toBeTruthy();
    const mockBodyEditor = within(pureMockDialog).getByTestId('mock-dialog-body-editor');
    // Formatted by default; Format & Revert are mutually exclusive (only Revert shown initially)
    expect(within(mockBodyEditor).getByTestId('body-revert-btn')).toBeTruthy();
    expect(within(mockBodyEditor).queryByTestId('body-format-btn')).toBeNull();
    expect(within(mockBodyEditor).queryByTestId('body-vim-toggle-btn')).toBeNull();
    expect(within(mockBodyEditor).getByTestId('body-highlighted-code')).toBeTruthy();
    expect(within(mockBodyEditor).getByTestId('body-editor-textarea')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });

    // Open Global AI Chat from the global top toolbar (NOT on Item Details!)
    expect(screen.queryByTestId('global-ai-chat-panel')).toBeNull();
    fireEvent.click(screen.getByTestId('global-ai-chat-btn'));
    expect(screen.getByTestId('global-ai-chat-panel')).toBeTruthy();
    expect(screen.getByTestId('chat-list-scope-badge').textContent).toContain('3');

    // Run whole-list Summary & Failures recipe
    fireEvent.click(screen.getByRole('button', { name: 'List Summary' }));
    expect(await screen.findByText(/3 requests in list/i)).toBeTruthy();

    // Click @#1 mention chip to insert @#1 into chat input and ask specifically about #1
    fireEvent.click(screen.getByTestId('chat-at-selected-btn'));
    const chatInput = screen.getByPlaceholderText(/Ask about the whole traffic list/i) as HTMLTextAreaElement;
    expect(chatInput.value).toContain('@#1');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/#1 GET api\.example\.test\/v2\/feed/i)).toBeTruthy();

    // Ask about Failures + MCP connect CTA
    fireEvent.click(screen.getByRole('button', { name: 'Failures' }));
    expect(await screen.findByText(/failing request/i)).toBeTruthy();

    fireEvent.change(chatInput, { target: { value: 'How do I connect MCP?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/Add to local ai-proxy/i)).toBeTruthy();

    // Close Global AI Chat via its header close button
    fireEvent.click(screen.getByTestId('global-ai-chat-close-btn'));
    expect(screen.queryByTestId('global-ai-chat-panel')).toBeNull();

    // Active (unarchived) record in Inspector should NOT show Archive or Delete buttons
    expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();

    // Clear Failures filter from AI Chat so all active records are in the list
    const clearBtn = screen.queryByRole('button', { name: 'Clear filters' });
    if (clearBtn) fireEvent.click(clearBtn);

    // Before archiving: Archive button is shown for all 3 records, Unarchive & Delete Archived are NOT shown
    expect(screen.getByTestId('archive-list-btn').textContent).toContain('Archive (3)');
    expect(screen.queryByTestId('unarchive-all-btn')).toBeNull();
    expect(screen.queryByTestId('delete-archived-btn')).toBeNull();

    // No row checkboxes; rows use direct selection state (Cmd/Ctrl+Click & Shift+Click)!
    expect(screen.queryAllByTestId('row-select-checkbox')).toHaveLength(0);
    const activeRows = getTrafficRows();
    const lastRow = activeRows[activeRows.length - 1]!; // #1 GET /v2/feed
    fireEvent.click(lastRow, { metaKey: true });
    expect(lastRow.getAttribute('data-multi-selected')).toBe('true');
    expect(lastRow.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('archive-list-btn').textContent).toContain('Archive Selected (1)');
    fireEvent.click(screen.getByTestId('archive-list-btn'));

    // Only #1 was archived; the remaining 2 records (4 display rows) stay active!
    expect(getTrafficRows()).toHaveLength(4);
    expect(screen.getByTestId('unarchive-all-btn').textContent).toContain('Unarchive (1)');

    // Restore #1 via Unarchive, then verify filtering narrows Archive strictly to the filtered list!
    fireEvent.click(screen.getByTestId('unarchive-all-btn'));
    expect(getTrafficRows()).toHaveLength(5);

    const filterBox = screen.getByPlaceholderText(/Filter:/i);
    fireEvent.change(filterBox, { target: { value: 'checkout' } });
    expect(getTrafficRows()).toHaveLength(1);
    expect(screen.getByTestId('archive-list-btn').textContent).toContain('Archive (1)');
    fireEvent.click(screen.getByTestId('archive-list-btn'));
    expect(screen.queryByRole('listbox')).toBeNull();

    // Clearing filter reveals the other 2 non-matching records were NOT archived!
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(getTrafficRows()).toHaveLength(4);
    expect(screen.getByTestId('unarchive-all-btn').textContent).toContain('Unarchive (1)');

    // Restore all, then 1-click Archive (with no filter or row selection) clears ALL active records
    fireEvent.click(screen.getByTestId('unarchive-all-btn'));
    expect(getTrafficRows()).toHaveLength(5);

    // 1-click Archive (with no range selected) clears active list, timeline waterfall, AND selected archived item
    fireEvent.click(screen.getByTestId('archive-list-btn'));
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.queryAllByTestId('waterfall-bar')).toHaveLength(0);
    expect(screen.getByTestId('unarchive-all-btn')).toBeTruthy();
    expect(screen.getByTestId('delete-archived-btn')).toBeTruthy();

    // Clicking Unarchive restores all records immediately!
    fireEvent.click(screen.getByTestId('unarchive-all-btn'));
    expect(getTrafficRows()).toHaveLength(5);
    expect(screen.queryByTestId('unarchive-all-btn')).toBeNull();

    // Archive again, then click Delete Archived to permanently purge archived records
    fireEvent.click(screen.getByTestId('archive-list-btn'));
    fireEvent.click(screen.getByTestId('delete-archived-btn'));
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.queryByTestId('unarchive-all-btn')).toBeNull();
    expect(screen.queryByTestId('delete-archived-btn')).toBeNull();
  });

  it('toggles theme, exposes CA download link, and switches mobile bottom navigation tabs', () => {
    render(<App />);

    // CA download button points directly to /ca.pem
    const caLink = screen.getByRole('button', { name: 'CA' });
    expect(caLink.getAttribute('href')).toContain('/ca.pem');

    // Offline Browse Mode lets user freely play with Simulate Traffic (×3 heartbeat + ReJSON profile + checkout + SSE + open WS)!
    expect(screen.getByTestId('connection-status-btn').textContent).toContain('Browse Mode');
    expect(getTrafficRows()).toHaveLength(5);
    fireEvent.click(screen.getByTestId('simulate-traffic-btn'));
    expect(getTrafficRows()).toHaveLength(14); // 5 existing + 3 HTTP rows + 3 SSE rows + 3 WS rows
    expect(screen.getAllByTestId('group-count-badge').map((el) => el.textContent)).toContain('×3');

    // Clicking connection badge opens Settings Connection tab with Multi-Proxy Server, Default Port & Failover Relay controls
    fireEvent.click(screen.getByTestId('connection-status-btn'));
    expect(screen.getByTestId('multi-server-section')).toBeTruthy();
    expect(screen.getByTestId('failover-relay-section')).toBeTruthy();

    // Update Default Proxy Port (e.g. 9090) -> automatically updates proxy URL port and saves to UI preferences
    const portInput = screen.getByTestId('default-proxy-port-input') as HTMLInputElement;
    expect(portInput.value).toBe('8888');
    fireEvent.change(portInput, { target: { value: '9090' } });
    expect((screen.getByTestId('connection-proxy-url-input') as HTMLInputElement).value).toContain(':9090');
    fireEvent.click(screen.getByTestId('connection-save-reconnect-btn'));
    expect(window.localStorage.getItem('proxybro:ui-prefs:v1')).toContain('"defaultProxyPort":9090');
    fireEvent.click(screen.getByTestId('connection-status-btn'));

    // Add a second proxy server and verify it appears in the multi-server list
    fireEvent.change(screen.getByTestId('multi-server-name-input'), { target: { value: 'QA Mac' } });
    fireEvent.change(screen.getByTestId('multi-server-url-input'), {
      target: { value: 'http://192.168.1.50:8888' }
    });
    fireEvent.click(screen.getByTestId('multi-server-add-btn'));
    expect(screen.getAllByTestId('multi-server-item')).toHaveLength(2);

    // Configure Failover Relay to a backup peer proxy server and toggle 5xx failover
    fireEvent.change(screen.getByTestId('failover-relay-name-input'), { target: { value: 'Backup Peer' } });
    fireEvent.change(screen.getByTestId('failover-relay-url-input'), {
      target: { value: 'http://192.168.1.99:8888' }
    });
    fireEvent.click(screen.getByTestId('failover-relay-add-btn'));
    expect(screen.getAllByTestId('failover-relay-target-item')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('failover-relay-on-5xx-switch'));
    fireEvent.keyDown(document, { key: 'Escape' });

    // Traffic columns can be edited (toggle visibility, reorder) and resized via drag handle
    fireEvent.click(screen.getByTestId('columns-config-btn'));
    expect(screen.getByTestId('columns-config-popover')).toBeTruthy();
    expect(screen.getByTestId('col-header-host')).toBeTruthy();
    fireEvent.click(screen.getByTestId('col-toggle-host'));
    expect(screen.queryByTestId('col-header-host')).toBeNull();
    fireEvent.click(screen.getByTestId('col-move-up-method'));

    const headerBeforeResize = screen.getByTestId('traffic-table-header').style.gridTemplateColumns;
    const clientResizeHandle = screen.getByTestId('col-resize-client');
    fireEvent.pointerDown(clientResizeHandle, { clientX: 200 });
    fireEvent.pointerMove(window, { clientX: 260 });
    fireEvent.pointerUp(window);
    expect(screen.getByTestId('traffic-table-header').style.gridTemplateColumns).not.toBe(headerBeforeResize);

    // Reset restores default columns and widths
    fireEvent.click(screen.getByTestId('columns-reset-btn'));
    expect(screen.getByTestId('col-header-host')).toBeTruthy();

    // Direct drag-and-drop on column headers reorders columns immediately!
    const hostHeader = screen.getByTestId('col-header-host');
    const statusHeader = screen.getByTestId('col-header-status');
    fireEvent.dragStart(hostHeader);
    fireEvent.dragOver(statusHeader);
    fireEvent.drop(statusHeader);
    fireEvent.dragEnd(hostHeader);
    const headerIdsAfterDrag = Array.from(
      screen.getByTestId('traffic-table-header').querySelectorAll('[data-col-id]')
    ).map((el) => el.getAttribute('data-col-id'));
    expect(headerIdsAfterDrag.indexOf('host')).toBeLessThan(headerIdsAfterDrag.indexOf('path'));

    // Dark mode toggle switches documentElement class
    const themeBtn = screen.getByRole('button', { name: 'Toggle Light/Dark Theme' });
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    fireEvent.click(themeBtn);
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    // Mobile bottom navigation switches panes cleanly
    const mobileNav = screen.getByRole('navigation', { name: 'Mobile navigation' });
    fireEvent.click(within(mobileNav).getByRole('button', { name: 'Scope' }));
    fireEvent.click(within(mobileNav).getByRole('button', { name: 'AI Chat' }));
    expect(screen.getByPlaceholderText(/Ask about the whole traffic list/i)).toBeTruthy();
  });

  it('supports Global Vim Mode with Esc, /, and : commands across the whole App and synced with BodyViewerEditor', async () => {
    render(<App />);

    // Enable Global Vim Mode from top toolbar
    const globalVimBtn = screen.getByTestId('global-vim-toggle-btn');
    expect(globalVimBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(globalVimBtn);
    expect(globalVimBtn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('global-vim-bar')).toBeTruthy();
    expect(screen.getByTestId('global-vim-mode-badge').textContent).toContain('-- NORMAL --');

    // Global `/` focuses filter search box, and `Esc` blurs it back to NORMAL
    const filterInput = screen.getByPlaceholderText(/Filter:/i) as HTMLInputElement;
    fireEvent.keyDown(window, { key: '/' });
    expect(document.activeElement).toBe(filterInput);
    fireEvent.keyDown(filterInput, { key: 'Escape' });
    expect(document.activeElement).not.toBe(filterInput);

    // Global `:` opens command bar -> `:chat` opens Global AI Chat -> `Esc` closes AI Chat
    fireEvent.keyDown(window, { key: ':' });
    const cmdInput = screen.getByTestId('global-vim-command-input');
    fireEvent.change(cmdInput, { target: { value: 'chat' } });
    fireEvent.submit(cmdInput.closest('form')!);
    expect(screen.getByTestId('global-ai-chat-panel')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('global-ai-chat-panel')).toBeNull();

    // Global `:#2` jumps straight to record #2 AND BodyViewerEditor inherits Global Vim Mode!
    fireEvent.keyDown(window, { key: ':' });
    const cmdInput2 = screen.getByTestId('global-vim-command-input');
    fireEvent.change(cmdInput2, { target: { value: '#2' } });
    fireEvent.submit(cmdInput2.closest('form')!);
    expect(screen.getByTestId('inspector-record-seq').textContent).toBe('#2');
    expect(screen.getByTestId('vim-status-bar')).toBeTruthy();

    // Global `:archive` & `:unarchive` work from command bar
    fireEvent.keyDown(window, { key: ':' });
    const cmdInput3 = screen.getByTestId('global-vim-command-input');
    fireEvent.change(cmdInput3, { target: { value: 'archive' } });
    fireEvent.submit(cmdInput3.closest('form')!);
    expect(screen.queryByRole('listbox')).toBeNull();

    fireEvent.keyDown(window, { key: ':' });
    const cmdInput4 = screen.getByTestId('global-vim-command-input');
    fireEvent.change(cmdInput4, { target: { value: 'unarchive' } });
    fireEvent.submit(cmdInput4.closest('form')!);
    expect(getTrafficRows()).toHaveLength(5);

    // Pressing `:` then `Esc` cancels command bar cleanly
    fireEvent.keyDown(window, { key: ':' });
    fireEvent.keyDown(screen.getByTestId('global-vim-command-input'), { key: 'Escape' });
    expect(screen.queryByTestId('global-vim-command-input')).toBeNull();

    // Global Vim Mode applies to ALL textareas across the app — including AI Chat textarea!
    fireEvent.click(screen.getByTestId('global-ai-chat-btn'));
    const chatTextarea = screen.getByTestId('ai-chat-textarea') as HTMLTextAreaElement;
    expect(screen.getByTestId('chat-vim-mode-badge').textContent).toContain('-- NORMAL --');

    // Enter INSERT with `i`, type text, press `Esc` -> returns to NORMAL with 1-char block selection & STAYS FOCUSED!
    chatTextarea.focus();
    fireEvent.keyDown(chatTextarea, { key: 'i' });
    expect(screen.getByTestId('chat-vim-mode-badge').textContent).toContain('-- INSERT --');
    expect(chatTextarea.getAttribute('data-vim-mode')).toBe('INSERT');
    fireEvent.change(chatTextarea, { target: { value: 'summary' } });
    chatTextarea.setSelectionRange(3, 3);
    fireEvent.keyDown(chatTextarea, { key: 'Escape' });
    expect(screen.getByTestId('chat-vim-mode-badge').textContent).toContain('-- NORMAL --');
    expect(chatTextarea.getAttribute('data-vim-mode')).toBe('NORMAL');
    expect(chatTextarea.selectionEnd - chatTextarea.selectionStart).toBe(1);
    expect(document.activeElement).toBe(chatTextarea);
    fireEvent.keyDown(chatTextarea, { key: 'Escape' });
    expect(document.activeElement).toBe(chatTextarea);

    // Inline `/` search inside AI Chat textarea + `Esc` cancel
    fireEvent.keyDown(chatTextarea, { key: '/' });
    expect(screen.getByTestId('chat-vim-search-input')).toBeTruthy();
    fireEvent.keyDown(screen.getByTestId('chat-vim-search-input'), { key: 'Escape' });
    expect(screen.queryByTestId('chat-vim-search-input')).toBeNull();

    // Inline `:send` command submits AI Chat prompt cleanly
    fireEvent.keyDown(chatTextarea, { key: ':' });
    const chatCmd = screen.getByTestId('chat-vim-command-input');
    fireEvent.change(chatCmd, { target: { value: 'send' } });
    fireEvent.submit(chatCmd.closest('form')!);
    expect(await screen.findByText(/3 requests in list/i)).toBeTruthy();
  });

  it('persists UI preferences (Vim Mode, Dark Theme, [group]/[stream], wrap, line numbers, columns) across reloads without storing any secrets', () => {
    const first = render(<App />);

    // Open a record so BodyViewerEditor is visible
    const recRow1 = getTrafficRows().find((el) => el.getAttribute('data-record-id') === 'sample-1');
    fireEvent.click(recRow1!);

    // Enable Vim Mode, Dark Theme, turn off [group], hide Host column, toggle Wrap & Line Numbers off
    fireEvent.click(screen.getByTestId('global-vim-toggle-btn'));
    fireEvent.click(screen.getByRole('button', { name: 'Toggle Light/Dark Theme' }));
    fireEvent.click(screen.getByTestId('toggle-group-items-chip'));
    fireEvent.click(screen.getByTestId('columns-config-btn'));
    fireEvent.click(screen.getByTestId('col-toggle-host'));
    fireEvent.click(screen.getByTestId('body-wrap-toggle-btn'));
    fireEvent.click(screen.getByTestId('body-line-numbers-toggle-btn'));

    // Verify localStorage holds ONLY non-sensitive UI preferences (no keys/tokens/credentials)
    const rawSaved = window.localStorage.getItem('proxybro:ui-prefs:v1') ?? '';
    expect(rawSaved).toContain('"vimMode":true');
    expect(rawSaved).toContain('"dark":true');
    expect(rawSaved).not.toMatch(/apiKey|token|secret|credential|proxyUrl/i);

    // Unmount and remount fresh App (reset URL so URL view doesn't override prefs)
    first.unmount();
    window.history.replaceState({}, '', '/');

    render(<App />);
    const recRow2 = getTrafficRows().find((el) => el.getAttribute('data-record-id') === 'sample-1');
    fireEvent.click(recRow2!);
    expect(screen.getByTestId('global-vim-toggle-btn').getAttribute('aria-pressed')).toBe('true');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(screen.getByTestId('toggle-group-items-chip').getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByTestId('col-header-host')).toBeNull();
    expect(screen.getByTestId('body-wrap-toggle-btn').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('body-line-numbers-toggle-btn').getAttribute('aria-pressed')).toBe('false');

    // 1-click Locate Selected returns straight back to #1 even if a filter temporarily hid it, and flashes highlight!
    const jumpBtn = screen.getByTestId('jump-to-selected-btn');
    expect(jumpBtn.textContent).toContain('#1');
    const filterInput = screen.getByPlaceholderText(/Filter:/i);
    fireEvent.change(filterInput, { target: { value: 'checkout' } });
    expect(getTrafficRows()).toHaveLength(1);
    expect(getTrafficRows()[0]?.getAttribute('data-record-id')).toBe('sample-2');

    fireEvent.click(jumpBtn);
    const restoredRow = getTrafficRows().find(
      (el) => el.getAttribute('data-record-id') === 'sample-1' && el.getAttribute('data-entry-type') === 'record'
    );
    expect(restoredRow).toBeTruthy();
    expect(restoredRow?.getAttribute('data-jump-highlighted')).toBe('true');
  });

  it('supports theme presets (Proxyman-like macOS Studio), syntax highlight themes, resizable/dockable/collapsible panes, configurable stream/REST group keys, and column sorting', () => {
    const first = render(<App />);

    // 1. Column sorting: clicking Time sorts descending -> ascending -> default
    const timeHeader = screen.getByTestId('col-header-time');
    expect(timeHeader.getAttribute('aria-sort')).toBe('none');
    fireEvent.click(timeHeader);
    expect(timeHeader.getAttribute('aria-sort')).toBe('descending');
    expect(screen.getByTestId('col-sort-desc-time')).toBeTruthy();
    fireEvent.click(timeHeader);
    expect(timeHeader.getAttribute('aria-sort')).toBe('ascending');
    expect(screen.getByTestId('col-sort-asc-time')).toBeTruthy();
    fireEvent.click(timeHeader);
    expect(timeHeader.getAttribute('aria-sort')).toBe('none');

    // 2. Collapsible Timeline, Sidebar & Inspector + dockable Inspector position + drag resize
    expect(screen.getByTestId('timeline-waterfall')).toBeTruthy();
    fireEvent.click(screen.getByTestId('toggle-timeline-collapse-btn'));
    expect(screen.queryByTestId('timeline-waterfall')).toBeNull();
    fireEvent.click(screen.getByTestId('toggle-timeline-collapse-btn'));
    expect(screen.getByTestId('timeline-waterfall')).toBeTruthy();

    fireEvent.click(screen.getByTestId('cycle-inspector-position-btn'));
    expect(screen.getByTestId('workspace-root').getAttribute('data-inspector-position')).toBe('bottom');

    const sidebarHandle = screen.getByTestId('sidebar-resize-handle');
    fireEvent.pointerDown(sidebarHandle, { clientX: 224 });
    fireEvent.pointerMove(window, { clientX: 280 });
    fireEvent.pointerUp(window);
    expect(screen.getByTestId('workspace-sidebar').style.width).toBe('280px');

    // 3. Appearance & Layout tab inside pure Settings dialog (no Header/Stream rule tabs mixed in!)
    fireEvent.click(screen.getByTestId('topbar-settings-btn'));
    const settingsDlg = screen.getByTestId('settings-dialog');
    expect(within(settingsDlg).queryByRole('tab', { name: 'Headers' })).toBeNull();
    expect(within(settingsDlg).queryByRole('tab', { name: 'Streams' })).toBeNull();
    fireEvent.click(within(settingsDlg).getByRole('tab', { name: 'Appearance & Layout' }));

    fireEvent.change(screen.getByTestId('theme-preset-select'), { target: { value: 'macos-studio' } });
    fireEvent.change(screen.getByTestId('syntax-theme-select'), { target: { value: 'monokai' } });
    expect(document.documentElement.dataset.themePreset).toBe('macos-studio');
    expect(document.documentElement.dataset.syntaxTheme).toBe('monokai');

    // Change Stream Event Group Key to `exact_payload` -> splits the 2 BTC ticks with different prices (5 rows -> 6 rows)
    fireEvent.change(screen.getByTestId('stream-group-mode-select'), { target: { value: 'exact_payload' } });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(getTrafficRows()).toHaveLength(6);

    // Switch Stream Event Group Key to `json_fields` with `symbol` -> groups the 2 BTC ticks back together (5 rows)!
    fireEvent.click(screen.getByTestId('topbar-settings-btn'));
    fireEvent.click(screen.getByRole('tab', { name: 'Appearance & Layout' }));
    fireEvent.change(screen.getByTestId('stream-group-mode-select'), { target: { value: 'json_fields' } });
    fireEvent.change(screen.getByTestId('stream-group-fields-input'), { target: { value: 'symbol' } });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(getTrafficRows()).toHaveLength(5);

    // Sidebar Header Rules opens pure Rules dialog (only Headers & Streams, no Settings/Security/Appearance tabs!)
    fireEvent.click(screen.getByTestId('sidebar-headers-btn'));
    const rulesDlg = screen.getByTestId('rules-dialog');
    expect(within(rulesDlg).getByRole('tab', { name: 'Headers' })).toBeTruthy();
    expect(within(rulesDlg).getByRole('tab', { name: 'Streams' })).toBeTruthy();
    expect(within(rulesDlg).queryByRole('tab', { name: 'Connection' })).toBeNull();
    expect(within(rulesDlg).queryByRole('tab', { name: 'Appearance & Layout' })).toBeNull();
    expect(within(rulesDlg).queryByRole('tab', { name: 'Security & Passkey' })).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });

    // Unmount and remount -> themePreset, syntaxTheme, inspectorPosition, sidebarWidth, and streamGroupKeyMode persist!
    first.unmount();
    window.history.replaceState({}, '', '/');
    render(<App />);
    expect(document.documentElement.dataset.themePreset).toBe('macos-studio');
    expect(document.documentElement.dataset.syntaxTheme).toBe('monokai');
    expect(screen.getByTestId('workspace-root').getAttribute('data-inspector-position')).toBe('bottom');
    expect(screen.getByTestId('workspace-sidebar').style.width).toBe('280px');
  });

  it('requires ZERO auth to read on localhost, prompts Host Passkey ONCE on first write, and reuses token on second write', async () => {
    let hostTokenIssued = '';
    let mockWriteCalls = 0;

    const fakeFetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      const u = String(url);
      const method = (init?.method ?? 'GET').toUpperCase();
      const headers = (init?.headers ?? {}) as Record<string, string>;

      if (u.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            ok: true,
            version: '0.1.0',
            host: '127.0.0.1',
            port: 8888,
            isLoopback: true,
            authorized: true,
            authMode: 'loopback',
            security: {
              requireRemoteAuth: true,
              requireMutualPasskey: true,
              requireWritePasskey: true,
              requireLoopbackWritePasskey: true,
              requireHostPasskeyForSecurityWrites: true,
              allowRemoteSecurityViaMutualPasskey: true,
              writePasskeyGraceSeconds: 0,
              hostWriteGraceSeconds: 3600,
              sessionTtlMinutes: 60
            },
            recordCount: 0,
            activeStreams: 0
          }),
          { status: 200 }
        );
      }
      if (u.includes('/api/records')) return new Response(JSON.stringify({ total: 0, records: [], sidebar: { clients: [], hosts: [], streamCount: 0 } }), { status: 200 });
      if (u.endsWith('/api/mocks') && method === 'GET') return new Response(JSON.stringify({ mocks: [] }), { status: 200 });
      if (u.endsWith('/api/headers') && method === 'GET') return new Response(JSON.stringify({ headers: [] }), { status: 200 });
      if (u.endsWith('/api/streams/rules') && method === 'GET') return new Response(JSON.stringify({ rules: [] }), { status: 200 });
      if (u.endsWith('/api/auth/sessions')) return new Response(JSON.stringify({ sessions: [] }), { status: 200 });
      if (u.endsWith('/api/auth/pair/pending')) return new Response(JSON.stringify({ pairings: [] }), { status: 200 });
      if (u.endsWith('/api/auth/security-change/pending')) return new Response(JSON.stringify({ changes: [] }), { status: 200 });
      if (u.endsWith('/api/events')) return new Response('', { status: 200 });

      if (u.endsWith('/api/settings') && method === 'GET') {
        return new Response(
          JSON.stringify({
            settings: {
              activeNetworkProfileId: null,
              networkProfiles: [{ id: 'slow-3g', name: 'Slow 3G', latencyMs: 600, downloadBps: 50000 }],
              upstreamProxies: [],
              requirePasskeyApproval: true,
              security: {
                requireRemoteAuth: true,
                requireMutualPasskey: true,
                requireWritePasskey: true,
                requireLoopbackWritePasskey: true,
                requireHostPasskeyForSecurityWrites: true,
                allowRemoteSecurityViaMutualPasskey: true,
                writePasskeyGraceSeconds: 0,
                hostWriteGraceSeconds: 3600,
                sessionTtlMinutes: 60
              },
              defaultLocale: 'en'
            }
          }),
          { status: 200 }
        );
      }

      if (u.endsWith('/api/settings') && method === 'PATCH') {
        mockWriteCalls += 1;
        if (!headers['x-proxybro-host-write-token'] || headers['x-proxybro-host-write-token'] !== hostTokenIssued) {
          return new Response(
            JSON.stringify({
              error: 'HOST_PASSKEY_REQUIRED',
              challengeRequired: true,
              reason: 'Localhost writes require one-time Host Passkey verification.'
            }),
            { status: 403 }
          );
        }
        const body = JSON.parse(String(init?.body ?? '{}')) as { activeNetworkProfileId?: string | null };
        return new Response(
          JSON.stringify({
            settings: {
              activeNetworkProfileId: body.activeNetworkProfileId ?? null,
              networkProfiles: [{ id: 'slow-3g', name: 'Slow 3G', latencyMs: 600, downloadBps: 50000 }],
              upstreamProxies: [],
              requirePasskeyApproval: true,
              security: {
                requireRemoteAuth: true,
                requireMutualPasskey: true,
                requireWritePasskey: true,
                requireLoopbackWritePasskey: true,
                requireHostPasskeyForSecurityWrites: true,
                allowRemoteSecurityViaMutualPasskey: true,
                writePasskeyGraceSeconds: 0,
                hostWriteGraceSeconds: 3600,
                sessionTtlMinutes: 60
              },
              defaultLocale: 'en'
            }
          }),
          { status: 200 }
        );
      }

      if (u.endsWith('/api/auth/host-challenge')) {
        return new Response(
          JSON.stringify({
            ok: true,
            challengeId: 'hch-1',
            challenge: 'host-chal-1',
            pinnedCredentialId: 'host-cred-test',
            pinnedPublicKeySpki: 'spki-test'
          }),
          { status: 200 }
        );
      }

      if (u.endsWith('/api/auth/host-verify')) {
        hostTokenIssued = 'host-write-tok-once';
        return new Response(
          JSON.stringify({
            ok: true,
            hostWriteToken: hostTokenIssued,
            expiresAt: Date.now() + 3_600_000,
            credentialId: 'host-cred-test',
            publicKeySpki: 'spki-test'
          }),
          { status: 200 }
        );
      }

      return new Response('{}', { status: 200 });
    });
    vi.stubGlobal('fetch', fakeFetch);

    render(<App />);

    // Connected on localhost without any auth popup!
    await waitFor(() => {
      expect(screen.getByText('Connected')).toBeTruthy();
    });
    expect(screen.queryByText('Localhost One-Time Write Passkey')).toBeNull();

    // First write (enable Slow 3G) DIRECTLY triggers Host Passkey (no intermediate modal click needed!)
    const throttleSelect = screen.getByTestId('toolbar-throttle-select') as HTMLSelectElement;
    fireEvent.change(throttleSelect, { target: { value: 'slow-3g' } });

    await waitFor(() => {
      expect(throttleSelect.value).toBe('slow-3g');
    });
    expect(screen.queryByText('Localhost One-Time Write Passkey')).toBeNull();
    expect(mockAssertPasskey).toHaveBeenCalledTimes(1);

    // Second write (turn throttling off) succeeds IMMEDIATELY with ZERO extra Passkey prompts!
    fireEvent.change(throttleSelect, { target: { value: '' } });
    await waitFor(() => {
      expect(throttleSelect.value).toBe('');
    });
    expect(screen.queryByText('Localhost One-Time Write Passkey')).toBeNull();
    expect(mockAssertPasskey).toHaveBeenCalledTimes(1);
    expect(mockWriteCalls).toBe(3); // initial 403 + retry 200 + second write 200
  });

  it('pauses and resumes traffic recording via toolbar toggle without breaking simulation', async () => {
    render(<App />);
    const toggleBtn = screen.getByTestId('toggle-recording-btn');
    const simBtn = screen.getByTestId('simulate-traffic-btn');

    expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');
    const initialCount = getTrafficRows().length;

    // Pause recording -> simulating traffic should NOT add new traffic rows
    fireEvent.click(toggleBtn);
    await waitFor(() => {
      expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');
    });

    fireEvent.click(simBtn);
    await waitFor(() => {
      expect(getTrafficRows().length).toBe(initialCount);
    });

    // Resume recording -> simulating traffic records new rows again
    fireEvent.click(toggleBtn);
    await waitFor(() => {
      expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');
    });

    fireEvent.click(simBtn);
    await waitFor(() => {
      expect(getTrafficRows().length).toBeGreaterThan(initialCount);
      const streamItems = screen.getAllByTestId('sidebar-stream-item');
      expect(streamItems.some((el) => el.textContent?.includes('/ws/live'))).toBe(true);
      expect(streamItems.some((el) => el.textContent?.includes('/v1/events'))).toBe(true);
    });
  });

  it('lets user pick target clients interactively in MockDialog and refuses empty selected list', async () => {
    render(<App />);

    // Open the first mock item in MockDialog from sidebar
    const mockItem = screen.getAllByTestId('sidebar-mock-item')[0]!;
    const mockOpenBtn = within(mockItem).getAllByRole('button')[0]!;
    fireEvent.click(mockOpenBtn);

    const dialog = await screen.findByTestId('pure-mock-dialog');
    expect(within(dialog).getByTestId('mock-client-scope-picker')).toBeTruthy();

    // Switch to "Selected clients"
    const selectedBtn = within(dialog).getByTestId('mock-scope-selected-btn');
    fireEvent.click(selectedBtn);

    // Deselect any currently selected client chip(s) to test "no silent widening" refusal
    const chipsBefore = within(dialog).getAllByTestId('mock-client-chip');
    expect(chipsBefore.length).toBeGreaterThan(0);
    for (const chip of chipsBefore) {
      if (chip.getAttribute('aria-pressed') === 'true') {
        fireEvent.click(chip);
      }
    }

    // Saving with 0 clients selected in Selected mode must be refused with validation error
    const saveBtn = within(dialog).getByTestId('mock-dialog-save-btn');
    fireEvent.click(saveBtn);
    await waitFor(() => {
      expect(within(dialog).getByText(/at least one client|至少需勾選一個來源/i)).toBeTruthy();
    });

    // Pick a known client chip + add a custom client ID -> save succeeds and updates sidebar badge to 2c
    fireEvent.click(within(dialog).getAllByTestId('mock-client-chip')[0]!);
    const customInput = within(dialog).getByTestId('mock-custom-client-input') as HTMLInputElement;
    fireEvent.change(customInput, { target: { value: 'lan:192.168.1.99' } });
    fireEvent.click(within(dialog).getByTestId('mock-custom-client-add-btn'));

    expect(
      within(dialog)
        .getAllByTestId('mock-client-chip')
        .filter((c) => c.getAttribute('aria-pressed') === 'true').length
    ).toBe(2);

    fireEvent.click(saveBtn);
    await waitFor(() => {
      const badge = screen.getAllByTestId('sidebar-mock-client-badge')[0];
      expect(badge?.textContent).toBe('2c');
    });
  });

  it('shows Add as New Mock button beside Update Mock only when match rule (method/path) changes', async () => {
    render(<App />);
    const initialMockCount = screen.getAllByTestId('sidebar-mock-item').length;

    const mockItem = screen.getAllByTestId('sidebar-mock-item')[0]!;
    fireEvent.click(within(mockItem).getAllByRole('button')[0]!);

    const dialog = await screen.findByTestId('pure-mock-dialog');
    // Unchanged match rule -> no duplicate Add as New button
    expect(within(dialog).queryByTestId('mock-dialog-save-as-new-btn')).toBeNull();

    // Change URL pattern -> Add as New button appears next to Update Mock
    const patternInput = within(dialog).getByLabelText(/URL Pattern/i) as HTMLInputElement;
    fireEvent.change(patternInput, { target: { value: 'https://api.example.test/v2/new-endpoint' } });

    const saveAsNewBtn = await within(dialog).findByTestId('mock-dialog-save-as-new-btn');
    fireEvent.click(saveAsNewBtn);

    await waitFor(() => {
      expect(screen.getAllByTestId('sidebar-mock-item').length).toBe(initialMockCount + 1);
    });
  });

  it('auto-hops localhost client connection when default port 8888 is unavailable and server is on 8889', async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      // Primary port 8888 fails (occupied by another app), fallback port 8889 responds as proxybro
      if (url.startsWith('http://127.0.0.1:8889/api/health')) {
        return new Response(
          JSON.stringify({
            ok: true,
            version: '0.1.1',
            host: '127.0.0.1',
            port: 8889,
            isLoopback: true,
            authorized: true,
            hostWriteAuthorized: true,
            hasRegisteredDevices: false,
            authMode: 'loopback',
            security: {
              requireRemoteAuth: true,
              requireMutualPasskey: true,
              requireWritePasskey: false,
              requireLoopbackWritePasskey: false,
              allowRemoteSecurityViaMutualPasskey: true,
              writePasskeyGraceSeconds: 0,
              sessionTtlMinutes: 60
            },
            recordCount: 0,
            activeStreams: 0
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.startsWith('http://127.0.0.1:8889/api/records')) {
        return new Response(JSON.stringify({ records: [], total: 0 }), { status: 200 });
      }
      if (url.startsWith('http://127.0.0.1:8889/api/mocks')) {
        return new Response(JSON.stringify({ mocks: [] }), { status: 200 });
      }
      if (url.startsWith('http://127.0.0.1:8889/api/headers')) {
        return new Response(JSON.stringify({ headers: [] }), { status: 200 });
      }
      if (url.startsWith('http://127.0.0.1:8889/api/streams/rules')) {
        return new Response(JSON.stringify({ rules: [] }), { status: 200 });
      }
      if (url.startsWith('http://127.0.0.1:8889/api/settings')) {
        return new Response(
          JSON.stringify({
            settings: {
              mocksEnabled: true,
              recordingEnabled: true,
              activeNetworkProfileId: null,
              networkProfiles: [],
              upstreamProxies: [],
              requirePasskeyApproval: true,
              security: {
                requireRemoteAuth: true,
                requireMutualPasskey: true,
                requireWritePasskey: false,
                requireLoopbackWritePasskey: false,
                allowRemoteSecurityViaMutualPasskey: true,
                writePasskeyGraceSeconds: 0,
                sessionTtlMinutes: 60
              },
              defaultLocale: 'en'
            }
          }),
          { status: 200 }
        );
      }
      if (
        url.startsWith('http://127.0.0.1:8889/api/auth/sessions') ||
        url.startsWith('http://127.0.0.1:8889/api/auth/pair/pending') ||
        url.startsWith('http://127.0.0.1:8889/api/auth/security-change/pending')
      ) {
        return new Response(JSON.stringify({ sessions: [], pairings: [], changes: [] }), { status: 200 });
      }
      if (url.startsWith('http://127.0.0.1:8889/api/events')) {
        return new Response('', { status: 200 });
      }
      throw new Error('ECONNREFUSED');
    });
    vi.stubGlobal('fetch', mockFetch);

    render(<App />);

    await waitFor(() => {
      const connBtn = screen.getByTestId('connection-status-btn');
      expect(connBtn.textContent).toContain('Connected');
    });
    expect(mockFetch).toHaveBeenCalledWith(
      'http://127.0.0.1:8889/api/health',
      expect.anything()
    );

    // Settings -> Connection tab shows direct `mcp add` commands pointing at the active auto-hopped port (8889)
    fireEvent.click(screen.getByTestId('topbar-settings-btn'));
    const connTab = await screen.findByRole('tab', { name: 'Connection' });
    fireEvent.click(connTab);
    const mcpSection = await screen.findByTestId('mcp-connect-section');
    expect(mcpSection.textContent).toContain('claude mcp add --transport http proxybro http://127.0.0.1:8889/mcp');
    expect(mcpSection.textContent).toContain('codex mcp add proxybro --url http://127.0.0.1:8889/mcp');
  });
});

describe('PasskeyDialogs UX', () => {
  it('renders Host approval, Remote mutual pairing (with loopback hint), and Write Passkey dialogs', async () => {
    const onApprove = vi.fn().mockResolvedValue(undefined);
    const onReject = vi.fn().mockResolvedValue(undefined);
    const pairing = {
      pairId: 'pair-1',
      verificationCode: '482-910',
      clientLabel: 'QA Pixel',
      clientIp: '192.168.1.42',
      hostChallenge: 'hc',
      clientChallenge: 'cc',
      hostApproved: false,
      clientVerified: true,
      status: 'pending' as const,
      createdAt: 1,
      expiresAt: 2
    };

    const { rerender } = render(
      <HostPasskeyApprovalDialog
        pairing={pairing}
        requireMutualPasskey={true}
        messages={MESSAGES.en}
        onApprove={onApprove}
        onReject={onReject}
      />
    );
    expect(screen.getByText('482-910')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Verify Host Passkey & Approve/i }));
    await waitFor(() => expect(onApprove).toHaveBeenCalledWith(pairing));

    const onReconnect = vi.fn().mockResolvedValue(undefined);
    rerender(
      <RemotePairingDialog
        open={true}
        onOpenChange={() => {}}
        activePairing={null}
        hasRegisteredDevices={true}
        messages={MESSAGES['zh-TW']}
        onReconnectPasskey={onReconnect}
        onStartPairing={async () => {}}
        onVerifyClientPasskey={async () => {}}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /已註冊裝置：Passkey 直接重連/i }));
    await waitFor(() => expect(onReconnect).toHaveBeenCalledTimes(1));

    rerender(
      <RemotePairingDialog
        open={true}
        onOpenChange={() => {}}
        activePairing={pairing}
        messages={MESSAGES['zh-TW']}
        onStartPairing={async () => {}}
        onVerifyClientPasskey={async () => {}}
      />
    );
    expect(screen.getByText('http://localhost:8888/')).toBeTruthy();

    const onConfirm = vi.fn().mockResolvedValue(undefined);
    rerender(
      <WritePasskeyPromptDialog
        open={true}
        mode="host-write"
        actionLabel="POST /api/mocks"
        messages={MESSAGES['zh-TW']}
        onConfirm={onConfirm}
        onCancel={() => {}}
      />
    );
    expect(screen.getByText('本機寫入一次性 Passkey 認證')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '驗證主機 Passkey（本次一次）' }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
  });
});
