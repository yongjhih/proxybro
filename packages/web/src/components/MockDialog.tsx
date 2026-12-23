import { useCallback, useEffect, useMemo, useState } from 'react';
import type { BodySnapshot, MockRule } from '@proxybro/core';
import { CheckIcon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react';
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
import { cn } from '@/lib/utils';

export interface MockClientOption {
  readonly id: string;
  readonly label: string;
}

export interface MockDraft {
  name: string;
  method: string;
  urlPattern: string;
  action: 'respond' | 'block' | 'forward';
  status: string;
  body: string;
  delayMs: string;
  forwardTo: string;
  clientScopeMode: 'all' | 'selected';
  selectedClients: readonly string[];
}

interface MockDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly editingMockId?: string | null;
  readonly initialDraft?: MockDraft | null;
  readonly availableClients?: readonly MockClientOption[];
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
  clientScopeMode: 'all',
  selectedClients: []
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
    clientScopeMode: mock.clientScope.mode === 'selected' ? 'selected' : 'all',
    selectedClients: mock.clientScope.mode === 'selected' ? [...mock.clientScope.clients] : []
  };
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
  availableClients = [],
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
  const [customClientInput, setCustomClientInput] = useState('');
  const [editorSessionKey, setEditorSessionKey] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setCustomClientInput('');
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

  const clientOptions = useMemo<readonly MockClientOption[]>(() => {
    const map = new Map<string, MockClientOption>();
    for (const c of availableClients) {
      if (c.id) map.set(c.id, c);
    }
    for (const id of draft.selectedClients) {
      if (id && !map.has(id)) map.set(id, { id, label: id });
    }
    return [...map.values()];
  }, [availableClients, draft.selectedClients]);

  const toggleDraftClient = (clientId: string) => {
    setErrorMsg(null);
    setDraft((prev) => {
      const exists = prev.selectedClients.includes(clientId);
      const next = exists
        ? prev.selectedClients.filter((c) => c !== clientId)
        : [...prev.selectedClients, clientId];
      return { ...prev, clientScopeMode: 'selected', selectedClients: next };
    });
  };

  const handleAddCustomClient = () => {
    const trimmed = customClientInput.trim();
    if (!trimmed) return;
    setErrorMsg(null);
    setDraft((prev) => ({
      ...prev,
      clientScopeMode: 'selected',
      selectedClients: prev.selectedClients.includes(trimmed)
        ? prev.selectedClients
        : [...prev.selectedClients, trimmed]
    }));
    setCustomClientInput('');
  };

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

  const currentMock = useMemo(
    () => (selectedMockId ? mocks.find((m) => m.id === selectedMockId) : undefined),
    [selectedMockId, mocks]
  );

  const hasMatchRuleChanged = useMemo(() => {
    if (!currentMock) return false;
    if (currentMock.method.trim().toUpperCase() !== draft.method.trim().toUpperCase()) return true;
    if (currentMock.urlPattern.trim() !== draft.urlPattern.trim()) return true;
    if (currentMock.clientScope.mode !== draft.clientScopeMode) return true;
    if (currentMock.clientScope.mode === 'selected' && draft.clientScopeMode === 'selected') {
      const orig = [...currentMock.clientScope.clients].sort().join('\0');
      const next = [...draft.selectedClients].sort().join('\0');
      if (orig !== next) return true;
    }
    return false;
  }, [currentMock, draft.method, draft.urlPattern, draft.clientScopeMode, draft.selectedClients]);

  const buildPayload = (asNew = false): Record<string, unknown> => {
    if (draft.clientScopeMode === 'selected' && draft.selectedClients.length === 0) {
      throw new Error(messages.mockNoClientsSelected);
    }
    const clientScope =
      draft.clientScopeMode === 'selected'
        ? { mode: 'selected', clients: [...draft.selectedClients] }
        : { mode: 'all' };
    const autoName = `${draft.method.trim().toUpperCase() || 'ALL'} ${draft.urlPattern.trim()}`;
    const trimmedName = draft.name.trim();
    const resolvedName =
      asNew && currentMock && (!trimmedName || trimmedName === currentMock.name)
        ? autoName
        : trimmedName || autoName;
    return {
      name: resolvedName,
      method: draft.method,
      urlPattern: draft.urlPattern,
      action: draft.action,
      clientScope,
      ...(draft.action === 'respond'
        ? { status: Number(draft.status || 200), body: draft.body }
        : {}),
      ...(Number(draft.delayMs) > 0 ? { delayMs: Number(draft.delayMs) } : { delayMs: 0 }),
      ...(draft.action === 'forward' ? { forwardTo: draft.forwardTo } : {})
    };
  };

  const handleSave = () => {
    void runGuarded(async () => {
      const payload = buildPayload(false);
      if (selectedMockId) {
        await onUpdateMock(selectedMockId, payload);
      } else {
        await onCreateMock(payload);
        setDraft(EMPTY_MOCK);
        setEditorSessionKey((k) => k + 1);
      }
    });
  };

  const handleSaveAsNew = () => {
    void runGuarded(async () => {
      const payload = buildPayload(true);
      await onCreateMock(payload);
      onOpenChange(false);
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

            <div className="col-span-2 flex flex-col gap-2 text-xs" data-testid="mock-client-scope-picker">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{messages.fieldClients}</span>
                <div className="inline-flex rounded-md border border-input bg-background p-0.5">
                  <button
                    type="button"
                    data-testid="mock-scope-all-btn"
                    aria-pressed={draft.clientScopeMode === 'all'}
                    onClick={() => {
                      setErrorMsg(null);
                      setDraft((prev) => ({ ...prev, clientScopeMode: 'all' }));
                    }}
                    className={cn(
                      'rounded px-2 py-0.5 text-[11px] font-medium transition-colors',
                      draft.clientScopeMode === 'all'
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {messages.allClients}
                  </button>
                  <button
                    type="button"
                    data-testid="mock-scope-selected-btn"
                    aria-pressed={draft.clientScopeMode === 'selected'}
                    onClick={() => {
                      setErrorMsg(null);
                      setDraft((prev) => ({ ...prev, clientScopeMode: 'selected' }));
                    }}
                    className={cn(
                      'rounded px-2 py-0.5 text-[11px] font-medium transition-colors',
                      draft.clientScopeMode === 'selected'
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {messages.mockScopeSelected}
                    {draft.clientScopeMode === 'selected' && draft.selectedClients.length > 0
                      ? ` (${draft.selectedClients.length})`
                      : ''}
                  </button>
                </div>
              </div>

              {draft.clientScopeMode === 'selected' && (
                <div className="flex flex-col gap-2 rounded-md border bg-card p-2">
                  {clientOptions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {clientOptions.map((c) => {
                        const active = draft.selectedClients.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            data-testid="mock-client-chip"
                            data-client-id={c.id}
                            aria-pressed={active}
                            onClick={() => toggleDraftClient(c.id)}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition-colors',
                              active
                                ? 'border-primary bg-primary text-primary-foreground'
                                : 'border-input bg-background text-foreground hover:bg-muted'
                            )}
                            title={c.id}
                          >
                            {active && <CheckIcon className="size-3" />}
                            <span>{c.label !== c.id ? `${c.label} (${c.id})` : c.id}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div className="flex items-center gap-1.5">
                    <Input
                      data-testid="mock-custom-client-input"
                      value={customClientInput}
                      onChange={(e) => setCustomClientInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomClient();
                        }
                      }}
                      placeholder={messages.mockClientAddPlaceholder}
                      className="h-7 text-xs font-mono"
                    />
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      data-testid="mock-custom-client-add-btn"
                      onClick={handleAddCustomClient}
                    >
                      <PlusIcon data-icon="inline-start" />
                      {messages.mockClientAddBtn}
                    </Button>
                  </div>
                </div>
              )}
            </div>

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
              <div className="flex items-center gap-2">
                {selectedMockId && hasMatchRuleChanged && (
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid="mock-dialog-save-as-new-btn"
                    onClick={handleSaveAsNew}
                  >
                    <PlusIcon data-icon="inline-start" />
                    {messages.saveAsNewMock}
                  </Button>
                )}
                <Button size="sm" data-testid="mock-dialog-save-btn" onClick={handleSave}>
                  {selectedMockId ? <PencilIcon data-icon="inline-start" /> : <PlusIcon data-icon="inline-start" />}
                  {selectedMockId ? messages.updateMock : messages.addMock}
                </Button>
              </div>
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
