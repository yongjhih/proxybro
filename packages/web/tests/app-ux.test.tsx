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

vi.mock('../src/lib/webauthn', () => ({
  isWebAuthnAvailable: () => true,
  assertDiscoverablePasskey: (...args: unknown[]) => mockAssertPasskey(...args),
  assertExistingPasskey: (...args: unknown[]) => mockAssertPasskey(...args),
  registerAndSignPasskey: (...args: unknown[]) => mockRegisterPasskey(...args)
}));

beforeEach(() => {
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
  vi.unstubAllGlobals();
});

describe('@proxybro/web full UX interactions', () => {
  const getTrafficRows = () => within(screen.getByRole('listbox')).getAllByRole('option');

  it('supports search query, status/method/kind chips, sidebar client/host scoping, archive toggle, and clear filters', async () => {
    render(<App />);

    // Sample preview records load initially (3 records)
    expect(getTrafficRows()).toHaveLength(3);

    // Search filter narrows to checkout
    const filterInput = screen.getByPlaceholderText(/Filter:/i);
    fireEvent.change(filterInput, { target: { value: 'checkout' } });
    expect(getTrafficRows()).toHaveLength(1);

    // Clear filters restores all 3
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(getTrafficRows()).toHaveLength(3);

    // Filter by status chip 5xx
    fireEvent.click(screen.getByRole('button', { name: '5xx' }));
    expect(getTrafficRows()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '5xx' }));
    expect(getTrafficRows()).toHaveLength(3);

    // Filter by kind chip ws
    fireEvent.click(screen.getByRole('button', { name: 'ws' }));
    expect(getTrafficRows()).toHaveLength(1);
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
    expect(getTrafficRows().length).toBeLessThan(3);

    // Reset range restores all 3 records
    fireEvent.click(screen.getByTestId('timeline-reset-btn'));
    expect(getTrafficRows()).toHaveLength(3);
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

    // Open Rules & Settings -> Connection tab -> apply custom slow profile
    fireEvent.click(screen.getByRole('button', { name: /Rules & Settings/i }));
    fireEvent.click(screen.getByRole('tab', { name: 'Connection' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply custom profile' }));

    await waitFor(() => {
      expect(throttleSelect.value).toBe('custom-slow');
    });
  });

  it('inspects records, toggles masked secrets, opens 1-click Mock drawer, archives, deletes, and uses AI Chat', async () => {
    render(<App />);

    // Select first record (#1 GET /v2/feed with masked Authorization secret)
    const seqBadges = screen.getAllByTestId('traffic-row-seq');
    expect(seqBadges.map((el) => el.textContent)).toEqual(['#1', '#2', '#3']);

    const rows = getTrafficRows();
    fireEvent.click(rows[0]!);
    expect(screen.getByTestId('inspector-record-seq').textContent).toBe('#1');

    // Headers tab: secret is masked until clicked
    fireEvent.click(screen.getByRole('tab', { name: 'Headers' }));
    const revealBtn = screen.getByRole('button', { name: 'Click to reveal secret' });
    expect(revealBtn).toBeTruthy();
    fireEvent.click(revealBtn);
    expect(screen.getByText(/Bearer sample-synthetic-token-001/i)).toBeTruthy();

    // 1-click Mock Response opens RuleDrawer prefilled
    fireEvent.click(screen.getByRole('button', { name: 'Mock Response' }));
    expect(screen.getByText('Traffic Rules & Security Settings')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });

    // Switch right pane to AI Chat (scoped to whole traffic list, with optional @#N mention chip)
    fireEvent.click(screen.getAllByRole('button', { name: 'AI Chat' })[0]!);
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

    // Active (unarchived) record in Inspector should NOT show Archive or Delete buttons
    fireEvent.click(screen.getAllByRole('button', { name: 'Inspect' })[0]!);
    expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();

    // Clear Failures filter from AI Chat so all 3 active records are in the list
    const clearBtn = screen.queryByRole('button', { name: 'Clear filters' });
    if (clearBtn) fireEvent.click(clearBtn);

    // 1-click bulk Archive List clears active traffic list cleanly
    fireEvent.click(screen.getByTestId('archive-list-btn'));
    expect(screen.queryByRole('listbox')).toBeNull();

    // Toggle Archived switch ON -> shows archived records + Delete Archived button
    fireEvent.click(screen.getByRole('switch'));
    expect(getTrafficRows()).toHaveLength(3);
    expect(screen.getByTestId('delete-archived-btn')).toBeTruthy();

    // Clicking Delete Archived purges archived items to free space
    fireEvent.click(screen.getByTestId('delete-archived-btn'));
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('toggles theme, exposes CA download link, and switches mobile bottom navigation tabs', () => {
    render(<App />);

    // CA download button points directly to /ca.pem
    const caLink = screen.getByRole('button', { name: 'CA' });
    expect(caLink.getAttribute('href')).toContain('/ca.pem');

    // 1-click Simulate Traffic button appends simulated record in preview mode
    expect(getTrafficRows()).toHaveLength(3);
    fireEvent.click(screen.getByTestId('simulate-traffic-btn'));
    expect(getTrafficRows()).toHaveLength(4);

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
