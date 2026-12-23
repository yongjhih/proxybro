import { useCallback, useEffect, useMemo, useState } from 'react';
import type { BodySnapshot, MockRule } from '@proxybro/core';
import { PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { BodyViewerEditor } from '@/components/BodyViewerEditor';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type { AppMessages } from '@/i18n/messages';

export interface MockDraft {
  name: string;
  method: string;
  urlPattern: string;
  action: 'respond' | 'block' | 'forward';
  status: string;
  body: string;
  delayMs: string;
  forwardTo: string;
  clients: string;
}

interface MockDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly editingMockId?: string | null;
  readonly initialDraft?: MockDraft | null;
  readonly vimMode?: boolean;
  readonly onToggleVimMode?: () => void;
  readonly mocks: readonly MockRule[];
  readonly messages: AppMessages;
  readonly onCreateMock: (payload: Record<string, unknown>) => Promise<void>;
  readonly onUpdateMock: (id: string, patch: Record<string, unknown>) => Promise<void>;
  readonly onToggleMock: (mock: MockRule) => Promise<void>;
  readonly onDeleteMock: (id: string) => Promise<void>;
}

const EMPTY_MOCK: MockDraft = {
  name: '',
  method: 'GET',
  urlPattern: 'https://api.example.com/v1/*',
  action: 'respond',
  status: '200',
  body: '{\n  "ok": true\n}',
  delayMs: '0',
  forwardTo: '',
  clients: ''
};

function mockToDraft(mock: MockRule): MockDraft {
  return {
    name: mock.name,
    method: mock.method,
    urlPattern: mock.urlPattern,
    action: mock.action,
    status: String(mock.status ?? 200),
    body: mock.body ?? '',
    delayMs: String(mock.delayMs ?? 0),
    forwardTo: mock.forwardTo ?? '',
    clients: mock.clientScope.mode === 'selected' ? mock.clientScope.clients.join(', ') : ''
  };
}

function buildScope(clientsCsv: string) {
  const trimmed = clientsCsv.trim();
  if (!trimmed) return { mode: 'all' };
  const clients = trimmed
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);
  return { mode: 'selected', clients };
}

/**
 * Pure Mock / Rewrite (forwardTo) / Block dialog — intentionally contains ONLY
 * mock rules (no Settings, Security, Headers, or Stream tabs) and embeds the
 * full BodyViewerEditor (Tree / Pretty / Raw / Edit + Beauty + Vim + ReJSON).
 */
export function MockDialog({
  open,
  onOpenChange,
  editingMockId,
  initialDraft,
  vimMode,
  onToggleVimMode,
  mocks,
  messages,
  onCreateMock,
  onUpdateMock,
  onToggleMock,
  onDeleteMock
}: MockDialogProps) {
  const [selectedMockId, setSelectedMockId] = useState<string | null>(editingMockId ?? null);
  const [draft, setDraft] = useState<MockDraft>(initialDraft ?? EMPTY_MOCK);
  const [editorSessionKey, setEditorSessionKey] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    if (editingMockId) {
      const target = mocks.find((m) => m.id === editingMockId);
      if (target) {
        setSelectedMockId(target.id);
        setDraft(mockToDraft(target));
        setEditorSessionKey((k) => k + 1);
        return;
      }
    }
    setSelectedMockId(null);
    setDraft(initialDraft ?? EMPTY_MOCK);
    setEditorSessionKey((k) => k + 1);
  }, [open, editingMockId, initialDraft]);

  const editorBodySnapshot = useMemo<BodySnapshot>(
    () => ({
      encoding: 'utf8',
      content: draft.body,
      byteLength: draft.body.length,
      truncated: false,
      contentType: 'application/json'
    }),
    // Only recreate snapshot when switching between mocks / creating new mock
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editorSessionKey]
  );

  const handleEditorDraftChange = useCallback((params: { readonly body: string; readonly status: number }) => {
    setDraft((prev) => (prev.body === params.body ? prev : { ...prev, body: params.body }));
  }, []);

  const runGuarded = async (fn: () => Promise<void>) => {
    setErrorMsg(null);
    try {
      await fn();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSave = () => {
    void runGuarded(async () => {
      const payload: Record<string, unknown> = {
        name: draft.name.trim() || `${draft.method} ${draft.urlPattern}`,
        method: draft.method,
        urlPattern: draft.urlPattern,
        action: draft.action,
        clientScope: buildScope(draft.clients),
        ...(draft.action === 'respond'
          ? { status: Number(draft.status || 200), body: draft.body }
          : {}),
        ...(Number(draft.delayMs) > 0 ? { delayMs: Number(draft.delayMs) } : { delayMs: 0 }),
        ...(draft.action === 'forward' ? { forwardTo: draft.forwardTo } : {})
      };
      if (selectedMockId) {
        await onUpdateMock(selectedMockId, payload);
      } else {
        await onCreateMock(payload);
        setDraft(EMPTY_MOCK);
        setEditorSessionKey((k) => k + 1);
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="pure-mock-dialog"
        className="max-h-[88dvh] overflow-y-auto sm:max-w-3xl"
      >
        <DialogHeader>
          <DialogTitle>{messages.dialogMockTitle}</DialogTitle>
          <DialogDescription>{messages.dialogMockDesc}</DialogDescription>
        </DialogHeader>

        {errorMsg && (
          <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">
            {messages.validationErrorPrefix}
            {errorMsg}
          </div>
        )}

        <div className="flex flex-col gap-4">
          {/* Focused Mock Editor Form (Single primary action at bottom: Update Mock when editing, Add Mock when creating) */}
          <div className="grid grid-cols-2 gap-2.5 rounded-md border bg-muted/30 p-3">
            <div className="col-span-2 flex items-center justify-between gap-2">
              <span className="truncate text-xs font-semibold text-foreground">
                {selectedMockId ? `${messages.editMock}: ${draft.name || selectedMockId}` : messages.newMock}
              </span>
              {selectedMockId && (() => {
                const currentMock = mocks.find((m) => m.id === selectedMockId);
                if (!currentMock) return null;
                return (
                  <div className="flex items-center gap-2">
                    <Switch
                      size="sm"
                      data-testid="mock-dialog-active-toggle"
                      aria-label={`Toggle ${currentMock.name || currentMock.urlPattern}`}
                      checked={currentMock.enabled}
                      onCheckedChange={() => void runGuarded(() => onToggleMock(currentMock))}
                    />
                  </div>
                );
              })()}
            </div>

            <label className="flex flex-col gap-1 text-xs">
              <span>{messages.fieldMethod}</span>
              <Input
                value={draft.method}
                onChange={(e) => setDraft({ ...draft, method: e.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span>{messages.fieldAction}</span>
              <select
                aria-label={messages.fieldAction}
                value={draft.action}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    action: e.target.value as 'respond' | 'block' | 'forward'
                  })
                }
                className="h-8 rounded-lg border border-input bg-background px-2 text-sm"
              >
                <option value="respond">respond (mock)</option>
                <option value="forward">forward (rewrite / forwardTo)</option>
                <option value="block">block (network error)</option>
              </select>
            </label>

            <label className="col-span-2 flex flex-col gap-1 text-xs">
              <span>{messages.fieldPattern}</span>
              <Input
                value={draft.urlPattern}
                onChange={(e) => setDraft({ ...draft, urlPattern: e.target.value })}
              />
            </label>

            {draft.action === 'respond' && (
              <>
                <label className="flex flex-col gap-1 text-xs">
                  <span>{messages.fieldStatus}</span>
                  <Input
                    type="number"
                    value={draft.status}
                    onChange={(e) => setDraft({ ...draft, status: e.target.value })}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span>{messages.fieldDelay}</span>
                  <Input
                    type="number"
                    value={draft.delayMs}
                    onChange={(e) => setDraft({ ...draft, delayMs: e.target.value })}
                  />
                </label>
                <div className="col-span-2 rounded-md border bg-card p-2.5" data-testid="mock-dialog-body-editor">
                  <BodyViewerEditor
                    key={`mock-editor-${editorSessionKey}`}
                    title={messages.fieldBody}
                    body={editorBodySnapshot}
                    editable={true}
                    hideInlineMockBar={true}
                    {...(vimMode !== undefined ? { vimMode } : {})}
                    {...(onToggleVimMode ? { onToggleVimMode } : {})}
                    defaultStatus={Number(draft.status) || 200}
                    messages={messages}
                    onDraftChange={handleEditorDraftChange}
                  />
                </div>
              </>
            )}

            {draft.action === 'forward' && (
              <label className="col-span-2 flex flex-col gap-1 text-xs">
                <span>{messages.fieldForwardTo}</span>
                <Input
                  value={draft.forwardTo}
                  onChange={(e) => setDraft({ ...draft, forwardTo: e.target.value })}
                  placeholder="https://staging.example.com/v2/"
                />
              </label>
            )}

            <label className="col-span-2 flex flex-col gap-1 text-xs">
              <span>{messages.fieldClients}</span>
              <Input
                value={draft.clients}
                onChange={(e) => setDraft({ ...draft, clients: e.target.value })}
                placeholder="lan:192.168.1.42, local:Chrome"
              />
            </label>

            <div className="col-span-2 flex items-center justify-between gap-2 pt-1">
              {selectedMockId ? (
                <Button
                  size="sm"
                  variant="destructive"
                  data-testid="mock-dialog-delete-btn"
                  onClick={() =>
                    void runGuarded(async () => {
                      await onDeleteMock(selectedMockId);
                      onOpenChange(false);
                    })
                  }
                >
                  <Trash2Icon data-icon="inline-start" />
                  {messages.actionDelete}
                </Button>
              ) : (
                <span />
              )}
              <Button size="sm" data-testid="mock-dialog-save-btn" onClick={handleSave}>
                {selectedMockId ? <PencilIcon data-icon="inline-start" /> : <PlusIcon data-icon="inline-start" />}
                {selectedMockId ? messages.updateMock : messages.addMock}
              </Button>
            </div>
          </div>

          {/* Configured Mocks List — only shown when opened from the Mocks overview (not cluttering single-item Detail view) */}
          {!selectedMockId && mocks.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {mocks.map((m) => (
                <div
                  key={m.id}
                  data-testid="mock-dialog-item"
                  className="flex items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 text-xs transition-colors hover:bg-muted/50"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMockId(m.id);
                      setDraft(mockToDraft(m));
                      setEditorSessionKey((k) => k + 1);
                    }}
                    className="flex min-w-0 flex-1 flex-col gap-0.5 text-left"
                  >
                    <div className="flex items-center gap-1.5">
                      <Badge variant="secondary" className="font-mono text-[11px]">
                        {m.action === 'forward' ? 'FWD' : m.action === 'block' ? 'BLOCK' : m.status}
                      </Badge>
                      <span className="truncate font-mono font-medium">{m.urlPattern}</span>
                    </div>
                    <span className="text-muted-foreground tabular-nums">
                      {m.clientScope.mode === 'all' ? messages.allClients : m.clientScope.clients.join(', ')} ·{' '}
                      {m.hitCount} {messages.hits}
                    </span>
                  </button>
                  <div className="flex items-center gap-2">
                    <Switch checked={m.enabled} onCheckedChange={() => void runGuarded(() => onToggleMock(m))} />
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      onClick={() => void runGuarded(() => onDeleteMock(m.id))}
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
