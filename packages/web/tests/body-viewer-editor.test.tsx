// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BodySnapshot, TrafficRecord } from '@proxybro/core';
import { BodyViewerEditor } from '../src/components/BodyViewerEditor';
import { RecordInspector } from '../src/components/RecordInspector';
import { MESSAGES } from '../src/i18n/messages';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const SAMPLE_PROTO_B64 = Buffer.concat([
  Buffer.from([0x0a, 0x10]),
  Buffer.from('checkout.started', 'utf8'),
  Buffer.from([0x10, 0x2a])
]).toString('base64');

describe('BodyViewerEditor & RecordInspector Response Body UX', () => {
  it('provides one unified always-highlighted editable editor with default ReJSON decoded preview, re-encoded mock save, inline folding, and mutually exclusive Format/Revert', async () => {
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

    const onSaveDirectMock = vi.fn().mockResolvedValue(undefined);

    render(
      <RecordInspector
        record={record}
        messages={MESSAGES.en}
        onSaveDirectMock={onSaveDirectMock}
        onResend={() => {}}
        onToggleArchive={() => {}}
        onDelete={() => {}}
        onSendStream={() => {}}
        onCloseStream={() => {}}
      />
    );

    // Zero redundant mode buttons (no Edit, Pretty, Raw, Code, or Tree toggle buttons!)
    expect(screen.getByTestId('body-viewer-response')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pretty' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Raw' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tree' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Code' })).toBeNull();

    // Formatted AND ReJSON-decoded by default! Format and Revert are mutually exclusive — only Revert is shown initially.
    expect(screen.queryByTestId('body-format-btn')).toBeNull();
    expect(screen.getByTestId('body-revert-btn')).toBeTruthy();
    expect(screen.getByTestId('rejson-reencode-hint')).toBeTruthy();

    // All nested JSON strings & Base64 JSON are ALREADY decoded on initial load for preview & editing!
    const textarea = screen.getByTestId('body-editor-textarea') as HTMLTextAreaElement;
    expect(textarea.value).toContain('\n  "user": "alice"');
    expect(textarea.value).toContain('"level": 2');
    expect(textarea.value).toContain('"ok": true');
    expect(textarea.value).toContain('"region": "ap-east-1"');
    const highlightedCode = screen.getByTestId('body-highlighted-code');
    expect(highlightedCode.textContent).toContain('"user": "alice"');
    const initialInlinePills = screen.getAllByTestId('rejson-inline-pill');
    expect(initialInlinePills.map((el) => el.getAttribute('data-rejson-path'))).toEqual([
      '$.meta',
      '$.meta.deep',
      '$.b64'
    ]);

    // Edit decoded JSON directly and click Save to Mock -> sends response mock data RE-ENCODED in the exact original codecs!
    const editedDecoded = textarea.value
      .replace('"level": 2', '"level": 99')
      .replace('"ok": true', '"ok": false')
      .replace('"region": "ap-east-1"', '"region": "us-west-2"');
    fireEvent.change(textarea, { target: { value: editedDecoded } });
    expect(screen.queryByTestId('inspector-quick-mock-save')).toBeNull();
    fireEvent.click(screen.getByTestId('inspector-direct-mock-btn'));
    await waitFor(() => expect(onSaveDirectMock).toHaveBeenCalledTimes(1));
    const savedMockBody = (onSaveDirectMock.mock.calls[0]?.[1] as { body: string }).body;
    const savedParsed = JSON.parse(savedMockBody) as { user: string; meta: string; b64: string };
    expect(savedParsed.user).toBe('alice');
    expect(typeof savedParsed.meta).toBe('string');
    const savedMeta = JSON.parse(savedParsed.meta) as { level: number; deep: string };
    expect(savedMeta.level).toBe(99);
    expect(typeof savedMeta.deep).toBe('string');
    expect(JSON.parse(savedMeta.deep)).toEqual({ ok: false });
    expect(Buffer.from(savedParsed.b64, 'base64').toString('utf8')).toBe('{"region":"us-west-2"}');

    // Wrap & Line Numbers toggle buttons work cleanly
    const wrapBtn = screen.getByTestId('body-wrap-toggle-btn');
    const lineNumBtn = screen.getByTestId('body-line-numbers-toggle-btn');
    expect(wrapBtn.getAttribute('aria-pressed')).toBe('true');
    expect(lineNumBtn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByTestId('editor-line-number').length).toBeGreaterThan(0);

    fireEvent.click(lineNumBtn);
    expect(lineNumBtn.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryAllByTestId('editor-line-number')).toHaveLength(0);
    fireEvent.click(lineNumBtn);
    expect(screen.getAllByTestId('editor-line-number').length).toBeGreaterThan(0);

    fireEvent.click(wrapBtn);
    expect(wrapBtn.getAttribute('aria-pressed')).toBe('false');
    expect((screen.getByTestId('body-editor-textarea') as HTMLTextAreaElement).getAttribute('wrap')).toBe('off');
    fireEvent.click(wrapBtn);
    expect((screen.getByTestId('body-editor-textarea') as HTMLTextAreaElement).getAttribute('wrap')).toBe('soft');

    // Clicking Revert restores exact raw minified JSON (undecoded) and mutually swaps to ONLY the Format button
    fireEvent.click(screen.getByTestId('body-revert-btn'));
    expect((screen.getByTestId('body-editor-textarea') as HTMLTextAreaElement).value).toBe(nested);
    expect(screen.queryByTestId('body-revert-btn')).toBeNull();
    expect(screen.getByTestId('body-format-btn')).toBeTruthy();
    // Inline pills STILL appear directly right after "meta": and "b64": even on raw single-line JSON!
    expect(screen.getAllByTestId('rejson-inline-pill').map((el) => el.getAttribute('data-rejson-path'))).toEqual([
      '$.meta',
      '$.b64'
    ]);

    // Clicking Format beautifies JSON in-place and mutually swaps back to ONLY the Revert button
    fireEvent.click(screen.getByTestId('body-format-btn'));
    expect((screen.getByTestId('body-editor-textarea') as HTMLTextAreaElement).value).toContain('\n  "user": "alice"');
    expect(screen.queryByTestId('body-format-btn')).toBeNull();
    expect(screen.getByTestId('body-revert-btn')).toBeTruthy();

    // Built-in inline code folding works directly inside the editor without switching modes
    fireEvent.click(screen.getByTestId('body-collapse-all-btn'));
    expect(screen.getByTestId('body-folded-code')).toBeTruthy();
    fireEvent.click(screen.getByTestId('body-expand-all-btn'));
    expect(screen.getByTestId('body-highlighted-code')).toBeTruthy();

    // Per-field clickable ReJSON pills allow toggling individual fields independently!
    const chipsBar = screen.getByTestId('rejson-chips-bar');
    expect(chipsBar.textContent).toContain('meta');
    expect(chipsBar.textContent).toContain('b64');

    // Click ONLY the `$.meta` chip -> decodes $.meta in-place while keeping $.b64 raw, and reveals nested $.meta.deep inline pill!
    const metaChip = chipsBar.querySelector('[data-rejson-path="$.meta"]') as HTMLButtonElement;
    expect(metaChip).toBeTruthy();
    fireEvent.click(metaChip);
    expect((screen.getByTestId('body-editor-textarea') as HTMLTextAreaElement).value).toContain('"level": 2');
    expect((screen.getByTestId('body-editor-textarea') as HTMLTextAreaElement).value).not.toContain('"region": "ap-east-1"');

    // Click the inline per-line pill right on $.meta.deep -> decodes nested $.meta.deep independently!
    const inlinePills = screen.getAllByTestId('rejson-inline-pill');
    const deepInlinePill = inlinePills.find((el) => el.getAttribute('data-rejson-path') === '$.meta.deep');
    expect(deepInlinePill).toBeTruthy();
    fireEvent.click(deepInlinePill!);
    expect((screen.getByTestId('body-editor-textarea') as HTMLTextAreaElement).value).toContain('"ok": true');

    // Clicking the inline pill for $.b64 decodes $.b64 -> "region": "ap-east-1"
    const b64InlinePill = screen
      .getAllByTestId('rejson-inline-pill')
      .find((el) => el.getAttribute('data-rejson-path') === '$.b64');
    expect(b64InlinePill).toBeTruthy();
    fireEvent.click(b64InlinePill!);
    expect((screen.getByTestId('body-editor-textarea') as HTMLTextAreaElement).value).toContain('"region": "ap-east-1"');

    // Clicking Revert restores the exact original untouched content and swaps to Format only
    fireEvent.click(screen.getByTestId('body-revert-btn'));
    expect((screen.getByTestId('body-editor-textarea') as HTMLTextAreaElement).value).toBe(nested);
    expect(screen.queryByTestId('body-revert-btn')).toBeNull();
    expect(screen.getByTestId('body-format-btn')).toBeTruthy();
  });

  it('auto-decodes binary Protobuf payloads without a schema in the unified highlighted foldable editor', () => {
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
    const highlighted = screen.getByTestId('body-highlighted-code').textContent ?? '';
    expect(highlighted).toContain('"checkout.started"');
    expect(highlighted).toContain('42');
    // Multi-line decoded protobuf immediately has inline gutter fold toggle on line 0
    expect(screen.getByTestId('fold-toggle-line-0')).toBeTruthy();
  });

  it('allows immediate editing, Format, conditional Revert, Vim Mode (NORMAL/INSERT/dd/u/:w), and 1-click Add to Mock', async () => {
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
        vimMode={true}
        messages={MESSAGES.en}
        onSaveDirectMock={onSaveDirectMock}
      />
    );

    // No redundant Vim button inside textarea toolbar (Vim is controlled globally from topbar!)
    expect(screen.queryByTestId('body-vim-toggle-btn')).toBeNull();

    // Directly editable right away — pre-formatted by default and starts in NORMAL mode when global Vim is active
    const textarea = screen.getByTestId('body-editor-textarea') as HTMLTextAreaElement;
    expect(textarea.value).toBe('{\n  "a": 1,\n  "b": 2\n}');
    expect(screen.queryByTestId('body-format-btn')).toBeNull();
    expect(screen.getByTestId('body-revert-btn')).toBeTruthy();
    expect(screen.getByTestId('vim-mode-badge').textContent).toContain('-- NORMAL --');

    // Focusing textarea in NORMAL mode renders a distinct solid Vim block cursor (vs thin caret in INSERT)!
    fireEvent.focus(textarea);
    expect(screen.getByTestId('vim-block-cursor')).toBeTruthy();
    expect(textarea.getAttribute('data-vim-mode')).toBe('NORMAL');

    // Enter INSERT mode -> block cursor disappears and thin caret takes over, allowing direct edits
    fireEvent.keyDown(textarea, { key: 'i' });
    expect(screen.getByTestId('vim-mode-badge').textContent).toContain('-- INSERT --');
    expect(screen.queryByTestId('vim-block-cursor')).toBeNull();
    expect(textarea.getAttribute('data-vim-mode')).toBe('INSERT');

    // Edit content into unformatted JSON -> mutually switches to Format button; return to NORMAL with Esc and Format
    fireEvent.change(textarea, { target: { value: '{"alpha":1,"beta":2}' } });
    expect(screen.getByTestId('body-format-btn')).toBeTruthy();
    expect(screen.queryByTestId('body-revert-btn')).toBeNull();
    fireEvent.keyDown(textarea, { key: 'Escape' });
    expect(screen.getByTestId('vim-mode-badge').textContent).toContain('-- NORMAL --');
    expect(screen.getByTestId('vim-block-cursor')).toBeTruthy();

    fireEvent.click(screen.getByTestId('body-format-btn'));
    expect(textarea.value).toBe('{\n  "alpha": 1,\n  "beta": 2\n}');
    expect(screen.queryByTestId('body-format-btn')).toBeNull();
    expect(screen.getByTestId('body-revert-btn')).toBeTruthy();

    // Move down with j and delete line with dd, then undo with u
    textarea.setSelectionRange(0, 0);
    fireEvent.keyDown(textarea, { key: 'j' });
    fireEvent.keyDown(textarea, { key: 'd' });
    fireEvent.keyDown(textarea, { key: 'd' });
    expect(textarea.value).not.toContain('"alpha"');

    fireEvent.keyDown(textarea, { key: 'u' });
    expect(textarea.value).toContain('"alpha"');

    // Enter INSERT mode with i, return to NORMAL with Escape — and STAY focused in textarea!
    textarea.focus();
    fireEvent.keyDown(textarea, { key: 'i' });
    expect(screen.getByTestId('vim-mode-badge').textContent).toContain('-- INSERT --');
    fireEvent.keyDown(textarea, { key: 'Escape' });
    expect(screen.getByTestId('vim-mode-badge').textContent).toContain('-- NORMAL --');
    expect(document.activeElement).toBe(textarea);
    fireEvent.keyDown(textarea, { key: 'Escape' });
    expect(document.activeElement).toBe(textarea);

    // Inline Vim / search jumps to "beta", and Esc cancels search prompt
    fireEvent.keyDown(textarea, { key: '/' });
    const searchInput = screen.getByTestId('vim-search-input');
    fireEvent.change(searchInput, { target: { value: 'beta' } });
    fireEvent.submit(searchInput.closest('form')!);
    expect(screen.getByTestId('vim-mode-badge').textContent).toContain('/beta');

    // Pressing / then Esc cancels search cleanly
    fireEvent.keyDown(textarea, { key: '/' });
    fireEvent.keyDown(screen.getByTestId('vim-search-input'), { key: 'Escape' });
    expect(screen.queryByTestId('vim-search-input')).toBeNull();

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

  it('distinguishes SSE directives (event:/data:) from embedded JSON, formats only the JSON parts, and supports folding + Revert', () => {
    const sseRaw = 'event: order\ndata: {"orderId":"ord_881","step":"packed"}';
    const body: BodySnapshot = {
      encoding: 'utf8',
      content: sseRaw,
      byteLength: sseRaw.length,
      truncated: false,
      contentType: 'text/event-stream'
    };

    render(
      <BodyViewerEditor
        title="Response Body"
        body={body}
        editable={true}
        defaultStatus={200}
        messages={MESSAGES.en}
      />
    );

    // Formatted by default: preserves `event: order` and pretty-prints ONLY the JSON after `data: `
    const textarea = screen.getByTestId('body-editor-textarea') as HTMLTextAreaElement;
    expect(textarea.value).toBe(
      'event: order\ndata: {\n  "orderId": "ord_881",\n  "step": "packed"\n}'
    );
    expect(screen.queryByTestId('body-format-btn')).toBeNull();
    expect(screen.getByTestId('body-revert-btn')).toBeTruthy();
    // Inline fold chevron immediately appears on line 1 (`data: {`)
    expect(screen.getByTestId('fold-toggle-line-1')).toBeTruthy();

    // Revert restores exact original SSE text and swaps button to Format only
    fireEvent.click(screen.getByTestId('body-revert-btn'));
    expect((screen.getByTestId('body-editor-textarea') as HTMLTextAreaElement).value).toBe(sseRaw);
    expect(screen.queryByTestId('body-revert-btn')).toBeNull();
    expect(screen.getByTestId('body-format-btn')).toBeTruthy();

    // Format beautifies again and swaps back to Revert only
    fireEvent.click(screen.getByTestId('body-format-btn'));
    expect((screen.getByTestId('body-editor-textarea') as HTMLTextAreaElement).value).toBe(
      'event: order\ndata: {\n  "orderId": "ord_881",\n  "step": "packed"\n}'
    );
    expect(screen.queryByTestId('body-format-btn')).toBeNull();
    expect(screen.getByTestId('body-revert-btn')).toBeTruthy();
  });

  it('preserves exact JSON syntax highlight colors when moving the Vim NORMAL block cursor inside keys and strings', () => {
    const json = '{\n  "message": "hello world"\n}';
    const body: BodySnapshot = {
      encoding: 'utf8',
      content: json,
      byteLength: json.length,
      truncated: false,
      contentType: 'application/json'
    };

    render(
      <BodyViewerEditor
        title="Response Body"
        body={body}
        editable={true}
        defaultStatus={200}
        vimMode={true}
        messages={MESSAGES.en}
      />
    );

    const textarea = screen.getByTestId('body-editor-textarea') as HTMLTextAreaElement;
    textarea.setSelectionRange(0, 0);
    textarea.focus();

    // Move down to line 2 (`  "message": "hello world"`) and into the middle of `"message"`
    fireEvent.keyDown(textarea, { key: 'j' });
    fireEvent.keyDown(textarea, { key: 'l' });
    fireEvent.keyDown(textarea, { key: 'l' });
    fireEvent.keyDown(textarea, { key: 'l' });
    fireEvent.keyDown(textarea, { key: 'l' });

    const cursorEl = screen.getByTestId('vim-block-cursor');
    expect(cursorEl.textContent).toBe('e');

    // The left and right parts of `"message":` must BOTH keep key highlight (`text-syn-key`),
    // and `"hello world"` must keep string highlight (`text-syn-string`) — never broken by slicing!
    const highlighted = screen.getByTestId('body-highlighted-code');
    const spans = Array.from(highlighted.querySelectorAll('span'));
    const leftKeyPart = spans.find((el) => el.textContent === '"m');
    const rightKeyPart = spans.find((el) => el.textContent === 'ssage":');
    const stringPart = spans.find((el) => el.textContent === '"hello world"');
    expect(leftKeyPart?.className).toContain('text-syn-key');
    expect(rightKeyPart?.className).toContain('text-syn-key');
    expect(stringPart?.className).toContain('text-syn-string');
  });

  it('supports full Vim NORMAL/INSERT editing: insert-session undo (u), dw, D, C, ci", and dot-repeat (.)', () => {
    const raw = '{\n  "status": "pending",\n  "note": "hello world foo"\n}';
    const body: BodySnapshot = {
      encoding: 'utf8',
      content: raw,
      byteLength: raw.length,
      truncated: false,
      contentType: 'application/json'
    };

    render(
      <BodyViewerEditor
        title="Response Body"
        body={body}
        editable={true}
        defaultStatus={200}
        vimMode={true}
        messages={MESSAGES.en}
      />
    );

    const textarea = screen.getByTestId('body-editor-textarea') as HTMLTextAreaElement;
    textarea.focus();

    // 1. Insert mode typing -> Esc -> `u` undoes the entire INSERT session cleanly!
    const statusValIdx = textarea.value.indexOf('pending');
    textarea.setSelectionRange(statusValIdx, statusValIdx);
    fireEvent.keyDown(textarea, { key: 'i' });
    expect(screen.getByTestId('vim-mode-badge').textContent).toContain('-- INSERT --');
    fireEvent.change(textarea, {
      target: {
        value: textarea.value.slice(0, statusValIdx) + 'XYZ_' + textarea.value.slice(statusValIdx)
      }
    });
    textarea.setSelectionRange(statusValIdx + 4, statusValIdx + 4);
    fireEvent.keyDown(textarea, { key: 'Escape' });
    expect(textarea.value).toContain('"XYZ_pending"');
    fireEvent.keyDown(textarea, { key: 'u' });
    expect(textarea.value).toBe(raw);

    // 2. `ci"` inside "pending" -> clears inner string, enters INSERT, type "ok" -> Esc -> repeat with `.` on "hello world foo"!
    const insidePending = textarea.value.indexOf('pending') + 2;
    textarea.setSelectionRange(insidePending, insidePending);
    fireEvent.keyDown(textarea, { key: 'c' });
    fireEvent.keyDown(textarea, { key: 'i' });
    fireEvent.keyDown(textarea, { key: '"' });
    expect(screen.getByTestId('vim-mode-badge').textContent).toContain('-- INSERT --');
    expect(textarea.value).toContain('"status": ""');

    const emptyQuotePos = textarea.value.indexOf('""') + 1;
    fireEvent.change(textarea, {
      target: { value: textarea.value.slice(0, emptyQuotePos) + 'ok' + textarea.value.slice(emptyQuotePos) }
    });
    textarea.setSelectionRange(emptyQuotePos + 2, emptyQuotePos + 2);
    fireEvent.keyDown(textarea, { key: 'Escape' });
    expect(textarea.value).toContain('"status": "ok"');

    // Move into `"hello world foo"` and press `.` -> repeats `ci"` + "ok"!
    const insideNote = textarea.value.indexOf('hello') + 1;
    textarea.setSelectionRange(insideNote, insideNote);
    fireEvent.keyDown(textarea, { key: '.' });
    expect(textarea.value).toContain('"note": "ok"');

    // Undo `.` with `u` -> restores `"hello world foo"`
    fireEvent.keyDown(textarea, { key: 'u' });
    expect(textarea.value).toContain('"note": "hello world foo"');

    // 3. `dw` deletes word "hello " -> leaves `"world foo"`, and `.` deletes "world "!
    const helloPos = textarea.value.indexOf('hello');
    textarea.setSelectionRange(helloPos, helloPos);
    fireEvent.keyDown(textarea, { key: 'd' });
    fireEvent.keyDown(textarea, { key: 'w' });
    expect(textarea.value).toContain('"note": "world foo"');
    fireEvent.keyDown(textarea, { key: '.' });
    expect(textarea.value).toContain('"note": "foo"');
    fireEvent.keyDown(textarea, { key: 'u' });
    fireEvent.keyDown(textarea, { key: 'u' });
    expect(textarea.value).toContain('"note": "hello world foo"');

    // 4. `D` deletes from cursor to end of line; `u` restores it!
    const worldPos = textarea.value.indexOf('world');
    textarea.setSelectionRange(worldPos, worldPos);
    fireEvent.keyDown(textarea, { key: 'D' });
    expect(textarea.value).toContain('"note": "hello \n}');
    fireEvent.keyDown(textarea, { key: 'u' });
    expect(textarea.value).toContain('"note": "hello world foo"');

    // 5. `C` deletes to end of line and enters INSERT mode; typing + Esc + `u` undoes cleanly!
    const worldPos2 = textarea.value.indexOf('world');
    textarea.setSelectionRange(worldPos2, worldPos2);
    fireEvent.keyDown(textarea, { key: 'C' });
    expect(screen.getByTestId('vim-mode-badge').textContent).toContain('-- INSERT --');
    expect(textarea.value).toContain('"note": "hello \n}');
    fireEvent.change(textarea, {
      target: { value: textarea.value.replace('"note": "hello \n}', '"note": "hello bar"\n}') }
    });
    textarea.setSelectionRange(worldPos2 + 4, worldPos2 + 4);
    fireEvent.keyDown(textarea, { key: 'Escape' });
    expect(textarea.value).toContain('"note": "hello bar"');
    fireEvent.keyDown(textarea, { key: 'u' });
    expect(textarea.value).toContain('"note": "hello world foo"');
  });
});
