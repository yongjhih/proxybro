// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BodySnapshot, TrafficRecord } from '@proxybro/core';
import { BodyViewerEditor } from '../src/components/BodyViewerEditor';
import { RecordInspector } from '../src/components/RecordInspector';
import { MESSAGES } from '../src/i18n/messages';

afterEach(() => {
  cleanup();
});

const SAMPLE_PROTO_B64 = Buffer.concat([
  Buffer.from([0x0a, 0x10]),
  Buffer.from('checkout.started', 'utf8'),
  Buffer.from([0x10, 0x2a])
]).toString('base64');

describe('BodyViewerEditor & RecordInspector Response Body UX', () => {
  it('defaults RecordInspector to Body tab showing Response Body first with ReJSON recursive decoding and collapsible tree', () => {
    const nested = JSON.stringify({
      user: 'alice',
      meta: JSON.stringify({ level: 2, deep: JSON.stringify({ ok: true }) }),
      b64: Buffer.from(JSON.stringify({ region: 'ap-east-1' })).toString('base64')
    });

    const record: TrafficRecord = {
      id: 'rec-rejson',
      kind: 'https',
      method: 'GET',
      url: 'https://api.example.com/v2/feed',
      scheme: 'https',
      host: 'api.example.com',
      path: '/v2/feed',
      query: '',
      status: 200,
      contentType: 'application/json',
      requestHeaders: {},
      responseHeaders: { 'content-type': 'application/json' },
      responseBody: {
        encoding: 'utf8',
        content: nested,
        byteLength: nested.length,
        truncated: false,
        contentType: 'application/json'
      },
      client: { id: 'local:Chrome', kind: 'local', label: 'local:Chrome' },
      timing: { startedAt: 1000, waitingMs: 30, downloadingMs: 10, totalMs: 40 },
      archived: false,
      mutations: []
    };

    render(
      <RecordInspector
        record={record}
        messages={MESSAGES.en}
        onCreateMockFromRecord={() => {}}
        onResend={() => {}}
        onToggleArchive={() => {}}
        onDelete={() => {}}
        onSendStream={() => {}}
        onCloseStream={() => {}}
      />
    );

    // Body tab is active by default — Response Body tree renders immediately without clicking tabs!
    expect(screen.getByTestId('body-viewer-response')).toBeTruthy();
    expect(screen.getByTestId('body-json-tree')).toBeTruthy();

    // ReJSON automatically decoded nested JSON strings + Base64 JSON
    const rejsonBtn = screen.getByTestId('rejson-toggle-btn');
    expect(rejsonBtn.textContent).toContain('ReJSON');
    expect(screen.getByText('"ap-east-1"')).toBeTruthy();

    // Collapse All hides nested leaf values; Expand All brings them back
    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(screen.queryByText('"ap-east-1"')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(screen.getByText('"ap-east-1"')).toBeTruthy();

    // Pretty syntax-highlighted code mode & Raw mode
    fireEvent.click(screen.getByRole('button', { name: 'Pretty' }));
    expect(screen.getByTestId('body-highlighted-code').textContent).toContain('"region": "ap-east-1"');
    fireEvent.click(screen.getByRole('button', { name: 'Raw' }));
    expect(screen.getByTestId('body-raw-pre').textContent).toContain('"meta":');
  });

  it('auto-decodes binary Protobuf payloads without a schema', () => {
    const protoBody: BodySnapshot = {
      encoding: 'base64',
      content: SAMPLE_PROTO_B64,
      byteLength: 20,
      truncated: false,
      contentType: 'application/x-protobuf'
    };

    render(
      <BodyViewerEditor
        title="Response Body"
        body={protoBody}
        editable={true}
        defaultStatus={200}
        messages={MESSAGES.en}
      />
    );

    expect(screen.getByText('Schema-less Protobuf')).toBeTruthy();
    expect(screen.getByText('"checkout.started"')).toBeTruthy();
    expect(screen.getByText('42')).toBeTruthy();
  });

  it('supports inline Edit mode, Beauty formatting, Vim Mode (NORMAL/INSERT/dd/u/:w), and 1-click Add to Mock', async () => {
    const onSaveDirectMock = vi.fn().mockResolvedValue(undefined);
    const body: BodySnapshot = {
      encoding: 'utf8',
      content: '{"a":1,"b":2}',
      byteLength: 13,
      truncated: false,
      contentType: 'application/json'
    };

    render(
      <BodyViewerEditor
        title="Response Body"
        body={body}
        editable={true}
        defaultStatus={200}
        messages={MESSAGES.en}
        onSaveDirectMock={onSaveDirectMock}
      />
    );

    // Switch to Edit mode
    fireEvent.click(screen.getByTestId('body-edit-mode-btn'));
    const textarea = screen.getByTestId('body-editor-textarea') as HTMLTextAreaElement;

    // Minify and run Beauty button
    fireEvent.change(textarea, { target: { value: '{"alpha":1,"beta":2}' } });
    fireEvent.click(screen.getByTestId('body-beauty-btn'));
    expect(textarea.value).toBe('{\n  "alpha": 1,\n  "beta": 2\n}');

    // Enable Vim Mode -> starts in NORMAL mode
    fireEvent.click(screen.getByTestId('body-vim-toggle-btn'));
    expect(screen.getByTestId('vim-mode-badge').textContent).toContain('-- NORMAL --');

    // Move down with j and delete line with dd, then undo with u
    textarea.setSelectionRange(0, 0);
    fireEvent.keyDown(textarea, { key: 'j' });
    fireEvent.keyDown(textarea, { key: 'd' });
    fireEvent.keyDown(textarea, { key: 'd' });
    expect(textarea.value).not.toContain('"alpha"');

    fireEvent.keyDown(textarea, { key: 'u' });
    expect(textarea.value).toContain('"alpha"');

    // Enter INSERT mode with i, return to NORMAL with Escape
    fireEvent.keyDown(textarea, { key: 'i' });
    expect(screen.getByTestId('vim-mode-badge').textContent).toContain('-- INSERT --');
    fireEvent.keyDown(textarea, { key: 'Escape' });
    expect(screen.getByTestId('vim-mode-badge').textContent).toContain('-- NORMAL --');

    // Edit status code & trigger 1-click Add to Mock via Vim :w command
    const statusInput = screen.getByTestId('inline-mock-status-input') as HTMLInputElement;
    fireEvent.change(statusInput, { target: { value: '201' } });
    fireEvent.keyDown(textarea, { key: ':' });
    const cmdInput = screen.getByTestId('vim-command-input');
    fireEvent.change(cmdInput, { target: { value: 'w' } });
    fireEvent.submit(cmdInput.closest('form')!);

    await waitFor(() => {
      expect(onSaveDirectMock).toHaveBeenCalledWith({
        body: '{\n  "alpha": 1,\n  "beta": 2\n}',
        status: 201
      });
    });

    // Direct 1-click button also works
    fireEvent.click(screen.getByTestId('inspector-quick-mock-save'));
    await waitFor(() => {
      expect(onSaveDirectMock).toHaveBeenCalledTimes(2);
    });
  });
});
