import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isSensitiveHeader,
  maskSecretValue,
  type StreamCloseMode,
  type TrafficRecord
} from '@proxybro/core';
import {
  ArchiveIcon,
  CheckIcon,
  EyeIcon,
  EyeOffIcon,
  PencilIcon,
  RadioIcon,
  RefreshCwIcon,
  SendIcon,
  SparklesIcon,
  Trash2Icon,
  UnplugIcon
} from 'lucide-react';
import { BodyViewerEditor } from '@/components/BodyViewerEditor';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { AppMessages } from '@/i18n/messages';

interface RecordInspectorProps {
  readonly record?: TrafficRecord;
  readonly selectedFrameId?: string;
  readonly onSelectFrame?: (frameId?: string) => void;
  readonly onJumpToSelected?: () => void;
  readonly vimMode?: boolean;
  readonly onToggleVimMode?: () => void;
  readonly messages: AppMessages;
  readonly onOpenMockEditor?: (mockId?: string) => void;
  readonly onSaveDirectMock?: (
    record: TrafficRecord,
    params: { readonly body: string; readonly status: number }
  ) => Promise<string | void>;
  readonly onResend: (record: TrafficRecord) => void;
  readonly onToggleArchive: (record: TrafficRecord) => void;
  readonly onDelete: (record: TrafficRecord) => void;
  readonly onSendStream: (recordId: string, direction: 'in' | 'out', data: string) => void;
  readonly onCloseStream: (recordId: string, mode: StreamCloseMode) => void;
}

function HeaderSection({
  title,
  headers,
  messages
}: {
  title: string;
  headers: Record<string, string | string[]>;
  messages: AppMessages;
}) {
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const entries = Object.entries(headers);

  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="text-xs font-semibold text-foreground">{title}</h3>
      {entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">—</p>
      ) : (
        <div className="divide-y rounded-md border bg-card">
          {entries.map(([key, rawVal]) => {
            const val = Array.isArray(rawVal) ? rawVal.join(', ') : rawVal;
            const sensitive = isSensitiveHeader(key);
            const isShown = Boolean(revealed[key]);
            return (
              <div key={key} className="flex items-start justify-between gap-2 px-2.5 py-1.5 text-xs">
                <span className="shrink-0 font-mono font-medium text-muted-foreground">{key}</span>
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="break-all font-mono text-foreground">
                    {sensitive && !isShown ? maskSecretValue(val) : val}
                  </span>
                  {sensitive && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={isShown ? messages.hideSecret : messages.revealSecret}
                      title={isShown ? messages.hideSecret : messages.revealSecret}
                      onClick={() => setRevealed((prev) => ({ ...prev, [key]: !prev[key] }))}
                    >
                      {isShown ? <EyeOffIcon /> : <EyeIcon />}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function RecordInspector({
  record,
  selectedFrameId,
  onSelectFrame,
  onJumpToSelected,
  vimMode,
  onToggleVimMode,
  messages,
  onOpenMockEditor,
  onSaveDirectMock,
  onResend,
  onToggleArchive,
  onDelete,
  onSendStream,
  onCloseStream
}: RecordInspectorProps) {
  const [injectText, setInjectText] = useState('');
  const isStreamRecord = record?.kind === 'ws' || record?.kind === 'sse';
  const [activeTab, setActiveTab] = useState<string>(isStreamRecord ? 'stream' : 'body');
  const [addingMock, setAddingMock] = useState(false);
  const [addedMockId, setAddedMockId] = useState<string | null>(null);
  const editedDraftRef = useRef<{ body: string; status: number } | null>(null);

  useEffect(() => {
    if (!record) return;
    setActiveTab(record.kind === 'ws' || record.kind === 'sse' ? 'stream' : 'body');
    setAddedMockId(null);
    editedDraftRef.current = {
      body: record.responseBody?.content ?? '',
      status: record.status ?? 200
    };
  }, [record?.id, record?.kind, selectedFrameId]);

  const handleDraftChange = useCallback((params: { readonly body: string; readonly status: number }) => {
    editedDraftRef.current = { body: params.body, status: params.status };
  }, []);

  const handleDirectAddMock = async () => {
    if (!record || !onSaveDirectMock) return;
    setAddingMock(true);
    try {
      const payload = editedDraftRef.current ?? {
        body: record.responseBody?.content ?? '',
        status: record.status ?? 200
      };
      const createdId = await onSaveDirectMock(record, payload);
      setAddedMockId(typeof createdId === 'string' ? createdId : 'created');
    } finally {
      setAddingMock(false);
    }
  };

  if (!record) {
    return (
      <aside className="flex min-h-0 flex-1 items-center justify-center bg-card p-6 text-center">
        <p className="max-w-xs text-xs text-muted-foreground">{messages.selectRecordHint}</p>
      </aside>
    );
  }

  const totalTiming = Math.max(1, record.timing.totalMs);
  const waitPct = Math.round((record.timing.waitingMs / totalTiming) * 100);
  const dlPct = Math.max(0, 100 - waitPct);
  const isStream = record.kind === 'ws' || record.kind === 'sse';

  return (
    <aside className="flex min-h-0 flex-1 flex-col bg-card">
      <div className="flex flex-col gap-2 border-b px-3 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex items-center gap-1.5">
              {record.seq !== undefined &&
                (onJumpToSelected ? (
                  <button
                    type="button"
                    data-testid="inspector-record-seq"
                    title={messages.jumpToSelected}
                    onClick={onJumpToSelected}
                    className="inline-flex h-5 cursor-pointer items-center rounded-full border border-border px-2 font-mono text-[11px] font-medium text-primary tabular-nums transition-colors hover:border-primary/60 hover:bg-primary/10"
                  >
                    #{record.seq}
                  </button>
                ) : (
                  <Badge variant="outline" data-testid="inspector-record-seq" className="font-mono text-[11px] text-primary tabular-nums">
                    #{record.seq}
                  </Badge>
                ))}
              <Badge variant="secondary" className="font-mono text-[11px]">
                {record.method}
              </Badge>
              <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
                {record.error ? 'ERR' : (record.status ?? '…')}
              </Badge>
              <span className="text-xs text-muted-foreground">{record.client.label}</span>
            </div>
            <p className="truncate font-mono text-xs text-foreground" title={record.url}>
              {record.url}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="xs"
            disabled={addingMock}
            data-testid="inspector-direct-mock-btn"
            onClick={() => void handleDirectAddMock()}
          >
            {addedMockId ? <CheckIcon data-icon="inline-start" /> : <SparklesIcon data-icon="inline-start" />}
            {addedMockId ? messages.bodySavedToMock : messages.actionMockFromResponse}
          </Button>
          {addedMockId && onOpenMockEditor && (
            <Button
              size="xs"
              variant="outline"
              data-testid="inspector-edit-created-mock-btn"
              onClick={() => onOpenMockEditor(addedMockId === 'created' ? undefined : addedMockId)}
            >
              <PencilIcon data-icon="inline-start" />
              {messages.editMock}
            </Button>
          )}
          <Button size="xs" variant="outline" onClick={() => onResend(record)}>
            <RefreshCwIcon data-icon="inline-start" />
            {messages.actionResend}
          </Button>
          {record.archived && (
            <>
              <Button size="xs" variant="outline" onClick={() => onToggleArchive(record)}>
                <ArchiveIcon data-icon="inline-start" />
                {messages.actionUnarchive}
              </Button>
              <Button size="xs" variant="destructive" onClick={() => onDelete(record)}>
                <Trash2Icon data-icon="inline-start" />
                {messages.actionDelete}
              </Button>
            </>
          )}
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex min-h-0 flex-1 flex-col gap-0">
        <div className="border-b px-3 py-1.5">
          <TabsList>
            <TabsTrigger value="body">{messages.tabBody}</TabsTrigger>
            <TabsTrigger value="headers">{messages.tabHeaders}</TabsTrigger>
            <TabsTrigger value="overview">{messages.tabOverview}</TabsTrigger>
            {isStream && <TabsTrigger value="stream">{messages.tabStream}</TabsTrigger>}
            <TabsTrigger value="mutations">
              {messages.tabMutations} ({record.mutations.length})
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="overview" className="min-h-0 flex-1 overflow-y-auto p-3">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5 rounded-md border bg-background p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{messages.timingWaiting}</span>
                <span className="font-mono tabular-nums">{record.timing.waitingMs} ms</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{messages.timingDownloading}</span>
                <span className="font-mono tabular-nums">{record.timing.downloadingMs} ms</span>
              </div>
              <Separator />
              <div className="flex items-center justify-between font-medium">
                <span>{messages.timingTotal}</span>
                <span className="font-mono tabular-nums">{record.timing.totalMs} ms</span>
              </div>
              <div className="mt-1 flex h-2 w-full overflow-hidden rounded-full bg-muted">
                <span style={{ width: `${waitPct}%` }} className="bg-primary" />
                <span style={{ width: `${dlPct}%` }} className="bg-status-ok" />
              </div>
            </div>

            {record.error && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">
                {record.error}
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <h3 className="text-xs font-semibold">{messages.tabMutations}</h3>
              {record.mutations.length === 0 ? (
                <p className="text-xs text-muted-foreground">{messages.noMutations}</p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {record.mutations.map((m, idx) => (
                    <li
                      key={`${m.ruleId}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-1.5 text-xs"
                    >
                      <span className="font-medium text-mutation">
                        [{m.kind}] {m.summary}
                      </span>
                      <span className="font-mono text-[11px] text-muted-foreground">{m.ruleId}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="headers" className="min-h-0 flex-1 overflow-y-auto p-3">
          <div className="flex flex-col gap-4">
            <HeaderSection title={messages.requestHeaders} headers={record.requestHeaders} messages={messages} />
            <HeaderSection title={messages.responseHeaders} headers={record.responseHeaders} messages={messages} />
          </div>
        </TabsContent>

        <TabsContent value="body" className="min-h-0 flex-1 overflow-y-auto p-3">
          <div className="flex flex-col gap-4">
            <BodyViewerEditor
              title={messages.responseBody}
              {...(record.responseBody ? { body: record.responseBody } : {})}
              editable={true}
              hideInlineMockButton={true}
              defaultStatus={record.status ?? 200}
              {...(vimMode !== undefined ? { vimMode } : {})}
              {...(onToggleVimMode ? { onToggleVimMode } : {})}
              messages={messages}
              onDraftChange={handleDraftChange}
              {...(onSaveDirectMock
                ? {
                    onSaveDirectMock: async (params) => {
                      const createdId = await onSaveDirectMock(record, params);
                      setAddedMockId(typeof createdId === 'string' ? createdId : 'created');
                    }
                  }
                : {})}
            />
            <Separator />
            <BodyViewerEditor
              title={messages.requestBody}
              {...(record.requestBody ? { body: record.requestBody } : {})}
              editable={false}
              messages={messages}
            />
          </div>
        </TabsContent>

        {isStream && (
          <TabsContent value="stream" className="min-h-0 flex-1 overflow-y-auto p-3">
            <div className="flex flex-col gap-3">
              {(() => {
                const frames = record.frames ?? [];
                const activeFrameIdx = selectedFrameId
                  ? frames.findIndex((f) => f.id === selectedFrameId)
                  : -1;
                const activeFrame = activeFrameIdx >= 0 ? frames[activeFrameIdx] : undefined;
                if (!activeFrame) return null;
                return (
                  <div
                    data-testid="inspector-selected-frame"
                    className="flex flex-col gap-2 rounded-md border border-primary/40 bg-primary/[0.03] p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="font-mono text-[11px] text-primary tabular-nums">
                          #{record.seq ?? '?'}.{activeFrameIdx + 1}
                        </Badge>
                        <span className="font-mono font-semibold">
                          {activeFrame.direction === 'in' ? '↓ IN' : '↑ OUT'} · {activeFrame.opcode}
                          {activeFrame.event ? ` · ${activeFrame.event}` : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          {new Date(activeFrame.timestamp).toLocaleTimeString()}
                        </span>
                        {onSelectFrame && (
                          <Button size="xs" variant="ghost" onClick={() => onSelectFrame(undefined)}>
                            {messages.streamShowAllFrames}
                          </Button>
                        )}
                      </div>
                    </div>
                    <BodyViewerEditor
                      title={messages.streamFrameSelected}
                      body={{
                        encoding: activeFrame.opcode === 'binary' ? 'base64' : 'utf8',
                        content: activeFrame.data,
                        byteLength: activeFrame.data.length,
                        truncated: false
                      }}
                      editable={false}
                      messages={messages}
                    />
                  </div>
                );
              })()}

              <div className="flex flex-wrap items-center gap-1.5">
                <Input
                  value={injectText}
                  onChange={(e) => setInjectText(e.target.value)}
                  placeholder={messages.streamInjectPlaceholder}
                  className="flex-1 text-xs"
                />
                <Button
                  size="xs"
                  onClick={() => {
                    if (!injectText.trim()) return;
                    onSendStream(record.id, 'in', injectText);
                    setInjectText('');
                  }}
                >
                  <SendIcon data-icon="inline-start" />
                  {messages.streamSendToClient}
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    if (!injectText.trim()) return;
                    onSendStream(record.id, 'out', injectText);
                    setInjectText('');
                  }}
                >
                  {messages.streamSendToServer}
                </Button>
              </div>

              <div className="flex items-center gap-1.5">
                <Button size="xs" variant="destructive" onClick={() => onCloseStream(record.id, 'tcp_reset')}>
                  <UnplugIcon data-icon="inline-start" />
                  {messages.streamCloseReset}
                </Button>
                {record.kind === 'ws' && (
                  <Button size="xs" variant="outline" onClick={() => onCloseStream(record.id, 'ws_close')}>
                    <RadioIcon data-icon="inline-start" />
                    {messages.streamCloseWs}
                  </Button>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                {(record.frames ?? []).map((frame, idx) => {
                  const isFocused = frame.id === selectedFrameId;
                  return (
                    <button
                      key={frame.id}
                      type="button"
                      onClick={() => onSelectFrame?.(isFocused ? undefined : frame.id)}
                      className={`w-full rounded-md border p-2 text-left text-xs transition-colors ${
                        isFocused
                          ? 'border-primary bg-primary/10'
                          : 'bg-background hover:bg-muted/60'
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                        <span className="font-mono font-medium">
                          #{record.seq ?? '?'}.{idx + 1} · {frame.direction === 'in' ? 'IN' : 'OUT'} · {frame.opcode}
                          {frame.event ? ` · ${frame.event}` : ''}
                        </span>
                        <span className="tabular-nums">{new Date(frame.timestamp).toLocaleTimeString()}</span>
                      </div>
                      <pre className="overflow-x-auto font-mono whitespace-pre-wrap break-words text-foreground">
                        {frame.data}
                      </pre>
                    </button>
                  );
                })}
              </div>
            </div>
          </TabsContent>
        )}

        <TabsContent value="mutations" className="min-h-0 flex-1 overflow-y-auto p-3">
          {record.mutations.length === 0 ? (
            <p className="text-xs text-muted-foreground">{messages.noMutations}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {record.mutations.map((m, idx) => (
                <li key={`${m.ruleId}-${idx}`} className="flex flex-col gap-1 rounded-md border bg-background p-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <Badge variant="secondary">{m.kind}</Badge>
                    <span className="font-mono text-[11px] text-muted-foreground">{m.ruleId}</span>
                  </div>
                  <p className="font-mono text-foreground">{m.summary}</p>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
      </Tabs>
    </aside>
  );
}
