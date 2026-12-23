// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';

beforeEach(() => {
  window.localStorage.clear();
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('API Workbench & Editable Traffic Resend UX', () => {
  it('opens a captured traffic item directly in Workbench, runs /parameterize + /gen-tests AI Skills, imports cURL, and sends requests', async () => {
    render(<App />);

    // 1. Click a captured sample record inside the traffic listbox and hit "Open in Workbench"
    const trafficRows = within(screen.getByRole('listbox')).getAllByRole('option');
    const feedRow = trafficRows.find((r) => r.textContent?.includes('/v2/feed')) ?? trafficRows[0]!;
    fireEvent.click(feedRow);
    fireEvent.click(screen.getByTestId('inspector-open-workbench-btn'));

    // Workbench pane should now be active with the captured record URL loaded
    expect(screen.getByTestId('api-workbench-pane')).toBeTruthy();
    const urlInput = screen.getByTestId('workbench-url-input') as HTMLInputElement;
    expect(urlInput.value).toContain('https://api.example.test/v2/feed');

    // 2. Run /parameterize AI Skill and apply -> extracts {{baseUrl}} into Environment
    fireEvent.click(screen.getByTestId('workbench-ai-skill-parameterize'));
    await waitFor(() => expect(screen.getByTestId('workbench-ai-result')).toBeTruthy());
    fireEvent.click(screen.getByTestId('workbench-ai-apply-btn'));

    await waitFor(() => {
      expect((screen.getByTestId('workbench-url-input') as HTMLInputElement).value).toBe('{{baseUrl}}/v2/feed?cursor=0');
    });

    // 3. Create a Collection & save request
    fireEvent.change(screen.getByTestId('workbench-new-collection-input'), { target: { value: 'Feed QA' } });
    fireEvent.click(screen.getByTestId('workbench-create-collection-btn'));
    fireEvent.click(screen.getByTestId('workbench-save-request-btn'));

    // 4. Send request and verify response panel appears
    fireEvent.click(screen.getByTestId('workbench-send-btn'));
    await waitFor(() => expect(screen.getByTestId('workbench-response-panel')).toBeTruthy());

    // 5. Run /gen-tests AI Skill and apply assertions
    fireEvent.click(screen.getByTestId('workbench-ai-skill-gen-tests'));
    await waitFor(() => expect(screen.getByTestId('workbench-ai-apply-btn')).toBeTruthy());
    fireEvent.click(screen.getByTestId('workbench-ai-apply-btn'));

    // 6. Import a cURL command into a new collection
    fireEvent.click(screen.getByTestId('workbench-toggle-import-btn'));
    fireEvent.change(screen.getByTestId('workbench-import-textarea'), {
      target: { value: `curl -X POST 'https://pay.example.test/v1/charge' -H 'X-Env: qa' -d '{"amt":99}'` }
    });
    fireEvent.click(screen.getByTestId('workbench-import-submit-btn'));

    await waitFor(() => {
      expect((screen.getByTestId('workbench-url-input') as HTMLInputElement).value).toBe(
        'https://pay.example.test/v1/charge'
      );
    });

    // 7. Switch back to Traffic monitor cleanly
    fireEvent.click(screen.getByTestId('topbar-mode-traffic'));
    expect(screen.getByTestId('workspace-root')).toBeTruthy();
  });

  it('allows editing URL, query parameters (synced with URL), and headers before resending a captured traffic item', async () => {
    render(<App />);

    const trafficRows = within(screen.getByRole('listbox')).getAllByRole('option');
    const feedRow = trafficRows.find((r) => r.textContent?.includes('/v2/feed')) ?? trafficRows[0]!;
    fireEvent.click(feedRow);

    // Open Edit & Resend composer
    fireEvent.click(screen.getByTestId('inspector-edit-resend-btn'));
    expect(screen.getByTestId('inspector-edit-resend-panel')).toBeTruthy();

    // Edit URL host/path directly
    const urlInput = screen.getByTestId('resend-url-input') as HTMLInputElement;
    fireEvent.change(urlInput, { target: { value: 'https://staging.example.test/v3/feed?cursor=0' } });

    // Edit existing query param and add a new query param -> verify URL syncs live!
    fireEvent.change(screen.getByTestId('resend-query-val-0'), { target: { value: '42' } });
    fireEvent.click(screen.getByTestId('resend-add-query-btn'));
    fireEvent.change(screen.getByTestId('resend-query-key-1'), { target: { value: 'debug' } });
    fireEvent.change(screen.getByTestId('resend-query-val-1'), { target: { value: 'true' } });
    expect((screen.getByTestId('resend-url-input') as HTMLInputElement).value).toBe(
      'https://staging.example.test/v3/feed?cursor=42&debug=true'
    );

    // Add a custom header
    fireEvent.click(screen.getByTestId('resend-add-header-btn'));
    const headerKeyInputs = screen.getAllByPlaceholderText('Header-Name');
    const headerValInputs = screen.getAllByPlaceholderText('value');
    fireEvent.change(headerKeyInputs[headerKeyInputs.length - 1]!, { target: { value: 'x-replay-mode' } });
    fireEvent.change(headerValInputs[headerValInputs.length - 1]!, { target: { value: 'staging-qa' } });

    // Submit edited resend -> newly resent item appears and becomes selected with updated URL & headers!
    fireEvent.click(screen.getByTestId('resend-submit-btn'));
    await waitFor(() => {
      expect(screen.queryByTestId('inspector-edit-resend-panel')).toBeNull();
    });

    // Inspector should now display the resent URL with modified host, path, and query params
    expect(screen.getByText('https://staging.example.test/v3/feed?cursor=42&debug=true')).toBeTruthy();
  });
});
